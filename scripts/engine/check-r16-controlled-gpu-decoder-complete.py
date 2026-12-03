"""Decode retained controlled events; PID snapshot links never qualify GPU frames."""
from collections import Counter, defaultdict
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import time
import xml.etree.ElementTree as ET

root = Path(__file__).resolve().parents[2]
base = root / 'artifacts/engine-functional/r16-controlled-gpu-decoder'
base.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
print(json.dumps({'output': str(out), 'state': 'PREPARING_OFFLINE_DECODE'}), flush=True)
old = root / 'artifacts/engine-functional/r16-studio-wpr-window/retry-0tbdq6o4'
trace = old / 'wpr-control/studio.etl'
assembly_path = root / 'artifacts/engine-functional/r16-controlled-etl-assembly/run-di5c1ly2/result.json'
summary = root / 'artifacts/engine-functional/r16-controlled-etl-integrity/run-6k6xu7cz/summary.txt'
script = root / 'scripts/engine/decode-r16-controlled-gpu-etl.ps1'
watch_path = root / 'artifacts/engine-functional/r16-studio-wpr-window/export-retry-r5oqehkr/capture-request.json'
rows, bindings, events, metadata = [], {}, [], {}
device_map, context_map, queue_map = defaultdict(set), defaultdict(set), defaultdict(set)
ns = {'e': 'http://schemas.microsoft.com/win/2004/08/events/event',
      'm': 'http://schemas.microsoft.com/win/2004/08/events'}


def sha(path):
    digest = hashlib.sha256()
    with Path(path).open('rb') as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b''):
            digest.update(block)
    return digest.hexdigest()


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8-sig'))


def bind(path):
    path = Path(path).resolve()
    bindings[str(path)] = sha(path)


def check(identity, callback):
    try:
        rows.append({'id': identity, 'status': 'PASS', 'detail': callback()})
    except Exception as error:
        rows.append({'id': identity, 'status': 'FAIL', 'error': str(error)})
    print(json.dumps({'case': identity, 'status': rows[-1]['status']}), flush=True)


def integrity():
    original_script = root / 'scripts/engine/decode-r16-gpu-etl.ps1'
    original_bytes = original_script.read_bytes()
    assert original_bytes.count(b'-gt 300') == 1
    assert script.read_bytes() == original_bytes.replace(b'-gt 300', b'-gt 420'), 'DECODER_DERIVATIVE_CHANGED'
    bind(original_script)
    assembly = read(assembly_path)
    assert assembly['identity'] == 'r16-controlled-etl-assembly/1'
    assert assembly['status'] == 'PASS' and assembly['passed'] == 3 and assembly['failed'] == 0
    # This assembly has one flattened transitive hashes map and no separately
    # produced artifacts; its decoder/header raw artifacts are already in it.
    assert 'artifactHashes' not in assembly
    for path, expected in assembly['hashes'].items():
        bind(path)
        assert bindings[str(Path(path).resolve())] == expected, path
    assert sha(trace) == '471a6ca9f8464cad5e8e48abf81bb6551cee16f6d053669bdb8033d4af9f72bf'
    host = read(old / 'result.json')
    recorder = read(old / 'wpr-control/result.json')
    assert host['status'] == 'FAIL' and host['qualification'] == 'NOT_RUN'
    assert recorder['status'] == 'RECORDED_NOT_QUALIFIED' and recorder['failure'] is None
    assert recorder['finalStateVerified']
    assert host['warmTree']['rootPid'] == recorder['host']['pid'] == 38920
    assert host['warmTree']['rootBirth'] == recorder['host']['birth'] == '134358334301121446'
    assert host['warmTree']['status'] == 'MEASURED'
    return {'etlSha256': sha(trace), 'etlBytes': trace.stat().st_size,
            'host': 'FAIL', 'recorder': 'RECORDED_NOT_QUALIFIED',
            'integrityAssembly': str(assembly_path), 'reportedMergedHeaderLoss': [0, 0]}


def armed_helper():
    watch = read(watch_path)
    state_path = Path(watch['control']) / 'state.json'
    if not state_path.exists():
        return None
    state = read(state_path)
    if state.get('state') != 'ARMED' or state.get('nonce') != watch['nonce'] or state.get('requestSha256') != sha(watch_path):
        return None
    probe = subprocess.run([sys.executable, str(root / 'scripts/engine/probe-r16-process-identity.py'),
                            str(state['pid']), state['birth']], capture_output=True, timeout=15,
                           creationflags=subprocess.CREATE_NO_WINDOW)
    if probe.returncode != 0:
        return None
    observed = json.loads(probe.stdout)
    return observed if observed['status'] == 'IDENTITY_VERIFIED' and observed['actualBirth'] == state['birth'] else None


def decode():
    assert rows[0]['status'] == 'PASS', 'INPUT_INTEGRITY_FAILED'
    assert armed_helper() is None, 'LIVE_FRESH_RECORDER_TAKES_PRECEDENCE'
    command = ['pwsh', '-NoProfile', '-File', str(script), '-Trace', str(trace), '-Output', str(out)]
    row = {'command': command, 'startedUnixNs': str(time.time_ns()), 'endedUnixNs': None,
           'exitCode': None, 'pid': None, 'timedOut': False,
           'interruptedForActualCapture': None, 'error': None}
    child = None
    try:
        with (out / 'decoder.stdout').open('xb') as stdout, (out / 'decoder.stderr').open('xb') as stderr:
            child = subprocess.Popen(command, cwd=root, stdout=stdout, stderr=stderr,
                                     creationflags=subprocess.CREATE_NO_WINDOW)
            row['pid'] = child.pid
            deadline = time.monotonic() + 480
            while child.poll() is None:
                if time.monotonic() >= deadline:
                    row['timedOut'] = True
                    raise TimeoutError('OFFLINE_DECODER_SUPERVISION_TIMEOUT:480')
                observed = armed_helper()
                if observed is not None:
                    row['interruptedForActualCapture'] = observed
                    raise RuntimeError('NOT_RUN:LIVE_FRESH_RECORDER_TAKES_PRECEDENCE')
                try:
                    child.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    pass
            row['exitCode'] = child.returncode
            assert child.returncode == 0, f'DECODER_EXIT:{child.returncode}'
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
        (out / 'decoder-command.json').write_text(json.dumps(row, indent=2), encoding='utf8')
    receipt = read(out / 'decoder-result.json')
    assert receipt['status'] == 'PASS' and receipt['complete'] and receipt['failure'] is None
    assert receipt['changedInputs'] == [] and receipt['qualification'] == 'NOT_RUN'
    assert receipt['hashes'][str(trace)] == sha(trace)
    for path, expected in {**receipt['hashes'], **receipt['artifactHashes']}.items():
        bind(path)
        assert bindings[str(Path(path).resolve())] == expected, path
    for item in read(out / 'metadata.json'):
        key = (item['provider'], item['id'], item['version'])
        assert key not in metadata, f'DUPLICATE_SCHEMA:{key}'
        metadata[key] = item
    with (out / 'events.xml-lines').open(encoding='utf8') as stream:
        for index, line in enumerate(stream):
            xml = ET.fromstring(line)
            system = xml.find('e:System', ns)
            payload = defaultdict(list)
            for item in xml.findall('e:EventData/e:Data', ns):
                payload[item.attrib.get('Name')].append(item.text or '')
            events.append({'index': index, 'provider': system.find('e:Provider', ns).attrib['Name'],
                           **{name: int(system.findtext('e:' + label, namespaces=ns)) for name, label in
                              [('id', 'EventID'), ('version', 'Version'), ('task', 'Task'), ('opcode', 'Opcode')]},
                           'time': system.find('e:TimeCreated', ns).attrib['SystemTime'],
                           'headerPid': int(system.find('e:Execution', ns).attrib['ProcessID']),
                           'payload': dict(payload)})
    assert len(events) == receipt['events'] > 0
    selected_tasks = {m['task'] for m in metadata.values() if m['provider'] == 'Microsoft-Windows-DxgKrnl'}
    expected = Counter()
    pattern = re.compile(r'^\|\s+(\d+)\s+(Microsoft-Windows-(?:DxgKrnl|DXGI))\s+(\d+)\s+(\w+)\s+(\d+)\s+\{', re.M)
    opcodes = {'Info': 0, 'Start': 1, 'Stop': 2, 'DCStart': 3, 'DCStop': 4}
    for count, provider, task, opcode, version in pattern.findall(summary.read_text(encoding='utf-8-sig')):
        if provider == 'Microsoft-Windows-DxgKrnl' and int(task) not in selected_tasks:
            continue
        expected[(provider, int(task), int(opcode) if opcode.isdecimal() else opcodes[opcode], int(version))] += int(count)
    actual = Counter((e['provider'], e['task'], e['opcode'], e['version']) for e in events)
    assert expected and actual == expected, f'COUNT_MISMATCH:extra={actual - expected};missing={expected - actual}'
    counts = [{'provider': k[0], 'task': k[1], 'opcode': k[2], 'version': k[3],
               'expected': expected[k], 'actual': actual[k]} for k in sorted(actual)]
    (out / 'counts.json').write_text(json.dumps(counts, indent=2), encoding='utf8')
    return {'events': len(events), 'groups': len(counts), 'allSelectedEvents': True,
            'providers': dict(Counter(e['provider'] for e in events)), 'seconds': receipt['elapsedSeconds']}


def number(value):
    return int(value, 16) if value.startswith('0x') else int(value)


def field(event, name):
    values = event['payload'][name]
    assert len(values) == 1, f'SCALAR_FIELD_DUPLICATED:{event["index"]}:{name}'
    return values[0]


def pointer(value):
    return hex(number(value))


def schemas():
    assert rows[1]['status'] == 'PASS', 'COMPLETE_DECODER_REQUIRED'
    for event in events:
        schema = metadata.get((event['provider'], event['id'], event['version']))
        assert schema is not None, f'UNKNOWN_SCHEMA:{event["index"]}'
        assert (event['task'], event['opcode']) == (schema['task'], schema['opcode'])
        if event['provider'] != 'Microsoft-Windows-DxgKrnl':
            continue
        fields = {}
        for item in ET.fromstring(schema['template']).findall('m:data', ns):
            count = item.attrib.get('count', '1')
            fields[item.attrib['name']] = int(count) if count.isdecimal() else number(field(event, count))
        assert set(event['payload']).issubset(fields), f'UNKNOWN_FIELD:{event["index"]}'
        assert all(len(event['payload'].get(name, [])) == count or
                   (count == 0 and event['payload'].get(name) == ['']) for name, count in fields.items()), f'FIELD_COUNT:{event["index"]}'
        if event['id'] in [27, 29]:
            device_map[pointer(field(event, 'hDevice'))].add((number(field(event, 'hProcessId')), pointer(field(event, 'pDxgAdapter'))))
        elif event['id'] in [30, 32]:
            context_map[pointer(field(event, 'hContext'))].add(pointer(field(event, 'hDevice')))
        elif event['id'] in [422, 424]:
            for name in ['hHwQueue', 'ParentDxgHwQueue']:
                if number(field(event, name)):
                    queue_map[pointer(field(event, name))].add(pointer(field(event, 'hContext')))
    assert device_map and context_map and queue_map, 'MISSING_CONTEXT_MAP'
    report = {'device': {k: sorted(v) for k, v in device_map.items()},
              'context': {k: sorted(v) for k, v in context_map.items()},
              'queue': {k: sorted(v) for k, v in queue_map.items()},
              'limits': 'Local diagnostic handles. Conflicts retained;no public engine handle protocol or lifetime proof.'}
    (out / 'context-maps.json').write_text(json.dumps(report, indent=2), encoding='utf8')
    return {'devices': len(device_map), 'contexts': len(context_map), 'queueAliases': len(queue_map),
            'conflictingDevices': sum(len(v) != 1 for v in device_map.values()),
            'conflictingContexts': sum(len(v) != 1 for v in context_map.values()),
            'conflictingQueues': sum(len(v) != 1 for v in queue_map.values()), 'schemaRows': len(metadata)}


def owned():
    assert rows[2]['status'] == 'PASS', 'VALIDATED_CONTEXT_MAP_REQUIRED'
    host = read(old / 'result.json')
    snapshot = host['warmTree']
    owned_pids = {row['pid']: row for row in snapshot['processes'] if row['status'] == 'MEASURED'}
    assert len(owned_pids) == len(snapshot['processes'])
    links = []
    for device, owners in device_map.items():
        if len(owners) != 1:
            continue
        pid, adapter = next(iter(owners))
        if pid not in owned_pids:
            continue
        observed = owned_pids[pid]
        assert observed['birthFileTime100ns'] == observed['snapshotBirth']
        contexts = [key for key, values in context_map.items() if values == {device}]
        links.append({'device': device, 'adapter': adapter, 'pid': pid,
                      'birthAtWarmSnapshot': observed['birthFileTime100ns'], 'nameAtWarmSnapshot': observed['name'],
                      'contexts': contexts, 'status': 'PID_METADATA_LINK_TO_PRECAPTURE_SNAPSHOT',
                      'continuousBirthAndRole': 'NOT_ATTESTED', 'ownedFrame': 'NOT_RUN'})
    assert links and any(link['contexts'] for link in links), 'NO_OWNED_SNAPSHOT_CONTEXT_LINK'
    report = {'snapshotBeforeUnixNs': snapshot['beforeUnixNs'], 'snapshotAfterUnixNs': snapshot['afterUnixNs'],
              'ownedPidBirths': {str(pid): row['birthFileTime100ns'] for pid, row in owned_pids.items()},
              'links': links, 'ownedHeaderEventCounts': dict(Counter(e['headerPid'] for e in events if e['headerPid'] in owned_pids)),
              'limits': 'Sampled PID/birth at warm only. No end snapshot in failed host;no continuous process lifetime,exact role or complete frame/GPU execution proof.'}
    (out / 'owned-snapshot-links.json').write_text(json.dumps(report, indent=2), encoding='utf8')
    return {'ownedProcessesAtWarm': len(owned_pids), 'linkedDevices': len(links),
            'linkedPids': sorted({link['pid'] for link in links}),
            'linkedContexts': sum(len(link['contexts']) for link in links),
            'completedGpuFramesQualified': 0, 'continuousBirthAndRole': 'NOT_ATTESTED'}


for path in [Path(__file__), root / 'docs/testing/R16-CONTROLLED-GPU-DECODER-V2.json', script,
             assembly_path, summary, old / 'result.json', old / 'wpr-control/result.json', watch_path,
             root / 'scripts/engine/probe-r16-process-identity.py']:
    bind(path)
check('same-trace-retained-integrity-and-failures', integrity)
check('complete-selected-event-counts', decode)
check('installed-payload-schema-and-context-maps', schemas)
check('owned-process-snapshot-and-metadata-links', owned)
for path, expected in bindings.items():
    assert sha(path) == expected, f'CHANGED_INPUT:{path}'
result = {'identity': 'r16-controlled-gpu-decoder/2', 'status': 'PASS' if all(r['status'] == 'PASS' for r in rows) else 'FAIL',
          'passed': sum(r['status'] == 'PASS' for r in rows), 'failed': sum(r['status'] == 'FAIL' for r in rows),
          'cases': rows, 'qualification': 'NOT_RUN', 'hashes': bindings,
          'artifactHashes': {str(p): sha(p) for p in out.iterdir() if p.is_file()},
          'watcherInterruption': 'NOT_RUN_UNLESS_ACTUAL_COMMAND_RECEIPT_RECORDS_IT',
          'scope': 'Complete selected existing controlled ETL data and pre-capture PID snapshot links only. Original hostFAIL/decoder-auditFAIL remain. No600completedframes,continuous birth/role,mainpassGPU/RSS/DPI/device or formal acceptance.'}
(out / 'result.json').write_text(json.dumps(result, indent=2), encoding='utf8')
print(json.dumps({'result': str(out / 'result.json'), 'status': result['status'], 'passed': result['passed'], 'failed': result['failed']}), flush=True)
raise SystemExit(result['status'] != 'PASS')
