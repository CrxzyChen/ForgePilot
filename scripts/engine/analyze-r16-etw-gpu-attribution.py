"""Preserve actual ETL metadata/packet correlation; never qualify GPU timing."""
import argparse
from collections import Counter, defaultdict
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import re
import tempfile
import xml.etree.ElementTree as ET

parser = argparse.ArgumentParser()
parser.add_argument('decoder', type=Path)
parser.add_argument('capability_audit', type=Path)
args = parser.parse_args()
root = Path(__file__).resolve().parents[2]
base = root / 'artifacts/engine-functional/r16-etw-gpu-attribution-evidence'
base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
rows, bindings = [], {}
events, metadata, expected_counts = [], {}, Counter()
ns = {'e': 'http://schemas.microsoft.com/win/2004/08/events/event',
      'm': 'http://schemas.microsoft.com/win/2004/08/events'}


def sha(path):
    digest = hashlib.sha256()
    with path.open('rb') as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b''):
            digest.update(chunk)
    return digest.hexdigest()


def read(path):
    return json.loads(path.read_text(encoding='utf-8-sig'))


def bind(path):
    path = path.resolve()
    bindings[str(path)] = sha(path)


def audit_hashes(receipt):
    for label, expected in (receipt['hashes'] | receipt['artifactHashes']).items():
        path = Path(label)
        if not path.is_absolute():
            path = root / path
        bind(path)
        assert bindings[str(path.resolve())] == expected, f'changed: {label}'


def check(identity, action):
    try:
        rows.append({'id': identity, 'status': 'PASS', 'detail': action()})
    except Exception as error:
        rows.append({'id': identity, 'status': 'FAIL', 'error': str(error)})


decoder = read(args.decoder)
capability = read(args.capability_audit)
raw = args.decoder.resolve().parent
summary = args.capability_audit.resolve().parent / 'summary.txt'


def integrity():
    assert decoder['identity'] == 'r16-etw-gpu-decoder/1'
    assert decoder['status'] == 'PASS' and decoder['complete']
    assert decoder['changedInputs'] == [] and decoder['failure'] is None
    assert decoder['qualification'] == 'NOT_RUN'
    assert capability['identity'] == 'r16-authorized-wpr-capability/1'
    assert capability['status'] == 'PASS' and capability['passed'] == 3
    assert all(row['status'] == 'PASS' for row in capability['cases'])
    audit_hashes(decoder)
    audit_hashes(capability)
    bind(args.decoder)
    bind(args.capability_audit)
    original = read(Path(capability['originalReceipt']))
    trace_path = Path(original['commands'][6]['command'][2]).resolve()
    assert str(trace_path) in decoder['hashes'], 'decoder trace is not capability trace'
    assert decoder['hashes'][str(trace_path)] == original['hashes'][str(trace_path)]
    summary_text = summary.read_text(encoding='utf-8-sig')
    lost = re.search(r'Total Events\s+Lost\s+(\d+)', summary_text)
    assert lost and int(lost[1]) == 0
    return {'bindings': len(bindings), 'traceBytes': trace_path.stat().st_size,
            'traceSha256': sha(trace_path), 'reportedLostEvents': int(lost[1])}


def timestamp(value):
    match = re.fullmatch(r'(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)\.(\d{1,7})Z', value)
    assert match, value
    seconds = int(datetime.strptime(match[1], '%Y-%m-%dT%H:%M:%S').replace(tzinfo=timezone.utc).timestamp())
    return seconds * 10_000_000 + int(match[2].ljust(7, '0'))


def read_events():
    for index, line in enumerate((raw / 'events.xml-lines').read_text(encoding='utf8').splitlines()):
        xml = ET.fromstring(line)
        system = xml.find('e:System', ns)
        provider = system.find('e:Provider', ns).attrib['Name']
        data = [(item.attrib.get('Name'), item.text or '') for item in xml.findall('e:EventData/e:Data', ns)]
        values = defaultdict(list)
        for name, value in data:
            values[name].append(value)
        events.append({'index': index, 'provider': provider,
                       'id': int(system.findtext('e:EventID', namespaces=ns)),
                       'version': int(system.findtext('e:Version', namespaces=ns)),
                       'task': int(system.findtext('e:Task', namespaces=ns)),
                       'opcode': int(system.findtext('e:Opcode', namespaces=ns)),
                       'recordId': int(system.findtext('e:EventRecordID', namespaces=ns)),
                       'timestamp': system.find('e:TimeCreated', ns).attrib['SystemTime'],
                       'time100ns': timestamp(system.find('e:TimeCreated', ns).attrib['SystemTime']),
                       'headerPid': int(system.find('e:Execution', ns).attrib['ProcessID']),
                       'payload': dict(data), 'payloadValues': dict(values)})
    assert len(events) == decoder['events'] > 0
    return events


def counts():
    assert rows[0]['status'] == 'PASS', 'input audit failed'
    for item in read(raw / 'metadata.json'):
        metadata[(item['provider'], item['id'], item['version'])] = item
    read_events()
    selected_tasks = {item['task'] for item in metadata.values() if item['provider'] == 'Microsoft-Windows-DxgKrnl'}
    pattern = re.compile(r'^\|\s+(\d+)\s+(Microsoft-Windows-(?:DxgKrnl|DXGI))\s+(\d+)\s+(\w+)\s+(\d+)\s+\{', re.M)
    opcode_names = {'Info': 0, 'Start': 1, 'Stop': 2, 'DCStart': 3, 'DCStop': 4}
    for count, provider, task, opcode, version in pattern.findall(summary.read_text(encoding='utf-8-sig')):
        if provider == 'Microsoft-Windows-DxgKrnl' and int(task) not in selected_tasks:
            continue
        opcode_value = int(opcode) if opcode.isdecimal() else opcode_names[opcode]
        expected_counts[(provider, int(task), opcode_value, int(version))] += int(count)
    actual = Counter((e['provider'], e['task'], e['opcode'], e['version']) for e in events)
    assert expected_counts and actual == expected_counts, f'count mismatch: {actual - expected_counts}, missing: {expected_counts - actual}'
    report = [{'provider': key[0], 'task': key[1], 'opcode': key[2], 'version': key[3],
               'expected': expected_counts[key], 'actual': actual[key]} for key in sorted(actual)]
    (out / 'counts.json').write_text(json.dumps(report, indent=2), encoding='utf8')
    return {'events': len(events), 'counterGroups': len(report),
            'providers': dict(Counter(e['provider'] for e in events)), 'allSelectedEvents': True}


device_map, context_map, queue_map = defaultdict(set), defaultdict(set), defaultdict(set)


def number(value):
    return int(value, 16) if value.startswith('0x') else int(value)


def pointer(value):
    return hex(number(value))


def correlate(context):
    device = context_map.get(context, set())
    if not device:
        parents = queue_map.get(context, set())
        if len(parents) == 1:
            device = context_map.get(next(iter(parents)), set())
    if len(device) != 1:
        return {'status': 'UNKNOWN_OR_AMBIGUOUS_CONTEXT'}
    owners = device_map.get(next(iter(device)), set())
    if len(owners) != 1:
        return {'status': 'UNKNOWN_OR_AMBIGUOUS_DEVICE'}
    pid, adapter = next(iter(owners))
    return {'status': 'RUNDOWN_METADATA_CORRELATION', 'pid': pid, 'adapter': adapter,
            'processBirth': 'NOT_BOUND', 'ownedStudioFrame': 'NOT_BOUND'}


def schemas():
    assert rows[1]['status'] == 'PASS', 'event count audit failed'
    missing = []
    for event in events:
        schema = metadata.get((event['provider'], event['id'], event['version']))
        if schema is None:
            missing.append(event['index'])
            continue
        assert (event['task'], event['opcode']) == (schema['task'], schema['opcode'])
        if event['provider'] != 'Microsoft-Windows-DxgKrnl':
            continue
        d = event['payload']
        template = ET.fromstring(schema['template'])
        fields = {}
        for item in template.findall('m:data', ns):
            count = item.attrib.get('count', '1')
            fields[item.attrib['name']] = int(count) if count.isdecimal() else number(d[count])
        assert set(d).issubset(fields), f'payload fields {event["index"]}'
        assert all(len(event['payloadValues'].get(name, [])) == count or
                   (count == 0 and event['payloadValues'].get(name) == [''])
                   for name, count in fields.items()), f'payload count {event["index"]}'
        if event['id'] in [27, 29]:
            device_map[pointer(d['hDevice'])].add((number(d['hProcessId']), pointer(d['pDxgAdapter'])))
        elif event['id'] in [30, 32]:
            context_map[pointer(d['hContext'])].add(pointer(d['hDevice']))
        elif event['id'] in [422, 424]:
            parent = pointer(d['hContext'])
            for field in ['hHwQueue', 'ParentDxgHwQueue']:
                if number(d[field]):
                    queue_map[pointer(d[field])].add(parent)
    assert missing == [], f'unknown schemas: {missing[:20]}'
    assert device_map and context_map and queue_map
    stats = {'devices': len(device_map), 'contexts': len(context_map), 'queueAliases': len(queue_map),
             'conflictingDevices': sum(len(v) != 1 for v in device_map.values()),
             'conflictingContexts': sum(len(v) != 1 for v in context_map.values()),
             'conflictingQueues': sum(len(v) != 1 for v in queue_map.values()),
             'schemaRows': len(metadata), 'missingSchemas': missing}
    (out / 'metadata-correlation.json').write_text(json.dumps(stats, indent=2), encoding='utf8')
    return stats


def packets():
    assert rows[2]['status'] == 'PASS', 'metadata audit failed'
    pending, paired, boundary = {}, [], []
    for event in sorted(events, key=lambda e: (e['time100ns'], e['index'])):
        if event['provider'] != 'Microsoft-Windows-DxgKrnl':
            continue
        eid, d = event['id'], event['payload']
        if eid in [175, 177]:
            context = pointer(d['hContext'])
            key = ('LEGACY_DMA_BOUNDARY_WALL', context, number(d['ulQueueSubmitSequence']),
                   number(d['uliSubmissionId' if eid == 175 else 'uliCompletionId']))
            start = eid == 175
            if key[2] == 0 or (not start and number(d['InterruptType']) != 1):
                boundary.append({'index': event['index'], 'reason': 'ZERO_SEQUENCE_OR_NON_COMPLETION_INTERRUPT'})
                continue
        elif eid in [178, 244, 245, 180]:
            context = pointer(d['hContext'])
            key = ('QUEUE_WALL_PROXY', context, number(d['SubmitSequence']))
            start = eid != 180
        elif eid in [450, 451]:
            context = pointer(d['hHwQueue'])
            key = ('HW_PROGRESS_WALL_PROXY', context, number(d['ProgressFenceValue']))
            start = eid == 450
        else:
            continue
        if start:
            if key in pending:
                previous = pending.pop(key)
                boundary.append({'indices': [previous['index'] if previous else None, event['index']], 'reason': 'DUPLICATE_ACTIVE_PACKET'})
                pending[key] = None
            else:
                pending[key] = event
            continue
        if key not in pending:
            boundary.append({'index': event['index'], 'reason': 'END_WITHOUT_START', 'kind': key[0]})
            continue
        prior = pending.pop(key)
        if prior is None:
            boundary.append({'index': event['index'], 'reason': 'AMBIGUOUS_END'})
            continue
        assert event['time100ns'] >= prior['time100ns']
        flagged = d.get('bPreempted') == 'true' or d.get('bTimeouted') == 'true'
        if key[0] == 'LEGACY_DMA_BOUNDARY_WALL':
            assert d['PacketType'] == prior['payload']['PacketType']
        pair = {'kind': key[0], 'startIndex': prior['index'], 'endIndex': event['index'],
                'elapsed100ns': event['time100ns'] - prior['time100ns'],
                'flaggedPreemptedOrTimedOut': flagged,
                'queueClass': 'WAIT' if prior['id'] == 244 else 'SIGNAL' if prior['id'] == 245 else 'OTHER',
                'correlation': correlate(context), 'gpuMainPass': 'NOT_RUN'}
        paired.append(pair)
    for event in pending.values():
        boundary.append({'index': event['index'] if event else None, 'reason': 'START_WITHOUT_END'})
    assert paired
    assert any(p['kind'] == 'LEGACY_DMA_BOUNDARY_WALL' for p in paired)
    assert any(p['kind'] == 'QUEUE_WALL_PROXY' for p in paired)
    assert any(p['kind'] == 'HW_PROGRESS_WALL_PROXY' for p in paired)
    counts = dict(Counter(p['kind'] for p in paired))
    assert not any(p.get('gpuMainPass') != 'NOT_RUN' for p in paired)
    report = {'pairs': paired, 'boundaries': boundary,
              'limits': 'Pair elapsed values include queue/scheduler costs; not GPU hardware execution or per-frame main-pass timing. All PIDs derive only from metadata, not owned-process birth attestation.'}
    (out / 'packet-correlation.json').write_text(json.dumps(report, indent=2), encoding='utf8')
    return {'pairs': counts, 'boundaries': dict(Counter(b['reason'] for b in boundary)),
            'metadataCorrelatedPairs': sum(p['correlation']['status'] == 'RUNDOWN_METADATA_CORRELATION' for p in paired),
            'flaggedPairs': sum(p['flaggedPreemptedOrTimedOut'] for p in paired),
            'waitPairs': sum(p['queueClass'] == 'WAIT' for p in paired), 'gpuQualifiedFrames': 0}


for identity, action in [('exact-retained-input-and-tool-bindings', integrity),
                         ('complete-filtered-event-counts', counts),
                         ('raw-payload-schema-and-metadata-correlation', schemas),
                         ('packet-boundaries-and-proxy-separation', packets)]:
    check(identity, action)
bind(Path(__file__))
bind(root / 'docs/testing/R16-ETW-GPU-ATTRIBUTION.json')
result = {'identity': 'r16-etw-gpu-attribution/1',
          'status': 'PASS' if all(row['status'] == 'PASS' for row in rows) else 'FAIL',
          'qualification': 'NOT_RUN', 'cases': rows,
          'passed': sum(row['status'] == 'PASS' for row in rows),
          'failed': sum(row['status'] == 'FAIL' for row in rows),
          'decoder': str(args.decoder.resolve()), 'capabilityAudit': str(args.capability_audit.resolve()),
          'hashes': bindings, 'artifactHashes': {str(p): sha(p) for p in out.iterdir() if p.is_file()},
          'scope': 'Complete selected ETL decoding and metadata/packet correlation only. Uncontrolled workload, no PID birth or owned frame association; GPU/CPU/RSS and formal R16 qualification remain NOT_RUN.'}
(out / 'result.json').write_text(json.dumps(result, indent=2), encoding='utf8')
print(json.dumps({'result': str(out / 'result.json'), 'status': result['status'],
                  'passed': result['passed'], 'failed': result['failed']}))
raise SystemExit(result['status'] != 'PASS')
