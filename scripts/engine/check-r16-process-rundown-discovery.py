"""Supervise two bounded offline schema samples, never infer full acceptance."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import time
import xml.etree.ElementTree as ET

root = Path(__file__).resolve().parents[2]
base = root / 'artifacts/engine-functional/r16-process-rundown-discovery'
base.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
print(json.dumps({'output': str(out), 'state': 'OFFLINE_SCHEMA_DISCOVERY'}), flush=True)
trace = root / 'artifacts/engine-functional/r16-studio-wpr-window/retry-0tbdq6o4/wpr-control/studio.etl'
script = root / 'scripts/engine/probe-r16-process-rundown.ps1'
watch_path = root / 'artifacts/engine-functional/r16-studio-wpr-window/export-retry-r5oqehkr/capture-request.json'
rows, bindings = [], {}


def sha(path):
    digest = hashlib.sha256()
    with Path(path).open('rb') as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b''):
            digest.update(block)
    return digest.hexdigest()


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8-sig'))


def armed():
    request = read(watch_path)
    state_path = Path(request['control']) / 'state.json'
    if not state_path.exists():
        return None
    state = read(state_path)
    if state.get('state') != 'ARMED' or state.get('nonce') != request['nonce'] or state.get('requestSha256') != sha(watch_path):
        return None
    probe = subprocess.run([sys.executable, str(root / 'scripts/engine/probe-r16-process-identity.py'),
                            str(state['pid']), state['birth']], capture_output=True, timeout=15,
                           creationflags=subprocess.CREATE_NO_WINDOW)
    if probe.returncode != 0:
        return None
    result = json.loads(probe.stdout)
    return result if result['status'] == 'IDENTITY_VERIFIED' and result['actualBirth'] == state['birth'] else None


def sample(name, version, opcode):
    assert sha(trace) == '471a6ca9f8464cad5e8e48abf81bb6551cee16f6d053669bdb8033d4af9f72bf'
    assert armed() is None, 'NOT_RUN:LIVE_FRESH_RECORDER_TAKES_PRECEDENCE'
    folder = out / name
    folder.mkdir()
    command = ['pwsh', '-NoProfile', '-File', str(script), '-Trace', str(trace),
               '-Output', str(folder), '-Version', str(version), '-Opcode', str(opcode)]
    row = {'command': command, 'startedUnixNs': str(time.time_ns()), 'endedUnixNs': None,
           'exitCode': None, 'pid': None, 'timedOut': False, 'error': None,
           'interruptedForActualCapture': None}
    child = None
    try:
        with (folder / 'stdout').open('xb') as stdout, (folder / 'stderr').open('xb') as stderr:
            child = subprocess.Popen(command, cwd=root, stdout=stdout, stderr=stderr,
                                     creationflags=subprocess.CREATE_NO_WINDOW)
            row['pid'] = child.pid
            deadline = time.monotonic() + 120
            while child.poll() is None:
                if time.monotonic() >= deadline:
                    row['timedOut'] = True
                    raise TimeoutError('OFFLINE_SCHEMA_SAMPLE_TIMEOUT:120')
                observed = armed()
                if observed is not None:
                    row['interruptedForActualCapture'] = observed
                    raise RuntimeError('NOT_RUN:LIVE_FRESH_RECORDER_TAKES_PRECEDENCE')
                try:
                    child.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    pass
            assert child.returncode == 0, f'SCHEMA_SAMPLE_EXIT:{child.returncode}'
    except Exception as error:
        row['error'] = str(error)
        raise
    finally:
        if child is not None and child.poll() is None:
            child.kill()
            child.wait(timeout=15)
        if child is not None:
            row['exitCode'] = child.returncode
        row['endedUnixNs'] = str(time.time_ns())
        (folder / 'command.json').write_text(json.dumps(row, indent=2), encoding='utf8')
    receipt = read(folder / 'sample-result.json')
    assert receipt['status'] == 'SAMPLE_READ_NOT_QUALIFIED'
    assert receipt['maxEvents'] == 1 and receipt['complete'] is False
    assert receipt['failure'] is None and receipt['changedInputs'] == []
    assert receipt['header']['version'] == version and receipt['header']['opcode'] == opcode
    for path, expected in {**receipt['hashes'], **receipt['artifactHashes']}.items():
        assert sha(path) == expected, path
        bindings[str(Path(path).resolve())] = expected
    xml = ET.parse(folder / 'sample.xml').getroot()
    ns = {'e': 'http://schemas.microsoft.com/win/2004/08/events/event'}
    names = [item.attrib.get('Name') for item in xml.findall('e:EventData/e:Data', ns)]
    assert names and 'ProcessId' in names and 'ImageFileName' in names, 'NOT_A_PROCESS_SCHEMA'
    return {'header': receipt['header'], 'fieldNames': names, 'sampleCount': 1,
            'fullProcessEventCountVerified': False, 'birth': 'NOT_ATTESTED', 'qualification': 'NOT_RUN'}


for name, version, opcode in [('rundown-v4', 4, 4), ('defunct-v5', 5, 39)]:
    try:
        rows.append({'id': name, 'status': 'SAMPLE_READ_NOT_QUALIFIED', 'detail': sample(name, version, opcode)})
    except Exception as error:
        rows.append({'id': name, 'status': 'FAIL', 'error': str(error)})
    print(json.dumps(rows[-1]), flush=True)
for path in [Path(__file__), script, watch_path, root / 'docs/testing/R16-PROCESS-RUNDOWN-DISCOVERY.json']:
    bindings[str(path)] = sha(path)
for path, expected in bindings.items():
    assert sha(path) == expected, f'CHANGED_INPUT:{path}'
result = {'identity': 'r16-process-rundown-discovery/1',
          'status': 'DISCOVERY_NOT_QUALIFIED' if all(r['status'] == 'SAMPLE_READ_NOT_QUALIFIED' for r in rows) else 'FAIL',
          'samples': rows, 'qualification': 'NOT_RUN', 'hashes': bindings,
          'artifactHashes': {str(p): sha(p) for p in out.rglob('*') if p.is_file()},
          'scope': 'Two intentionally incomplete schema samples only. No full event/lifetime/role/frame/GPU acceptance or new recorder operation.'}
(out / 'result.json').write_text(json.dumps(result, indent=2), encoding='utf8')
print(json.dumps({'result': str(out / 'result.json'), 'status': result['status']}), flush=True)
raise SystemExit(result['status'] == 'FAIL')
