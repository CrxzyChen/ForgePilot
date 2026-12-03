"""Cross-check full fresh ETL playback and owned process observations."""
import base64
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import time

ROOT = Path(__file__).resolve().parents[2]
CAPTURE = ROOT / 'artifacts/engine-functional/r16-studio-wpr-window/export-retry-r5oqehkr'
BASE = ROOT / 'artifacts/engine-functional/r16-fresh-etl'
BASE.mkdir(exist_ok=True)
OUT = Path(tempfile.mkdtemp(prefix='run-', dir=BASE))
TRACE = CAPTURE / 'wpr-control/studio.etl'
hashes, cases = {}, []


def read(path):
    return json.loads(path.read_text(encoding='utf-8-sig'))


def sha(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def bind(path, expected=None):
    actual = sha(path)
    assert expected is None or expected == actual, str(path)
    hashes[str(path.resolve())] = actual


def execute(name, command, timeout):
    row = {'command': command, 'startedUnixNs': str(time.time_ns()), 'timeoutSeconds': timeout,
           'pid': None, 'exitCode': None, 'timedOut': False, 'error': None}
    child = None
    try:
        with (OUT / (name + '.stdout')).open('xb') as stdout, (OUT / (name + '.stderr')).open('xb') as stderr:
            child = subprocess.Popen(command, stdout=stdout, stderr=stderr, cwd=ROOT, creationflags=subprocess.CREATE_NO_WINDOW)
            row['pid'] = child.pid
            (OUT / (name + '.command.json')).write_text(json.dumps(row, indent=2), encoding='utf8')
            child.wait(timeout=timeout)
    except subprocess.TimeoutExpired as error:
        row['timedOut'], row['error'] = True, str(error)
    except Exception as error:
        row['error'] = str(error)
    finally:
        if child is not None:
            if child.poll() is None:
                child.kill()
                child.wait(timeout=15)
            row['exitCode'] = child.returncode
        row['endedUnixNs'] = str(time.time_ns())
        (OUT / (name + '.command.json')).write_text(json.dumps(row, indent=2), encoding='utf8')
    return row


def inputs():
    prior = read(ROOT / 'artifacts/engine-functional/r16-wpr-export-capture/run-22xixu7a/result.json')
    assert prior['status'] == 'PASS'
    for name in ['result.json', 'wpr-control/result.json', 'trace.json', 'wpr-control/studio.etl']:
        path = CAPTURE / name
        bind(path, prior['hashes'][str(path.resolve())])
    assert read(CAPTURE / 'result.json')['status'] == 'PASS'
    assert read(CAPTURE / 'wpr-control/state.json')['state'] == 'STOPPED'
    paths = [Path(__file__), ROOT / 'docs/testing/R16-FRESH-ETL-READABILITY.json',
             ROOT / 'scripts/engine/r16-native-process-etl.cs', ROOT / 'scripts/engine/run-r16-native-process-etl.ps1',
             ROOT / 'artifacts/engine-functional/r16-wpr-export-capture/run-22xixu7a/result.json',
             Path(sys.executable), Path(shutil.which('pwsh'))]
    paths += [Path(os.environ['SystemRoot']) / 'System32' / name for name in ['tracerpt.exe', 'sechost.dll', 'tdh.dll']]
    for path in paths:
        bind(path)
    return {'bytes': TRACE.stat().st_size, 'traceSha256': sha(TRACE), 'originalFrameCount': '597/600 FAIL'}


def playback():
    native = OUT / 'native'
    commands = [
        ('native', [shutil.which('pwsh'), '-NoProfile', '-File', str(ROOT / 'scripts/engine/run-r16-native-process-etl.ps1'),
                    '-Trace', str(TRACE), '-Output', str(native)], 240),
        ('tracerpt', [str(Path(os.environ['SystemRoot']) / 'System32/tracerpt.exe'), str(TRACE), '-o', 'NUL',
                     '-of', 'CSV', '-summary', str(OUT / 'summary.txt'), '-report', str(OUT / 'report.xml'), '-y'], 120),
    ]
    with ThreadPoolExecutor(max_workers=2) as pool:
        jobs = [pool.submit(execute, *command) for command in commands]
        results = [job.result() for job in jobs]
    assert all(r['exitCode'] == 0 and r['error'] is None and not r['timedOut'] for r in results), results
    summary = (OUT / 'summary.txt').read_text(encoding='utf-8-sig')
    counts = {k: int(re.search(pattern, summary)[1]) for k, pattern in {
        'events': r'Total Events\s+Processed\s+(\d+)', 'buffers': r'Total Buffers Processed\s+(\d+)',
        'eventsLost': r'Total Events\s+Lost\s+(\d+)'}.items()}
    r = read(native / 'native-result.json')
    assert r['complete'] and r['failure'] is None and r['playbackStatus'] == r['closeTraceStatus'] == 0
    assert r['totalEvents'] == counts['events'] and r['buffers'] == counts['buffers'] and counts['eventsLost'] == 0
    opcodes = {'Start': 1, 'End': 2, 'DCStart': 3, 'DCEnd': 4, 'Terminate': 11, 'Defunct': 39}
    expected = {}
    for count, task, opcode, version in re.findall(r'^\|\s+(\d+)\s+Process\s+(\d+)\s+(\w+)\s+(\d+)\s+\{3d6fa8d0-fe05-11d0-9dda-00c04fd7ba7c\}', summary, re.M):
        expected[f'{version}:{opcodes[opcode]}:{task}'] = int(count)
    assert expected and expected == r['groups'] and sum(expected.values()) == r['processEvents']
    actual = Counter()
    with (native / 'process-events.json-lines').open(encoding='utf8') as stream:
        for line in stream:
            e = json.loads(line)
            assert e['provider'] == '3d6fa8d0-fe05-11d0-9dda-00c04fd7ba7c'
            assert len(base64.b64decode(e['rawBase64'], validate=True)) == e['dataBytes']
            for prop in e['properties']:
                assert len(base64.b64decode(prop['rawBase64'], validate=True)) == prop['bytes']
            actual[f"{e['version']}:{e['opcode']}:{e['task']}"] += 1
    assert dict(actual) == expected
    return {**counts, 'processEvents': r['processEvents'], 'processGroups': expected, 'nativeReplaySeconds': r['seconds'],
            'tracerptSeconds': (int(results[1]['endedUnixNs']) - int(results[1]['startedUnixNs'])) / 1e9}


def process_evidence():
    host = read(CAPTURE / 'result.json')
    warm, end = [{p['pid']: p for p in host[name]['processes']} for name in ['warmTree', 'endTree']]
    metrics = {m['pid']: m['type'] for m in host['metrics']}
    rows = []
    for line in (OUT / 'native/process-events.json-lines').read_text().splitlines():
        e = json.loads(line)
        props = {p['name']: p for p in e['properties']}
        pid = props['ProcessId']
        assert pid['inType'] == 8 and pid['bytes'] == 4
        pid = int.from_bytes(base64.b64decode(pid['rawBase64']), 'little')
        if pid not in warm and pid not in end:
            continue
        role = None
        if 'CommandLine' in props:
            assert props['CommandLine']['inType'] == 1
            command = base64.b64decode(props['CommandLine']['rawBase64']).decode('utf-16-le').rstrip('\0')
            match = re.search(r'(?:^|\s)--type=([a-z-]+)(?:\s|$)', command)
            role = match[1] if match else 'NO_TYPE_FLAG'
        rows.append({'pid': pid, 'opcode': e['opcode'], 'eventTime100ns': e['time100ns'], 'roleFlag': role,
                     'appMetricRole': metrics.get(pid), 'birthFields': [n for n in props if n in ['CreateTime', 'CreationTime', 'ProcessCreateTime']]})
    gpu = next(pid for pid, role in metrics.items() if role == 'GPU')
    renderer = next(pid for pid, role in metrics.items() if role == 'Tab')
    for pid, flag in [(gpu, 'gpu-process'), (renderer, 'renderer')]:
        assert pid in warm and pid in end
        assert warm[pid]['birthFileTime100ns'] == end[pid]['birthFileTime100ns']
        assert any(r['pid'] == pid and r['roleFlag'] == flag and r['opcode'] == 4 for r in rows)
    (OUT / 'owned-process-events.json').write_text(json.dumps(rows, indent=2), encoding='utf8')
    return {'gpuPid': gpu, 'rendererPid': renderer, 'matchingWarmEndBirths': True,
            'ownedEventCounts': dict(Counter(str(r['opcode']) for r in rows)),
            'lifecycleAnomalies': [r for r in rows if r['opcode'] != 4],
            'scope': 'Same sampled GPU/renderer births and actual rundown roles;per-session loss and exactGPUframes remain separate.'}


print(json.dumps({'output': str(OUT), 'state': 'READING_FINALIZED_ETL'}), flush=True)
for identity, action in [('captured-inputs', inputs), ('independent-full-playback-counts', playback),
                         ('sampled-process-role-and-lifecycle', process_evidence)]:
    try:
        assert all(c['status'] == 'PASS' for c in cases), 'PREREQUISITE_FAILED'
        cases.append({'id': identity, 'status': 'PASS', 'detail': action()})
    except Exception as error:
        cases.append({'id': identity, 'status': 'FAIL', 'error': str(error)})
    print(json.dumps({'case': identity, 'status': cases[-1]['status']}), flush=True)
for label, expected in hashes.items():
    assert sha(Path(label)) == expected, label
result = {'identity': 'r16-fresh-etl-readability/1', 'status': 'PASS' if all(c['status'] == 'PASS' for c in cases) else 'FAIL',
          'cases': cases, 'qualification': 'NOT_RUN', 'hashes': hashes,
          'artifactHashes': {str(p): sha(p) for p in OUT.rglob('*') if p.is_file()},
          'limits': 'Full-file and process observation only. Per-sessionloss/GPUframe/mainpass/formal qualification remain unproven.'}
(OUT / 'result.json').write_text(json.dumps(result, indent=2), encoding='utf8')
print(json.dumps({'result': str(OUT / 'result.json'), 'status': result['status']}), flush=True)
raise SystemExit(result['status'] != 'PASS')
