"""Verify real ordinary control and bounded recorder admission, not GPU budgets."""
import argparse
import ast
from collections import Counter
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile

parser = argparse.ArgumentParser()
parser.add_argument('request', type=Path)
args = parser.parse_args()
root = Path(__file__).resolve().parents[2]
request_path = args.request.resolve()
prepared = request_path.parent
control = prepared / 'control-evidence'
base = root / 'artifacts/engine-functional/r16-studio-wpr-preparation-evidence'
base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
hashes, rows = {}, []


def sha(path):
    digest = hashlib.sha256()
    with path.open('rb') as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b''):
            digest.update(chunk)
    return digest.hexdigest()


def read(path):
    return json.loads(path.read_text(encoding='utf-8-sig'))


def bind(path):
    hashes[str(path.resolve())] = sha(path)


def check(identity, action):
    try:
        rows.append({'id': identity, 'status': 'PASS', 'detail': action()})
    except Exception as error:
        rows.append({'id': identity, 'status': 'FAIL', 'error': str(error)})


request = read(request_path)
original = read(control / 'capture-request.json')


def current_bindings():
    assert request['identity'] == 'r16-studio-wpr-window/1'
    for label, expected in request['hashes'].items():
        path = Path(label)
        bind(path)
        assert hashes[str(path.resolve())] == expected, f'changed: {label}'
    build = read(prepared / 'build.json')
    assert build['status'] == 0 and build.get('error') is None
    validation = read(Path(request['control']) / 'validation.json')
    assert validation['status'] == 'PASS' and validation['requestSha256'] == sha(request_path)
    bind(request_path)
    bind(prepared / 'build.json')
    bind(Path(request['control']) / 'validation.json')
    fixture = Path(read(Path(request['config']))['root'])
    manifest = read(fixture / 'scripts/runtime.json')
    assert manifest['version'] == 'game-project/10'
    assert len(read(fixture / manifest['scene'])['objects']) >= 200
    return {'currentBindings': len(request['hashes']), 'buildExit': 0,
            'installedProject': manifest['version'], 'recording': 'NOT_RUN'}


def original_preservation():
    changes = [label for label in original['hashes'] if original['hashes'][label] != request['hashes'][label]]
    recorder = str(root / 'scripts/engine/capture-r16-studio-wpr.py')
    assert changes == [recorder], changes
    snapshot = control / 'recorder-before-tool-path-normalization.py'
    assert sha(snapshot) == original['hashes'][recorder]
    prior = snapshot.read_text(encoding='utf8')
    expected = prior.replace('def inputs():\n', "def inputs():\n    tools = {Path(label).resolve() for label in request['toolPaths']}\n")
    expected = expected.replace("assert path.is_relative_to(root) or str(path) in request['toolPaths']", 'assert path.is_relative_to(root) or path in tools')
    expected = expected.replace('    deadline = time.monotonic() + 120\n', "    print(json.dumps({'state': 'ARMED', 'waitSecondsMax': 120,\n                      'stateFile': str(control / 'state.json')}), flush=True)\n    deadline = time.monotonic() + 120\n")
    failure_snapshot = prepared / 'recorder-failure-evidence/recorder-before-failure-handling.py'
    if failure_snapshot.exists():
        assert failure_snapshot.read_text(encoding='utf8') == expected, 'unrelated prior recorder changes'
        previous_request_path = prepared / 'recorder-failure-evidence/capture-request.json'
        previous_request = read(previous_request_path)
        assert previous_request['hashes'][recorder] == sha(failure_snapshot)
        rebind_path = prepared / 'recorder-failure-rebind.json'
        rebind = read(rebind_path)
        assert rebind['status'] == 'PASS' and rebind['changed'] == [recorder]
        assert rebind['before'] == sha(failure_snapshot) and rebind['after'] == sha(Path(recorder))
        assert rebind['requestBefore'] == sha(previous_request_path) and rebind['requestAfter'] == sha(request_path)
        for label, old_hash in previous_request['hashes'].items():
            if label != recorder:
                assert request['hashes'][label] == old_hash, label
        gate_path = Path(rebind['failureGate'])
        assert sha(gate_path) == rebind['failureGateSha256']
        gate = read(gate_path)
        contract = read(root / 'docs/testing/R16-WPR-RECORDER-FAILURES.json')
        assert gate['identity'] == contract['identity'] and not gate['baseline']
        assert gate['passed'] == 5 and gate['failed'] == 0
        assert [row['id'] for row in gate['cases']] == contract['cases']
        assert all(row['status'] == 'PASS' and row['actualWprCommands'] == 0 for row in gate['cases'])
        for mapping in ['hashes', 'artifactHashes']:
            for label, expected_hash in gate[mapping].items():
                bind(Path(label))
                assert sha(Path(label)) == expected_hash, label
        prior_tree = ast.parse(expected)
        current_tree = ast.parse(Path(recorder).read_text(encoding='utf8'))
        calls = lambda tree: Counter(ast.dump(node, include_attributes=False) for node in ast.walk(tree)
                                     if isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id == 'command')
        assert calls(current_tree) == calls(prior_tree), 'capture command grammar changed'
        assert len(current_tree.body) == len(prior_tree.body)
        for old_node, new_node in zip(prior_tree.body, current_tree.body):
            if isinstance(old_node, ast.FunctionDef) and old_node.name == 'command':
                assert isinstance(new_node, ast.FunctionDef) and new_node.name == 'command'
                new_node.body = old_node.body
            elif isinstance(old_node, ast.Try):
                assert isinstance(new_node, ast.Try)
                new_node.finalbody = old_node.finalbody
        assert ast.dump(current_tree, include_attributes=False) == ast.dump(prior_tree, include_attributes=False), 'unrelated recorder flow changed'
        for path in [failure_snapshot, previous_request_path, rebind_path, gate_path,
                     prepared / 'recorder-failure-evidence/validation.json']:
            bind(path)
    else:
        assert Path(recorder).read_text(encoding='utf8') == expected, 'unrelated recorder changes'
    original_probe = (root / 'scripts/engine/r16-studio-steady-trace-probe.mjs').read_text(encoding='utf8')
    candidate_probe = Path(request['entry']).read_text(encoding='utf8')
    original_assertions = [line.strip() for line in original_probe.splitlines() if 'assert' in line]
    for line in original_assertions:
        assert line in candidate_probe, f'original assertion removed: {line}'
    for name in ['capture-request.json', 'recorder-before-tool-path-normalization.py', 'result.json',
                 'control-process.json', 'trace.json', 'warm.json', 'measured.json', 'warm.png', 'end.png',
                 'process-observations.json', 'probe.mjs', 'build.json', 'config.json']:
        bind(control / name)
    bind(prepared / 'validator-rebind.json')
    return {'changedInput': recorder, 'originalAssertionLinesRetained': len(original_assertions),
            'sourceAndControlSnapshots': True, 'captureCommandsChanged': False}


def ordinary_control():
    report = read(control / 'result.json')
    process = read(control / 'control-process.json')
    assert report['status'] == 'PASS' and report['errors'] == []
    assert process['exit'] == 0 and process['controlMode'] is True
    assert report['qualification'] == 'NOT_RUN'
    assert 'CONTROL_PASS_NO_ETL' not in process['stdout'] or process['controlMode']
    for name, minimum in [('warm', 120), ('measured', 600)]:
        block = report[name]
        assert len(block['rows']) >= minimum and block['lastTick'] - block['firstTick'] >= minimum
        for sample in block['rows']:
            assert sample['nodes'] == 24 and sample['viewport'] == [1280, 720] and sample['dpi'] == 1
            assert sample['errors'] == [] and sample['audio']['liveCursors'] == 32
            assert sample['audio']['starts'] == 32 and sample['audio']['stops'] == 0 and sample['audio']['decodes'] == 4
            assert len(sample['audio']['contexts']) == 1
    assert report['retiredAudio']['liveCursors'] == 0 and report['retiredAudio']['stops'] == 32
    assert report['retiredAudio']['contexts'] == []
    assert report['initialTree']['rootBirth'] == report['closedTree']['rootBirth']
    natives = [p for p in report['endTree']['processes'] if p['name'].lower() in ['game-runtime.exe', 'ui-runtime-v2.exe', 'studio-host-clock.exe']]
    assert len(natives) == 3
    assert all(not any(p['pid'] == prior['pid'] and p['birthFileTime100ns'] == prior['birthFileTime100ns'] for p in report['closedTree']['processes']) for prior in natives)
    assert report.get('wprStart') is None and report.get('wprStop') is None
    assert not (Path(request['control']) / 'studio.etl').exists()
    return {'warmCallbacks': len(report['warm']['rows']), 'measuredCallbacks': len(report['measured']['rows']),
            'measuredTicks': report['measured']['lastTick'] - report['measured']['firstTick'],
            'retiredNativeChildren': len(natives), 'retiredVoices': 32, 'completedCompositorFrames': 'NOT_RUN', 'etl': 'NOT_RUN'}


def negative_admission():
    results = []
    for identity in ['nonce-injection', 'foreign-control-path', 'changed-input']:
        case = root / 'artifacts/engine-functional/r16-studio-wpr-window' / ('negative-' + out.name + '-' + identity)
        case.mkdir()
        candidate = json.loads(json.dumps(request))
        candidate['control'] = str(case / 'wpr-control')
        if identity == 'nonce-injection':
            candidate['nonce'] = 'x;arbitrary-command'
        elif identity == 'foreign-control-path':
            candidate['control'] = str(root.parent / 'wpr-control')
        else:
            candidate['hashes'][next(iter(candidate['hashes']))] = '0' * 64
        path = case / 'capture-request.json'
        path.write_text(json.dumps(candidate, indent=2), encoding='utf8')
        command = [sys.executable, str(root / 'scripts/engine/capture-r16-studio-wpr.py'), str(path), '--validate-only']
        completed = subprocess.run(command, capture_output=True, timeout=30)
        assert completed.returncode != 0
        assert not (case / 'wpr-control/commands.json').exists()
        result = {'id': identity, 'command': command, 'exitCode': completed.returncode,
                  'stdout': completed.stdout.decode('utf8', errors='replace'),
                  'stderr': completed.stderr.decode('utf8', errors='replace'), 'recorderCommands': 0}
        (out / f'{identity}.json').write_text(json.dumps(result, indent=2), encoding='utf8')
        bind(path)
        results.append({'id': identity, 'exitCode': completed.returncode, 'recorderCommands': 0})
    return {'rejections': results, 'recording': 'NOT_RUN'}


for identity, action in [('current-build-source-and-request', current_bindings),
                         ('original-probe-and-control-snapshot-preserved', original_preservation),
                         ('ordinary-full-neutral-control-and-retirement', ordinary_control),
                         ('invalid-recorder-admission-never-records', negative_admission)]:
    check(identity, action)
bind(Path(__file__))
bind(root / 'docs/testing/R16-STUDIO-WPR-WINDOW.json')
result = {'identity': 'r16-studio-wpr-preparation/1',
          'status': 'PASS' if all(row['status'] == 'PASS' for row in rows) else 'FAIL',
          'passed': sum(row['status'] == 'PASS' for row in rows), 'failed': sum(row['status'] == 'FAIL' for row in rows),
          'qualification': 'NOT_RUN', 'cases': rows, 'request': str(request_path),
          'hashes': hashes, 'artifactHashes': {str(p): sha(p) for p in out.iterdir() if p.is_file()},
          'scope': 'Actual current ordinary setup/control and recorder admission only. Privileged capture,main-pass GPU,all scales/repetitions,CPU/RSS and formal R16 remain incomplete.'}
(out / 'result.json').write_text(json.dumps(result, indent=2), encoding='utf8')
print(json.dumps({'result': str(out / 'result.json'), 'status': result['status'], 'passed': result['passed'], 'failed': result['failed']}))
raise SystemExit(result['status'] != 'PASS')
