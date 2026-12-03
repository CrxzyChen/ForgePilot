"""Independently verify saved lifetimes against original ETW scalar records."""
import base64
from collections import Counter
import hashlib
import json
from pathlib import Path
import sys
import tempfile
import traceback

source = Path(sys.argv[1])
out = Path(tempfile.mkdtemp(prefix='evidence-', dir=source.parent.parent))
report = {'identity': 'r16-gpu-temporal-ownership-evidence/1', 'status': 'FAIL',
          'qualification': 'NOT_RUN', 'cases': [], 'hashes': {}}


def digest(p):
    with Path(p).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def bind(p, expected=None):
    sha = digest(p)
    assert expected is None or sha == expected, str(p)
    report['hashes'][str(p)] = sha
    return Path(p)


def read(p):
    return json.loads(bind(p).read_text(encoding='utf8'))


try:
    r = read(source)
    assert r['status'] == 'PASS' and len(r['cases']) == 3 and all(c['status'] == 'PASS' for c in r['cases'])
    for p, h in {**r['hashes'], **r['artifactHashes']}.items():
        bind(p, h)
    contract = read('docs/testing/R16-GPU-TEMPORAL-OWNERSHIP.json')
    clock_contract = read('docs/testing/R16-NATIVE-GPU-CLOCK.json')
    assert 108 in clock_contract['dxgkrnlTasks']
    events = [json.loads(line) for line in bind(contract['raw']).open(encoding='utf8')]
    by_index = {e['index']: e for e in events}
    assert len(events) == len(by_index) == 68908
    lifetimes = read(source.parent / 'lifetimes.json')
    resolved = read(source.parent / 'packet-ownership.json')
    coverage = set()
    tables = {}

    def value(e, field):
        p, = [p for p in e['properties'] if p['name'] == field]
        b = base64.b64decode(p['rawBase64'], validate=True)
        assert p['flags'] == 0 and len(b) == p['bytes']
        assert (p['inType'], len(b)) in [(8, 4), (10, 8), (13, 4), (16, 8)]
        if p['inType'] == 13:
            assert int.from_bytes(b, 'little') in [0, 1], 'INVALID_BOOLEAN_PAYLOAD'
        return int.from_bytes(b, 'little')

    fields = {'device': ('hDevice', {'pid': 'hProcessId', 'adapter': 'pDxgAdapter'}),
              'context': ('hContext', {'device': 'hDevice', 'node': 'NodeOrdinal', 'affinity': 'EngineAffinity'}),
              'queue': ('ParentDxgHwQueue', {'context': 'hContext'})}
    for kind, data in lifetimes.items():
        table = {}
        key, links = fields[kind]
        for row in data['lifetimes']:
            opened = by_index[row['openIndex']]
            assert opened['opcode'] in [1, 3] and int(opened['timestamp']) == row['start']
            assert value(opened, key) == row['handle']
            assert {name: value(opened, field) for name, field in links.items()} == row['relation']
            coverage.add(opened['index'])
            if row['closeIndex'] is not None:
                closed = by_index[row['closeIndex']]
                assert closed['opcode'] == 2 and int(closed['timestamp']) == row['end']
                assert row['start'] < row['end'] and value(closed, key) == row['handle']
                if row['valid']:
                    assert {name: value(closed, field) for name, field in links.items()} == row['relation']
                coverage.add(closed['index'])
            else:
                assert row['end'] is None
            for index in row['corroborations']:
                event = by_index[index]
                assert event['opcode'] == 3 and value(event, key) == row['handle']
                assert {name: value(event, field) for name, field in links.items()} == row['relation']
                coverage.add(index)
            table.setdefault(row['handle'], []).append(row)
        for handle, rows in table.items():
            assert [x['generation'] for x in rows] == list(range(len(rows)))
            for a, b in zip(rows, rows[1:]):
                assert a['end'] is not None and a['end'] <= b['start']
        for anomaly in data['anomalies']:
            assert anomaly['reason'] == 'STOP_WITHOUT_OPEN', 'Other actual anomalies require explicit review'
            event = by_index[anomaly['index']]
            assert event['opcode'] == 2 and value(event, key) == anomaly['handle']
            assert not any(row['start'] < int(event['timestamp']) and
                           (row['end'] is None or int(event['timestamp']) < row['end'])
                           for row in table.get(anomaly['handle'], []))
            coverage.add(event['index'])
        tables[kind] = table
    metadata = {e['index'] for e in events if e['provider'].startswith('802ec45a') and e['task'] in [19, 20, 255]}
    assert coverage == metadata and len(metadata) == 995
    report['cases'].append({'id': 'all995-metadata-records-and782-lifetimes-independently-checked', 'status': 'PASS',
                            'orphanContextStopsRetained': 6})

    def live(kind, handle, timestamp):
        matches = [x for x in tables[kind].get(handle, []) if x['valid'] and x['start'] < timestamp
                   and (x['end'] is None or timestamp < x['end'])]
        return matches[0] if len(matches) == 1 else None

    packets = [e for e in events if e['provider'].startswith('802ec45a') and e['task'] in [8, 9]]
    assert [x['index'] for x in resolved] == [x['index'] for x in packets]
    owned, outcomes, present_threads = Counter(), Counter(), Counter()
    for result, event in zip(resolved, packets):
        timestamp = int(event['timestamp'])
        handle = value(event, 'hHwQueue' if event['id'] in [450, 451] else 'hContext')
        assert result['handle'] == handle and result['timestamp'] == event['timestamp'] and result['eventId'] == event['id']
        aliases = [(k, live(k, handle, timestamp)) for k in ['context', 'queue']]
        aliases = [(k, x) for k, x in aliases if x is not None]
        valid = len(aliases) == 1
        chain = []
        if valid:
            kind, alias = aliases[0]
            ctx = alias if kind == 'context' else live('context', alias['relation']['context'], timestamp)
            valid = ctx is not None and (kind == 'context' or live('context', alias['relation']['context'], alias['start']) is ctx)
        if valid:
            dev = live('device', ctx['relation']['device'], timestamp)
            valid = dev is not None and live('device', ctx['relation']['device'], ctx['start']) is dev
        if valid:
            assert result['status'] == 'TEMPORAL_METADATA_PID_LINK'
            assert (result['pid'], result['adapter'], result['node']) == (dev['relation']['pid'], dev['relation']['adapter'], ctx['relation']['node'])
            parts = ([('queue', alias)] if kind == 'queue' else []) + [('context', ctx), ('device', dev)]
            expected = [{'kind': k, 'handle': x['handle'], 'generation': x['generation'],
                         'openIndex': x['openIndex'], 'closeIndex': x['closeIndex']} for k, x in parts]
            assert result['chain'] == expected and result['aliasKind'] == kind
            if result['pid'] == contract['ownedGpuPid']:
                owned[event['id']] += 1
                if event['id'] == 178 and value(event, 'bPresent'):
                    present_threads[event['threadId']] += 1
        else:
            assert result['status'] == 'UNRESOLVED'
        outcomes[result['status']] += 1
    assert dict(outcomes) == r['cases'][1]['statusCounts']
    assert {str(k): v for k, v in owned.items()} == r['cases'][1]['targetPidEventIds']
    assert sum(owned.values()) == 10001 and len(packets) == 55083
    assert not any(e['task'] == 108 and e['provider'].startswith('802ec45a') for e in events)
    dxgi_threads = Counter(e['threadId'] for e in events if e['provider'].startswith('ca11c036')
                          and e['id'] == 42 and e['headerPid'] == contract['ownedGpuPid'])
    report['cases'].append({'id': 'all55083-packet-resolutions-and-target-ownership-recomputed', 'status': 'PASS',
        'outcomes': dict(outcomes), 'targetPidRecords': sum(owned.values()),
        'kernelPresentPacketThreads': dict(present_threads), 'dxgiPresentThreads': dict(dxgi_threads),
        'recordQueuePacketTimestamps': 0,
        'implication': 'Kernel present packets and DXGI API calls use different observed threads; same-thread containment cannot connect them. No nearest-time join is accepted.'})
    bridge = read('artifacts/engine-functional/r16-display-present-bridge/run-c10s5jm4/result.json')
    case = next(c for c in bridge['cases'] if c['id'] == 'conservative-display-present-association')['detail']
    assert case['associatedPresentedFrames'] == 597 and case['minimumCompleteFrames'] == 600
    assert case['frameCountQualification'] == 'FAIL' and case['gpuMainPassQualification'] == 'NOT_RUN'
    report['cases'].append({'id': 'original-frame-and-mainpass-limitations-preserved', 'status': 'PASS',
                            'completePresentedFrames': 597, 'requiredFrames': 600, 'qualifiedGpuFrames': 0})
    bind(__file__)
    report['status'] = 'PASS'
except Exception:
    report['error'] = traceback.format_exc()
(out / 'result.json').write_text(json.dumps(report, indent=2), encoding='utf8')
print(json.dumps({'status': report['status'], 'cases': report['cases'], 'path': str(out / 'result.json'), 'error': report.get('error')}))
raise SystemExit(report['status'] != 'PASS')
