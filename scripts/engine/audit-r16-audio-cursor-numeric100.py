"""Independently recompute the selected audio-recorder numeric matrix."""
import ast, copy, hashlib, json, math, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BASE = Path(sys.argv[1]).resolve()
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))

def sha(p):
    with Path(p).open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()

spec = read(BASE / 'contract.json')
terminal = read(BASE / 'collection-terminal.json')
assert terminal['status'] == 'TERMINAL' and len(terminal['resultPaths']) == 1
gate = read(terminal['resultPaths'][0])
hashes = gate['hashes'] | gate['artifactHashes']
for p, h in hashes.items():
    assert sha(ROOT / p) == h, p
assert not gate['changedInputs'] and not gate['skips']
assert len(gate['cases']) == 6
vector = [c['status'] for c in gate['cases']]
assert terminal['exitCode'] == 0 and gate['status'] == 'PASS' and vector == ['PASS'] * 6, ('PRESERVED_MATRIX_INCOMPLETE', vector)
assert read(BASE / 'method-preflight.json')['status'] == 'PASS'
method = read(spec['method'])
text = Path(method['generatedCollector']).read_text(encoding='utf8')
for p in reversed(method['patches']):
    assert text.count(p['after']) == p['count']
    text = text.replace(p['after'], p['before'])
assert text == Path(method['previousCollector']).read_text(encoding='utf8')
for name, key, edits in [('owned-audio-startup.py', 'pythonHelperOriginal', 'pythonHelperEdits'),
                         ('owned-audio-startup.ts', 'tsHelperOriginal', 'tsHelperEdits')]:
    text = (BASE / name).read_text(encoding='utf8')
    for before, after in reversed(method[edits]):
        assert text.count(after) == 1
        text = text.replace(after, before)
    assert text == Path(method[key]).read_text(encoding='utf8')
assert len(spec['sourceAliases']) == 5
for alias in spec['sourceAliases']:
    assert sha(alias['snapshot']) == alias['recordedSha256']
    assert sha(ROOT / alias['source']) == alias['currentSha256']
budgets = read(ROOT / 'docs/design/R16-MEASUREMENT-CONTRACT.json')['budgets']
assert budgets == spec['originalBudgets']
source = (ROOT / spec['rawAccounting']).read_text(encoding='utf8')
tree = ast.parse(source)
function = ast.get_source_segment(source, next(n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == 'validate'))
for before, after in spec['rawAccountingEdits']:
    assert function.count(before) == 1
    function = function.replace(before, after)
namespace = dict(json=json, math=math)
exec(compile(function, spec['rawAccounting'], 'exec'), namespace)
cursor_source = (ROOT / spec['originalCursorAudit']).read_text(encoding='utf8')
before, after = spec['cursorCapacityPredicate']
assert cursor_source.count(before) == 1
cursor_tree = ast.parse(cursor_source.replace(before, after))
cursor = next(n for n in cursor_tree.body if isinstance(n, ast.FunctionDef) and n.name == 'cursors')
exec(compile(ast.Module(body=[cursor], type_ignores=[]), spec['originalCursorAudit'], 'exec'), namespace)
validate = namespace['validate']
ownership_source = (ROOT / 'scripts/engine/check-r16-player-ui-counter-numeric150-startup-current.py').read_text(encoding='utf8')
ownership_tree = ast.parse(ownership_source)
ownership_function = next(n for n in ownership_tree.body if isinstance(n, ast.FunctionDef) and n.name == 'ownership')
ownership_text = ast.get_source_segment(ownership_source, ownership_function)
for before, after in spec['ownershipEdits']:
    assert ownership_text.count(before) == 1
    ownership_text = ownership_text.replace(before, after)
exec(compile(ownership_text, 'original-owned-identity-audit', 'exec'), namespace)

def recompute(raw, observed):
    namespace['ownership'](raw)
    start, end = raw['ownedStartup'], raw['nativeEnd']
    assert start['observed'] is end['observed'] is False
    assert start['audioObserved'] is end['audioObserved'] is observed
    args = ['--package', raw['args'][1], '--native-window-input-trace']
    if observed:
        args.append('--native-audio-cursor-trace')
    args += ['--profile-frames', '1320']
    assert raw['args'] == args and start['nativeArguments'] == [raw['binary']] + args
    for line in raw['stderr'].splitlines():
        try:
            value = json.loads(line)
        except ValueError:
            continue
        assert not (isinstance(value, dict) and value.get('kind') == 'native-audio-output/1' and value.get('status') == 'failed')
    return validate(raw, None, observed, budgets, namespace['cursors'])

rows, originals = [], []
for i, case in enumerate(gate['cases']):
    repetition, observed = i // 2, bool(i % 2)
    detail = case['details']
    assert detail['repetition'] == repetition and detail['observed'] is observed
    path = next(Path(p) for p in gate['artifactHashes'] if Path(p).name == f'raw-{repetition}-{str(observed).lower()}.json')
    raw = read(path)
    measured = recompute(raw, observed)
    assert measured['values'] == detail['values'] and detail['limits'] == budgets and not detail['failures']
    assert detail['starts'] == detail['stops'] == (32 if observed else None)
    assert detail['afterExit']['processes'][0]['status'] == 'NOT_RUN' and 'rssBytes' not in detail['afterExit']['processes'][0]
    launch = path.parent / f'launch-{repetition}-{str(observed).lower()}'
    request_path = launch / 'request.json'
    request = read(request_path)
    assert sha(request_path) == raw['ownedStartup']['requestSha256']
    assert request['observed'] is False and request['audioObserved'] is observed and request['sampledFrames'] == 1320
    assert read(launch / 'owned-start.json') == read(launch / 'native/created.json') == raw['ownedStartup']
    assert read(launch / 'native/launch.json') == raw['nativeEnd']
    for p, h in request['inputs'].items():
        assert sha(ROOT / p) == h, p
    rows.append(measured)
    originals.append(raw)
assert len({(r['identity']['pid'], r['identity']['startUtcTicks']) for r in rows}) == 6
assert len({sha(raw['args'][1]) for raw in originals}) == 1
pairs = [dict(repetition=i, off=rows[2*i]['values'], on=rows[2*i+1]['values'],
              onMinusOff={k: rows[2*i+1]['values'][k]-rows[2*i]['values'][k] for k in rows[2*i]['values']}) for i in range(3)]
controls = []
for name, index, mutate in [
    ('wrong-cursor-mode', 0, lambda r: r.update(observed=True)),
    ('unexpected-UI-counter-environment', 0, lambda r: r.update(uiWorkEnvironment='1')),
    ('recording-argument-in-off-arm', 0, lambda r: r['args'].insert(3, '--native-audio-cursor-trace')),
    ('fake-disabled-cursor-report', 0, lambda r: r.update(stdout=r['stdout'].rstrip('\r\n')+'\n'+json.dumps({'kind':'native-audio-cursor-trace/1'}))),
    ('missing-process-read', 0, lambda r: r['observations'][0]['os']['processes'][0].update(status='NOT_RUN')),
    ('bool-process-CPU', 0, lambda r: r['observations'][0]['os']['processes'][0].update(cpuMs=False)),
    ('broker-PID-as-native', 0, lambda r: r['ownedStartup'].update(playerPid=r['ownedStartup']['brokerPid'])),
    ('wrong-native-birth', 0, lambda r: r['nativeEnd'].update(afterExitBirthFileTime100ns='1')),
    ('unsignaled-native', 0, lambda r: r['nativeEnd'].update(nativeProcessSignaled=False)),
    ('controlled-termination-is-not-success', 0, lambda r: r['nativeEnd'].update(controlledTermination=True)),
    ('wrong-owned-cursor-selection', 1, lambda r: r['ownedStartup'].update(audioObserved=False)),
    ('missing-recording-argument', 1, lambda r: r['args'].remove('--native-audio-cursor-trace')),
]:
    changed = copy.deepcopy(originals[index])
    mutate(changed)
    try:
        recompute(changed, bool(index % 2))
    except (AssertionError, KeyError, StopIteration):
        controls.append(dict(id=name, status='PASS_REJECTED'))
    else:
        raise AssertionError(name)
for p in [BASE / 'contract.json', BASE / 'method-preflight.json', BASE / 'collection-terminal.json',
          BASE / 'execution-start.json', Path(spec['preservedRunnerFailure']),
          Path(spec['preservedPreflightFailure']), Path(terminal['resultPaths'][0]), Path(__file__)]:
    hashes[str(p)] = sha(p)
for path in spec['historicalAuditFailures']:
    failure=read(path);assert sha(failure['script'])==failure['scriptSha256'];hashes[str(path)]=sha(path);hashes[failure['script']]=failure['scriptSha256']
parent=read(spec['parent150Audit']);assert parent['status']=='PASS_SCOPED_ACTUAL150_AUDIO_CURSOR_NUMERIC_BUDGETS'and len(parent['cases'])==5 and all(c['status']=='PASS'for c in parent['cases'])
hashes[spec['parent150Audit']]=sha(spec['parent150Audit'])
result = dict(identity='r16-audio-cursor-numeric100-audit/1', status='PASS_SCOPED_ACTUAL100_AUDIO_CURSOR_NUMERIC_BUDGETS',
              cases=[dict(id=k, status='PASS') for k in [
                  'frozen-binary-five-explicit-source-aliases-and-reversible-method',
                  'six-sequential-owned-native96DPI-windows-and-exact-toggle',
                  'all3600-fixed-frame-device-query-pairs-and-original-five-budgets',
                  'enabled96-cursor-pairs-disabled-reports-absent-without-ownership-inference',
                  'twelve-corruption-controls-and-all-terminal-artifact-bindings']],
              sourceAliases=spec['sourceAliases'], collector=terminal['resultPaths'][0], hashes=hashes,
              windows=rows, pairs=pairs, controls=controls, actualDpi=96,
              totalSampledPresentations=7920, totalPresented=sum(r['allPresentedFrames'] for r in rows),
              exactSelectedFrameQueryPairs=3600, enabledObservedAudioPairs=96, disabledCursorOwnership='NOT_RUN',
              selectedConfiguration='--native-audio-cursor-trace', uiWorkEnvironment='ABSENT_BOTH_ARMS',
              commonFrameAndInputInstrumentationStillEnabled=True, allCounterOptionNumericNeutrality='INCOMPLETE',
              actual200CursorNumeric='NOT_RUN', parent150Audit=spec['parent150Audit'], StudioGpuQualification='NOT_RUN',
              productChanged=False, qualification='NOT_RUN', formalAdmission=False, formalProgress=33, limits=spec['limits'])
output = BASE / 'audit-result.json'
assert not output.exists()
output.write_bytes((json.dumps(result, indent=2)+'\n').encode('utf8'))
print(json.dumps(dict(status=result['status'], cases=5, bindings=len(hashes), controls=len(controls),
                      selectedFramePairs=3600, observedAudioPairs=96, maxima={k:max(r['values'][k] for r in rows) for k in rows[0]['values']})))
