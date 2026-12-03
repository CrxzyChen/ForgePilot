"""Reassess executed native workload data without claiming new measurements."""
import ast
import ctypes
from ctypes import wintypes
import hashlib
import json
from pathlib import Path
import tempfile
import traceback

ROOT = Path(__file__).resolve().parents[2]
CONFIG = ROOT / 'docs/testing/R16-PLAYER-MEASURED-APPLICABILITY.json'
BASE = ROOT / 'artifacts/engine-functional/r16-player-measured-applicability'
BASE.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=BASE))
print(json.dumps(dict(output=str(out))), flush=True)
bindings, cache, cases, groups = {}, {}, [], {}


def sha(path):
    path = (ROOT / path).resolve()
    if path not in cache:
        with path.open('rb') as stream:
            cache[path] = hashlib.file_digest(stream, 'sha256').hexdigest()
    return cache[path]


def bind(path, expected=None):
    path = (ROOT / path).resolve(); actual = sha(path)
    assert expected is None or actual == expected, str(path)
    bindings[str(path)] = actual


def read(path):
    bind(path)
    return json.loads((ROOT / path).read_text(encoding='utf8'))


def save(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf8')


def closure(path):
    receipt = read(path)
    assert receipt['status'] == 'PASS'
    for field in ['failures', 'skips', 'changedInputs']:
        assert receipt.get(field, []) == []
    for field in ['hashes', 'artifactHashes']:
        for p, h in receipt.get(field, {}).items():
            bind(p, h)
    return receipt


def check(name, function):
    try:
        cases.append(dict(id=name, status='PASS', details=function()))
    except Exception:
        cases.append(dict(id=name, status='FAIL', error=traceback.format_exc()))
    print(json.dumps(dict(stage=name, status=cases[-1]['status'])), flush=True)


config = read(CONFIG)
admission = read(config['admission'])
rows = {c['id'].removeprefix('current-compiler-exact-').removesuffix('-payload'): c['details'] for c in admission['cases']}
gates = {name: read(row['originalGate']) for name, row in rows.items()}
snapshot_map = read(config['observerSnapshot'])
observer = 'scripts/engine/check-r16-mixed-player-dpi200-input-window.py'
observer_entry = next(v for p, v in snapshot_map.items() if (ROOT / p).resolve() == (ROOT / observer).resolve())
producer_paths = {(ROOT / p).resolve() for p in config['producerChanges']}


def product_and_artifacts():
    current = closure(config['currentBuild']); proof = closure(config['admission'])
    assert len(proof['cases']) == 8 and all(c['status'] == 'PASS' for c in proof['cases'])
    changes = {}; artifacts = 0
    for name, row in rows.items():
        gate = gates[name]
        assert gate['status'] == 'PASS' and gate['failures'] == gate['skips'] == gate['changedInputs'] == []
        assert (ROOT / row['originalPackage']).read_bytes() == (ROOT / row['currentPackage']).read_bytes()
        assert row['exactJsonAndBytes']
        assert sha('target/release/ai-game-player.exe') == row['nativeBinarySha256']
        changed = []
        for label, expected in gate['hashes'].items():
            path = (ROOT / label).resolve()
            actual = sha(path)
            if actual == expected:
                bind(path, expected)
            elif path in producer_paths:
                bind(path)
                changed.append(dict(path=label, original=expected, current=actual,
                                    interpretation='Exact current compiler wire output and native binary match; producer is not standalone runtime input'))
            elif path == (ROOT / observer).resolve():
                assert '200' in name
                bind(observer_entry['snapshot'], expected)
                changed.append(dict(path=label, original=expected, current=actual,
                                    snapshot=observer_entry['snapshot'], interpretation='Recorded original observer version; no timing equivalence to new initial focus setup'))
            else:
                raise AssertionError('UNACCOUNTED_INPUT_DRIFT:' + label)
        for label, expected in gate['artifactHashes'].items():
            bind(label, expected); artifacts += 1
        changes[name] = changed
        print(json.dumps(dict(boundWorkload=name, artifacts=len(gate['artifactHashes']))), flush=True)
    save(out / 'source-applicability.json', changes)
    return dict(exactWirePayloads=8, currentNativeBinary=True, verifiedOriginalArtifacts=artifacts,
                accountedChanges=changes, oldAggregateStatuses='UNCHANGED')


def observer_versions():
    bind(observer_entry['snapshot'], observer_entry['sha256'])
    before = (ROOT / observer_entry['snapshot']).read_text(encoding='utf8')
    current = (ROOT / observer).read_text(encoding='utf8')
    start = current.index("        # Establish the posted-input fixture's active/focused precondition.")
    end = current.index("        report['syntheticInitialFocusSetup'] = setup", start) + len("        report['syntheticInitialFocusSetup'] = setup\n")
    addition = current[start:end]
    assert current[:start] + current[end:] == before
    focus = read('docs/testing/R16-PLAYER-FOCUS-PRECONDITION.json')
    assert focus['setup'] == [dict(message=134, wparam=1, lparam=0), dict(message=7, wparam=0, lparam=0)]
    per_workload = {}
    for name, gate in gates.items():
        observers = {}
        for label, expected in gate['hashes'].items():
            if not label.endswith('.py'):
                continue
            path = (ROOT / label).resolve()
            actual = observer_entry['snapshot'] if path == (ROOT / observer).resolve() and sha(path) != expected else path
            bind(actual, expected); observers[label] = str(actual)
        assert observers
        per_workload[name] = observers
    return dict(originalObservers=per_workload, current200OnlyAddition=addition,
                interpretation='Recorded tests remain evaluated under their own exact original observer version. No observer-version timing equivalence claimed.')


def original_functions(path, names, substitutions=None):
    bind(path)
    source = (ROOT / path).read_text(encoding='utf8')
    for before, after in (substitutions or {}).items():
        assert source.count(before) == 1, before
        source = source.replace(before, after)
    tree = ast.parse(source, filename=path)
    functions = [node for node in tree.body if isinstance(node, ast.FunctionDef) and node.name in names]
    assert {f.name for f in functions} == set(names)
    module = ast.Module(body=[n for n in tree.body if isinstance(n, (ast.Import, ast.ImportFrom))] + functions, type_ignores=[])
    env = dict(read=read, digest=sha, hashes=bindings, __file__=str(ROOT / path))
    exec(compile(module, str(ROOT / path), 'exec'), env)
    ids = {}
    for node in tree.body:
        if isinstance(node, ast.Expr) and isinstance(node.value, ast.Call) and isinstance(node.value.func, ast.Name) and node.value.func.id == 'case':
            name = node.value.args[1].id
            if name in names:
                ids[name] = node.value.args[0].value
    assert set(ids) == set(names)
    return env, ids


def lifecycle(name):
    gate = gates[name]
    raw_path = next(Path(p) for p in gate['artifactHashes'] if p.replace('\\', '/').endswith('/window/result.json'))
    raw = read(raw_path)
    assert raw['status'] == 'PASS' and raw['failures'] == raw['skips'] == []
    scale = 2 if '200' in name else 1
    substitutions = {}
    if scale == 2:
        path = 'scripts/engine/check-r16-player-lifecycle-dpi200-evidence.py'; bind(path)
        tree = ast.parse((ROOT / path).read_text(encoding='utf8'))
        substitutions = ast.literal_eval(next(n.value for n in tree.body if isinstance(n, ast.Assign) and any(isinstance(t, ast.Name) and t.id == 'specializations' for t in n.targets)))
    env, ids = original_functions('scripts/engine/check-r16-player-lifecycle-evidence.py', ['lifetimes', 'audio', 'memory'], substitutions)
    trace = []
    for line in (raw_path.parent / 'stderr.txt').read_text(encoding='utf8').splitlines():
        try:
            event = json.loads(line)
        except ValueError:
            continue
        if event.get('kind') == 'native-window-input-trace/1':
            trace.append(event)
    env.update(raw=raw, root=raw_path.parent, gate=gate, trace=trace)
    results = [dict(id=ids[fn], status='PASS', details=env[fn]()) for fn in ['lifetimes', 'audio', 'memory']]
    selected = raw['monitorSelection']; monitor = selected['selected']
    assert selected['verifiedWindowDpi'] == 96 * scale and monitor['effectiveDpi'] == [96 * scale] * 2
    assert raw['dpi'] == scale
    project = Path(raw['command'][2]).parent
    sources = [sha(project / ('ui/' + name + '.ui.json')) for name in ['main', 'alternate']]
    assert sources[0] != sources[1]
    for index, cycle in enumerate(raw['cycles']):
        before = cycle['retirementEvent']['details']['retirement']['before']
        assert before['sourceSha256'] == sources[index % 2] and before['dpi'] == scale and before['viewport'] == [1280, 720]
        assert next(n['text'] for n in before['retained'] if n['id'] == 'title') == ('主场景生命周期' if index % 2 == 0 else '新场景生命周期')
    group = dict(originalGate=rows[name]['originalGate'], raw=str(raw_path), originalMeasuredCases=results,
                 originalPidBirth=[raw['pid'], raw['birthFiletime100ns']], sourceReopens=29,
                 alternatingUiSources=sources, recordedMonitor=monitor,
                 hardwareQualification='NOT_RUN; original complete per-run CPU/GPU/driver/power provenance absent')
    groups[name] = group
    return group


def glyph(name):
    gate = gates[name]; results = [read(c['details']['receipt']) for c in gate['cases']]
    assert len(results) == 2 and all(r['status'] == 'PASS' and r['failures'] == r['skips'] == [] for r in results)
    env, ids = original_functions('scripts/engine/check-r16-mixed-player-glyph-evidence.py', ['pressure', 'timeline', 'audio'],
                                 {'third-party/noto-sans-sc/NotoSansSC.ttf': 'third-party/ai-game-sans-sc/AIGameSansSC.ttf'})
    env.update(gate=gate, results=results)
    measured = [dict(id=ids[fn], status='PASS', details=env[fn]()) for fn in ['pressure', 'timeline', 'audio']]
    scale = 2 if '200' in name else 1
    for result in results:
        assert result['dpi'] == scale and result['monitorSelection']['verifiedWindowDpi'] == 96 * scale
        assert result['monitorSelection']['selected']['effectiveDpi'] == [96 * scale] * 2
    group = dict(originalGate=rows[name]['originalGate'], originalMeasuredCases=measured,
                 recordedMonitor=results[0]['monitorSelection']['selected'],
                 originalPidBirths=[[r['pid'], r['birthFiletime100ns']] for r in results],
                 perFrameResidency='NOT_OBSERVED', hardwareQualification='NOT_RUN')
    groups[name] = group
    return group


def environment():
    user = ctypes.WinDLL('user32'); user.SetProcessDpiAwarenessContext.argtypes = [ctypes.c_void_p]
    awareness_set = bool(user.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4)))
    source_path = 'scripts/engine/check-r16-mixed-player-dpi150-input-window.py'; bind(source_path)
    source = (ROOT / source_path).read_text(encoding='utf8')
    code = 'class MonitorInfo' + source.split('class MonitorInfo', 1)[1].split('matches = ', 1)[0]
    env = dict(ctypes=ctypes, wintypes=wintypes, user=user)
    exec(compile(code, source_path, 'exec'), env)
    monitors = env['monitors']
    assert len(groups) == 8
    matches = {name: data['recordedMonitor'] in monitors for name, data in groups.items()}
    return dict(currentMonitorInventory=monitors, auditorOwnProcessDpiAwarenessSet=awareness_set,
                recordedGeometryMatches=matches, actual144Available=any(m['effectiveDpi'] == [144, 144] for m in monitors),
                oldRunEnvironmentFields=['monitor geometry/DPI', 'audio endpoint/host identity/generation'],
                missingOldRunEnvironment=['complete per-run CPU/GPU/driver/power provenance'],
                interpretation='Current inventory does not fill missing past hardware data. Original performance qualification stays NOT_RUN.')


check('exact-current-native-workload-and-original-artifact-binding', product_and_artifacts)
check('exact-original-observer-versions-with-explicit200-focus-delta', observer_versions)
for name in rows:
    check(name + '-original-measured-functions', lambda name=name: lifecycle(name) if name.startswith('lifecycle') else glyph(name))
check('recorded-versus-current-geometry-and-unrecoverable-hardware-gaps', environment)
bind(__file__)
report = dict(identity=config['identity'], status='PASS' if all(c['status'] == 'PASS' for c in cases) else 'FAIL',
              qualification='NOT_RUN', cases=cases, groups=groups, hashes=bindings,
              artifactHashes={str(p): sha(p) for p in out.iterdir() if p.is_file()},
              scope=config['scope'], limits=config['limits'])
save(out / 'result.json', report)
print(json.dumps(dict(path=str(out / 'result.json'), status=report['status'], cases=len(cases),
                     bindings=len(bindings), failures=[c for c in cases if c['status'] == 'FAIL'])), flush=True)
raise SystemExit(0 if report['status'] == 'PASS' else 1)
