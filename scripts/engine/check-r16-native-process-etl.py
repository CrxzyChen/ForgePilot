"""Supervised native playback; preserve actual process fields and identity gaps."""
import base64
from collections import Counter
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import time

root = Path(__file__).resolve().parents[2]
base = root / 'artifacts/engine-functional/r16-native-process-etl'
base.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
print(json.dumps({'output': str(out), 'state': 'PREPARING_NATIVE_PLAYBACK'}), flush=True)
old = root / 'artifacts/engine-functional/r16-studio-wpr-window/retry-0tbdq6o4'
trace = old / 'wpr-control/studio.etl'
watch_path = root / 'artifacts/engine-functional/r16-studio-wpr-window/export-retry-r5oqehkr/capture-request.json'
rows, bindings, events = [], {}, []


def sha(path):
    digest = hashlib.sha256()
    with Path(path).open('rb') as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b''):
            digest.update(block)
    return digest.hexdigest()


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8-sig'))


def bind(path):
    bindings[str(Path(path).resolve())] = sha(path)


def check(identity, action):
    try:
        rows.append({'id': identity, 'status': 'PASS', 'detail': action()})
    except Exception as error:
        rows.append({'id': identity, 'status': 'FAIL', 'error': str(error)})
    print(json.dumps({'case': identity, 'status': rows[-1]['status']}), flush=True)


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


def inputs():
    assert sha(trace) == '471a6ca9f8464cad5e8e48abf81bb6551cee16f6d053669bdb8033d4af9f72bf'
    assert read(old / 'result.json')['status'] == 'FAIL'
    for path in [trace, old / 'result.json', old / 'wpr-control/result.json',
                 root / 'scripts/engine/r16-native-process-etl.cs', root / 'scripts/engine/run-r16-native-process-etl.ps1',
                 root / 'docs/testing/R16-NATIVE-PROCESS-ETL.json',
                 root / 'artifacts/engine-functional/r16-process-rundown-discovery/run-zt8my5vo/result.json',
                 root / 'artifacts/engine-functional/r16-controlled-etl-integrity/run-6k6xu7cz/summary.txt',
                 root / 'artifacts/engine-functional/r16-controlled-gpu-decoder/run-t1kmpwaq/result.json',
                 Path(__file__), watch_path, root / 'scripts/engine/probe-r16-process-identity.py']:
        bind(path)
    bind(Path('C:/Program Files (x86)/Windows Kits/10/Include/10.0.26100.0/shared/evntrace.h'))
    bind(Path('C:/Program Files (x86)/Windows Kits/10/Include/10.0.26100.0/um/evntcons.h'))
    bind(Path('C:/Program Files (x86)/Windows Kits/10/Include/10.0.26100.0/um/tdh.h'))
    for name in ['sechost.dll', 'tdh.dll']:
        bind(Path(os.environ['SystemRoot']) / 'System32' / name)
    return {'traceBytes': trace.stat().st_size, 'originalHost': 'FAIL', 'sourceBindings': len(bindings)}


def playback():
    assert rows[0]['status'] == 'PASS', 'INPUTS_REQUIRED'
    assert armed() is None, 'NOT_RUN:LIVE_FRESH_RECORDER_TAKES_PRECEDENCE'
    command = ['pwsh', '-NoProfile', '-File', str(root / 'scripts/engine/run-r16-native-process-etl.ps1'),
               '-Trace', str(trace), '-Output', str(out)]
    row = {'command': command, 'startedUnixNs': str(time.time_ns()), 'endedUnixNs': None,
           'exitCode': None, 'pid': None, 'timedOut': False, 'interruptedForActualCapture': None, 'error': None}
    child = None
    try:
        with (out / 'stdout').open('xb') as stdout, (out / 'stderr').open('xb') as stderr:
            child = subprocess.Popen(command, cwd=root, stdout=stdout, stderr=stderr,
                                     creationflags=subprocess.CREATE_NO_WINDOW)
            row['pid'] = child.pid
            deadline = time.monotonic() + 240
            while child.poll() is None:
                if time.monotonic() >= deadline:
                    row['timedOut'] = True
                    raise TimeoutError('OWN_NATIVE_READER_TIMEOUT:240')
                observed = armed()
                if observed is not None:
                    row['interruptedForActualCapture'] = observed
                    raise RuntimeError('NOT_RUN:LIVE_FRESH_RECORDER_TAKES_PRECEDENCE')
                try:
                    child.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    pass
            assert child.returncode == 0, f'NATIVE_READER_EXIT:{child.returncode}'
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
        (out / 'command.json').write_text(json.dumps(row, indent=2), encoding='utf8')
    native = read(out / 'native-result.json')
    assert native['status'] == 'DECODED_NOT_QUALIFIED' and native['complete'] and native['failure'] is None
    assert native['playbackStatus'] == native['closeTraceStatus'] == 0
    assert native['totalEvents'] == 13755403 and native['processEvents'] == 2176
    assert native['groups'] == {'5:39:0': 1652, '4:4:0': 437, '4:2:0': 29, '2:11:0': 29, '4:1:0': 29}
    return {'totalEvents': native['totalEvents'], 'processEvents': native['processEvents'],
            'groups': native['groups'], 'seconds': native['seconds'], 'bufferCallbacks': native['buffers']}


def schemas():
    assert rows[1]['status'] == 'PASS', 'COMPLETE_PLAYBACK_REQUIRED'
    counts = Counter()
    schemas = read(out / 'schemas.json')
    with (out / 'process-events.json-lines').open(encoding='utf8') as stream:
        for line in stream:
            event = json.loads(line)
            assert event['provider'] == '3d6fa8d0-fe05-11d0-9dda-00c04fd7ba7c'
            assert len(base64.b64decode(event['rawBase64'], validate=True)) == event['dataBytes']
            key = f"{event['version']}:{event['opcode']}:{event['task']}"
            schema = schemas[key]
            assert len(event['properties']) == schema['topLevelPropertyCount']
            names = [p['name'] for p in event['properties']]
            assert len(names) == len(set(names))
            assert 'ProcessId' in names
            for prop in event['properties']:
                assert len(base64.b64decode(prop['rawBase64'], validate=True)) == prop['bytes']
            counts[key] += 1
            events.append(event)
    assert len(events) == 2176 and dict(counts) == read(out / 'native-result.json')['groups']
    names = {key: sorted({p['name'] for e in events if f"{e['version']}:{e['opcode']}:{e['task']}" == key for p in e['properties']}) for key in schemas}
    return {'events': len(events), 'schemas': len(schemas), 'propertyNames': names,
            'actualTdhBytesRetained': True, 'payloadOffsetsGuessed': False}


def props(event):
    return {p['name']: {**p, 'raw': base64.b64decode(p['rawBase64'])} for p in event['properties']}


def numeric(prop):
    assert prop['bytes'] in [1, 2, 4, 8] and prop['inType'] in [4, 6, 8, 10, 16, 17, 20, 21]
    return int.from_bytes(prop['raw'], 'little')


def owned():
    assert rows[2]['status'] == 'PASS', 'ACTUAL_SCHEMA_REQUIRED'
    snapshot = read(old / 'result.json')['warmTree']
    known = {p['pid']: p for p in snapshot['processes']}
    report = []
    for event in events:
        fields = props(event)
        pid = numeric(fields['ProcessId'])
        if pid not in known:
            continue
        row = {'pid': pid, 'sampledBirth': known[pid]['birthFileTime100ns'],
               'eventOpcode': event['opcode'], 'version': event['version'], 'eventTime100ns': event['time100ns'],
               'propertyNames': list(fields), 'birth': 'NOT_ATTESTED'}
        if 'UniqueProcessKey' in fields:
            row['kernelObjectAddress'] = str(numeric(fields['UniqueProcessKey']))
        for name in ['CreateTime', 'CreationTime', 'ProcessCreateTime']:
            if name in fields:
                row[name] = {'rawInteger': str(numeric(fields[name])), 'inType': fields[name]['inType'],
                             'rawEqualsSampledFiletime': str(numeric(fields[name])) == row['sampledBirth']}
        if 'CommandLine' in fields and fields['CommandLine']['inType'] == 1:
            command = fields['CommandLine']['raw'].decode('utf-16-le').rstrip('\0')
            match = re.search(r'(?:^|\s)--type=([a-z-]+)(?:\s|$)', command)
            row['commandLineRoleFlag'] = match[1] if match else 'NO_TYPE_FLAG'
        report.append(row)
    assert report and {14424, 39060}.issubset({r['pid'] for r in report}), 'GPU_LINKED_PIDS_NOT_IN_RUNDOWN'
    (out / 'owned-process-fields.json').write_text(json.dumps({'rows': report,
        'limits': 'Actual sampled-PID/rundown fields and command role flags only. Kernel address never equals birth by definition. Lifecycle/session loss/frame proof still separate.'}, indent=2), encoding='utf8')
    return {'ownedPidsObserved': sorted({r['pid'] for r in report}), 'records': len(report),
            'roleFlags': {str(r['pid']): r.get('commandLineRoleFlag') for r in report if r['eventOpcode'] == 4},
            'actualBirthFields': [{k: v for k, v in r.items() if k in ['pid', 'CreateTime', 'CreationTime', 'ProcessCreateTime']} for r in report if any(k in r for k in ['CreateTime', 'CreationTime', 'ProcessCreateTime'])],
            'continuousBirthAndGpuFrames': 'NOT_RUN'}


check('same-retained-trace-and-source-bindings', inputs)
check('complete-native-playback-and-process-counts', playback)
check('actual-tdh-schema-and-property-bytes', schemas)
check('owned-process-rundown-fields-and-explicit-birth-gaps', owned)
for path, expected in bindings.items():
    assert sha(path) == expected, f'CHANGED_INPUT:{path}'
result = {'identity': 'r16-native-process-etl/1', 'status': 'PASS' if all(r['status'] == 'PASS' for r in rows) else 'FAIL',
          'passed': sum(r['status'] == 'PASS' for r in rows), 'failed': sum(r['status'] == 'FAIL' for r in rows),
          'cases': rows, 'qualification': 'NOT_RUN', 'hashes': bindings,
          'artifactHashes': {str(p): sha(p) for p in out.iterdir() if p.is_file()},
          'scope': 'Complete retained native playback/actual TDH bytes and owned-PID rundown inspection only;no continuous birth,per-session loss,owned frame/GPU budget or formal acceptance.'}
(out / 'result.json').write_text(json.dumps(result, indent=2), encoding='utf8')
print(json.dumps({'result': str(out / 'result.json'), 'status': result['status'], 'passed': result['passed'], 'failed': result['failed']}), flush=True)
raise SystemExit(result['status'] != 'PASS')
