"""Audit a fresh private Release build and one original ordinary SDK window."""
import ast, copy, hashlib, json, math, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BASE = Path(sys.argv[1]).resolve()
BUILD = BASE.parent
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))

def sha(p):
    with Path(p).open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()

spec = read(BASE / 'contract.json')
build_spec = read(BUILD / 'contract.json')
binding = read(BUILD / 'build-binding.json')
assert spec['identity'] == 'r16-current-source-release-sdk-window/1'
assert spec['status'] == 'FROZEN_BEFORE_FIRST_NATIVE_ACTOR'
assert spec['sourceAliases'] == [] and spec['work']['nativeWindows'] == 1
assert Path(spec['build']) == BUILD / 'build-binding.json'
assert build_spec['status'] == 'FROZEN_BEFORE_BUILD'
assert binding['status'] == 'PASS_CURRENT_PRIVATE_RELEASE_BUILD_ONLY'
assert binding['sourceHashes'] == build_spec['sourceHashes'] and len(binding['sourceHashes']) == 1934
assert binding['protectedHashes'] == build_spec['protectedHashes'] and len(binding['protectedHashes']) == 15
assert binding['command'] == build_spec['command']
assert '--locked' in binding['command'] and '--offline' in binding['command'] and '--release' in binding['command']
assert Path(build_spec['target']).is_relative_to(BUILD)
assert read(BUILD / 'build-started.json')['contractSha256'] == sha(BUILD / 'contract.json')
assert read(BUILD / 'build-outcome.json')['exitCode'] == 0
rows = [json.loads(line) for line in (BUILD / 'cargo.jsonl').read_text(encoding='utf8').splitlines()]
finished = [r for r in rows if r.get('reason') == 'build-finished']
assert len(finished) == 1 and finished[0]['success'] is True
artifacts = [r for r in rows if r.get('reason') == 'compiler-artifact']
assert len(artifacts) == binding['compilerArtifactCount'] == 277
assert all(r['fresh'] is False for r in artifacts), 'PRIVATE_TARGET_NOT_A_FRESH_COMPILE'
player = [r for r in artifacts if r.get('executable') and r['target']['name'] == 'ai-game-player']
assert len(player) == 1
item = player[0]
assert item['profile'] == binding['compilerProfile']
assert item['profile'] == dict(opt_level='3', debuginfo=0, debug_assertions=False, overflow_checks=False, test=False)
assert item['executable'] == binding['cargoOutputExecutable'] == build_spec['expectedExecutable']
assert sha(binding['executable']) == sha(item['executable']) == binding['executableSha256']
for p, h in (binding['sourceHashes'] | spec['inputs']).items():
    assert sha(p) == h, p
for p, h in binding['protectedHashes'].items():
    assert sha(ROOT / p) == h, p

terminal = read(BASE / 'collection-terminal.json')
assert terminal['status'] == 'TERMINAL' and terminal['exitCode'] == 0
assert len(terminal['resultPaths']) == 1
gate_path = Path(terminal['resultPaths'][0])
gate = read(gate_path)
assert gate['status'] == 'PASS' and not gate['changedInputs'] and not gate['skips']
assert len(gate['cases']) == 1 and gate['cases'][0]['status'] == 'PASS'
hashes = gate['hashes'] | gate['artifactHashes']
for p, h in hashes.items():
    assert sha(ROOT / p) == h, p
preflight = read(BASE / 'method-preflight.json')
assert preflight['status'] == 'PASS' and preflight['nativeActors'] == 0 and not preflight['diagnostics']
method = read(spec['method'])
assert sha(method['previousCollector']) == method['previousCollectorSha256']
assert sha(method['generatedCollector']) == method['generatedSha256']
text = Path(method['generatedCollector']).read_text(encoding='utf8')
for patch in reversed(method['patches']):
    assert text.count(patch['after']) == patch['count']
    text = text.replace(patch['after'], patch['before'])
assert text == Path(method['previousCollector']).read_text(encoding='utf8')
for name, key, edits in [('owned-audio-startup.py', 'pythonHelperOriginal', 'pythonHelperEdits'),
                         ('owned-audio-startup.ts', 'tsHelperOriginal', 'tsHelperEdits')]:
    text = (BASE / name).read_text(encoding='utf8')
    for before, after in reversed(method[edits]):
        assert text.count(after) == 1
        text = text.replace(after, before)
    assert text == Path(method[key]).read_text(encoding='utf8')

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
ownership_source = (ROOT / 'scripts/engine/check-r16-player-ui-counter-numeric150-startup-current.py').read_text(encoding='utf8')
ownership_tree = ast.parse(ownership_source)
ownership_function = next(n for n in ownership_tree.body if isinstance(n, ast.FunctionDef) and n.name == 'ownership')
ownership_text = ast.get_source_segment(ownership_source, ownership_function)
for before, after in spec['ownershipEdits']:
    assert ownership_text.count(before) == 1
    ownership_text = ownership_text.replace(before, after)
exec(compile(ownership_text, 'original-owned-identity-audit', 'exec'), namespace)

def recompute(raw):
    namespace['ownership'](raw)
    assert raw['binary'] == binding['executable'] and sha(raw['binary']) == binding['executableSha256']
    start, end = raw['ownedStartup'], raw['nativeEnd']
    assert start['observed'] is end['observed'] is False
    assert start['audioObserved'] is end['audioObserved'] is True
    args = ['--package', raw['args'][1], '--native-window-input-trace', '--native-audio-cursor-trace', '--profile-frames', '1320']
    assert raw['args'] == args and start['nativeArguments'] == [raw['binary']] + args
    for line in raw['stderr'].splitlines():
        try:
            value = json.loads(line)
        except ValueError:
            continue
        assert not (isinstance(value, dict) and value.get('kind') == 'native-audio-output/1' and value.get('status') == 'failed')
    return namespace['validate'](raw, None, True, budgets, namespace['cursors'])

detail = gate['cases'][0]['details']
assert detail['repetition'] == 0 and detail['observed'] is True
raw_path = next(Path(p) for p in gate['artifactHashes'] if Path(p).name == 'raw-0-true.json')
raw = read(raw_path)
measured = recompute(raw)
assert measured['values'] == detail['values'] and detail['limits'] == budgets and not detail['failures']
assert detail['starts'] == detail['stops'] == 32
assert detail['afterExit']['processes'][0]['status'] == 'NOT_RUN' and 'rssBytes' not in detail['afterExit']['processes'][0]
launch = raw_path.parent / 'launch-0-true'
request_path = launch / 'request.json'
request = read(request_path)
assert sha(request_path) == raw['ownedStartup']['requestSha256']
assert request['observed'] is False and request['audioObserved'] is True and request['sampledFrames'] == 1320
assert read(launch / 'owned-start.json') == read(launch / 'native/created.json') == raw['ownedStartup']
assert read(launch / 'native/launch.json') == raw['nativeEnd']
for p, h in request['inputs'].items():
    assert sha(ROOT / p) == h, p

sdk_path = raw_path.parent / 'actual-installed-sdk-contract.json'
sdk = read(sdk_path)
assert sdk == dict(projectVersion='game-project/10', installedGameSdk='2.0.0-preview.10', nativeProtocol='native-player/15')
fixture = Path(raw['args'][1]).parent
manifest = read(fixture / 'project.aigame.json')
selection = read(fixture / 'scripts/runtime.json')
assert selection['version'] == sdk['projectVersion']
assert next(t['version'] for t in manifest['templates'] if t['id'] == 'core:game-sdk') == sdk['installedGameSdk']
package = read(raw['args'][1])
assert package['runtime']['native']['version'] == sdk['nativeProtocol']

controls = []
for name, mutate in [
    ('wrong-cursor-mode', lambda r: r.update(observed=False)),
    ('unexpected-UI-counter-environment', lambda r: r.update(uiWorkEnvironment='1')),
    ('missing-recording-argument', lambda r: r['args'].remove('--native-audio-cursor-trace')),
    ('missing-process-read', lambda r: r['observations'][0]['os']['processes'][0].update(status='NOT_RUN')),
    ('bool-process-CPU', lambda r: r['observations'][0]['os']['processes'][0].update(cpuMs=False)),
    ('broker-PID-as-native', lambda r: r['ownedStartup'].update(playerPid=r['ownedStartup']['brokerPid'])),
    ('wrong-native-birth', lambda r: r['nativeEnd'].update(afterExitBirthFileTime100ns='1')),
    ('unsignaled-native', lambda r: r['nativeEnd'].update(nativeProcessSignaled=False)),
    ('controlled-termination-is-not-success', lambda r: r['nativeEnd'].update(controlledTermination=True)),
    ('wrong-owned-cursor-selection', lambda r: r['ownedStartup'].update(audioObserved=False)),
    ('historical-canonical-binary-is-not-current-build', lambda r: r.update(binary=str(ROOT / 'target/release/ai-game-player.exe'))),
]:
    changed = copy.deepcopy(raw)
    mutate(changed)
    try:
        recompute(changed)
    except (AssertionError, KeyError, StopIteration):
        controls.append(dict(id=name, status='PASS_REJECTED'))
    else:
        raise AssertionError(name)

for p in [BUILD / 'contract.json', BUILD / 'build-binding.json', BUILD / 'build-started.json', BUILD / 'build-outcome.json',
          BUILD / 'cargo.jsonl', BUILD / 'cargo-stderr.txt', Path(binding['executable']), Path(binding['cargoOutputExecutable']),
          ROOT / 'scripts/engine/build-r16-current-release-player-source.py',
          BASE / 'contract.json', BASE / 'method.json', BASE / 'method-preflight.json', BASE / 'preflight.mjs',
          BASE / 'collection-terminal.json', BASE / 'execution-start.json', BASE / 'collector-stdout.txt', BASE / 'collector-stderr.txt',
          Path(spec['preservedPreparationFailure']), gate_path, sdk_path, Path(__file__)]:
    hashes[str(p)] = sha(p)
hashes.update(binding['sourceHashes'])
for p, h in binding['protectedHashes'].items():
    hashes[str(ROOT / p)] = h
audit_failure = read(BASE / 'audit-v1-path-failure.json')
assert audit_failure['status'] == 'FAIL_AUDIT_FIXTURE_DIRECTORY_ONLY'
assert sha(audit_failure['script']) == audit_failure['scriptSha256']
hashes[str(BASE / 'audit-v1-path-failure.json')] = sha(BASE / 'audit-v1-path-failure.json')
hashes[audit_failure['script']] = audit_failure['scriptSha256']
failure = read(spec['preservedPreparationFailure'])
assert failure['status'] == 'FAIL_STATIC_IMPORT_ROOT_BEFORE_ANY_NATIVE_ACTOR' and failure['nativeWindows'] == 0
result = dict(identity='r16-current-source-release-sdk-window-audit/2', status='PASS_CURRENT_PRIVATE_RELEASE_AND_ONE_ORIGINAL_SDK_WINDOW',
    cases=[dict(id=k, status='PASS') for k in [
        'fresh-empty-target-current1934-inputs-release-profile-and-executable',
        'reversible-original-collector-and-owned-private-binary-launch',
        'actual-installed-project10-gameSdkPreview10-native15-neutral-window',
        'exact600-frame-query-pairs-original-five-budgets-and32-cursor-pairs',
        'terminal-native-identity-retirement-and-eleven-corruption-rejections']],
    hashes=hashes, collector=str(gate_path), installedSdkContract=sdk, installedSdkReceipt=str(sdk_path),
    buildBinding=str(BUILD / 'build-binding.json'), currentSourceAliases=[], currentBuildSourceInputs=1934, compilerArtifacts=277,
    window=measured, values=measured['values'], controls=controls, actualDpi=96, nativeWindows=1,
    totalSampledPresentations=1320, totalPresented=measured['allPresentedFrames'], exactSelectedFrameQueryPairs=600,
    originalSelectedSampledWindow=[121, 720], observedAudioPairs=32, originalBudgets=budgets,
    nativeOriginalTestsExecuted=0, allCounterOptionNumericNeutrality='INCOMPLETE', actual200CursorNumeric='NOT_RUN',
    StudioGpuQualification='NOT_RUN', StudioMemoryLeakRootCause='UNRESOLVED', productSourceChanged=False,
    qualification='NOT_RUN', formalAdmission=False, formalProgress=33, scope=spec['scope'])
output = BASE / 'audit-result.json'
assert not output.exists(), 'ONE_SHOT_ALREADY_AUDITED'
output.write_bytes((json.dumps(result, indent=2)+'\n').encode('utf8'))
print(json.dumps(dict(status=result['status'], cases=5, bindings=len(hashes), controls=len(controls),
    nativeWindows=1, selectedFramePairs=600, audioPairs=32, values=measured['values'])))
