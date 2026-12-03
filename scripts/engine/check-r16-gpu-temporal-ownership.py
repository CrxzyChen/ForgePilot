"""Conservative lifetime-aware local ETW metadata correlation, not GPU timing."""
import base64
from collections import Counter, defaultdict
import hashlib
import json
from pathlib import Path
import tempfile
import traceback

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r16-gpu-temporal-ownership'
OUT = Path(tempfile.mkdtemp(prefix='run-', dir=BASE))
report = {'identity': 'r16-gpu-temporal-ownership/1', 'status': 'FAIL', 'qualification': 'NOT_RUN',
          'cases': [], 'hashes': {}, 'artifactHashes': {}}


def bind(path, expected=None):
    path = (ROOT / path).resolve()
    with path.open('rb') as f:
        sha = hashlib.file_digest(f, 'sha256').hexdigest()
    assert expected is None or sha == expected, str(path)
    report['hashes'][str(path)] = sha
    return path


def read(path):
    return json.loads(bind(path).read_text(encoding='utf8'))


def save(name, value):
    path = OUT / name
    path.write_text(json.dumps(value, indent=2), encoding='utf8')
    report['artifactHashes'][str(path)] = hashlib.sha256(path.read_bytes()).hexdigest()


class Lifetimes:
    def __init__(self):
        self.rows = defaultdict(list)
        self.active = {}
        self.anomalies = []

    def event(self, handle, timestamp, index, opcode, relation):
        assert handle and opcode in [1, 2, 3]
        current = self.active.get(handle)
        if opcode in [1, 3]:
            if current is not None:
                if opcode == 3 and current['relation'] == relation:
                    current['corroborations'].append(index)
                else:
                    current['valid'] = False
                    self.anomalies.append({'index': index, 'handle': handle, 'reason': 'CONFLICTING_OR_DUPLICATE_LIVE_OPEN'})
            else:
                row = {'handle': handle, 'generation': len(self.rows[handle]), 'start': timestamp,
                       'end': None, 'openIndex': index, 'closeIndex': None, 'relation': relation,
                       'valid': True, 'corroborations': []}
                self.rows[handle].append(row)
                self.active[handle] = row
        elif current is None:
            self.anomalies.append({'index': index, 'handle': handle, 'reason': 'STOP_WITHOUT_OPEN'})
        else:
            current['end'], current['closeIndex'] = timestamp, index
            if current['relation'] != relation:
                current['valid'] = False
                self.anomalies.append({'index': index, 'handle': handle, 'reason': 'STOP_RELATION_MISMATCH'})
            del self.active[handle]

    def at(self, handle, timestamp):
        rows = [r for r in self.rows.get(handle, []) if r['start'] < timestamp
                and (r['end'] is None or timestamp < r['end'])]
        if len(rows) != 1 or not rows[0]['valid']:
            raise ValueError('MISSING_BOUNDARY_OR_CONFLICTING_LIFETIME')
        return rows[0]


def parent(table, handle, child, timestamp):
    at_creation = table.at(handle, child['start'])
    at_event = table.at(handle, timestamp)
    if at_creation is not at_event:
        raise ValueError('PARENT_GENERATION_CHANGED')
    return at_event


def resolve_owner(device, context, queue, handle, timestamp):
    candidates = []
    for kind, table in [('context', context), ('queue', queue)]:
        try:
            candidates.append((kind, table.at(handle, timestamp)))
        except ValueError:
            pass
    if len(candidates) != 1:
        raise ValueError('UNKNOWN_OR_AMBIGUOUS_PACKET_ALIAS')
    kind, alias = candidates[0]
    ctx = alias if kind == 'context' else parent(context, alias['relation']['context'], alias, timestamp)
    dev = parent(device, ctx['relation']['device'], ctx, timestamp)
    return {'pid': dev['relation']['pid'], 'adapter': dev['relation']['adapter'],
            'node': ctx['relation']['node'], 'aliasKind': kind,
            'chain': [{'kind': k, 'handle': r['handle'], 'generation': r['generation'],
                       'openIndex': r['openIndex'], 'closeIndex': r['closeIndex']}
                      for k, r in ([('queue', alias)] if kind == 'queue' else []) + [('context', ctx), ('device', dev)]]}


def scalar(event, name):
    rows = [p for p in event['properties'] if p['name'] == name]
    assert len(rows) == 1, (event['index'], name)
    p = rows[0]
    raw = base64.b64decode(p['rawBase64'], validate=True)
    assert p['flags'] == 0 and (p['inType'], p['bytes']) in [(8, 4), (10, 8), (16, 8)]
    assert len(raw) == p['bytes']
    return int.from_bytes(raw, 'little')


try:
    contract = read('docs/testing/R16-GPU-TEMPORAL-OWNERSHIP.json')
    clock = read(contract['clockReceipt'])
    assert clock['status'] == 'PASS'
    raw = (ROOT / contract['raw']).resolve()
    bind(raw, clock['artifactHashes'][str(raw)])
    reference = read(BASE / 'reference.json')
    bind(BASE / 'reference-GpuTrace.cpp', reference['sha256'])
    bind(__file__)
    events = [json.loads(line) for line in raw.open(encoding='utf8')]
    assert len(events) == 68908 and len({e['index'] for e in events}) == len(events)
    device, context, queue = Lifetimes(), Lifetimes(), Lifetimes()
    metadata_count = 0
    for e in sorted(events, key=lambda e: (int(e['timestamp']), e['index'])):
        if e['provider'] != '802ec45a-1e99-4b83-9920-87c98277ba9d' or e['task'] not in [19, 20, 255]:
            continue
        if e['task'] == 19:
            table, handle = device, scalar(e, 'hDevice')
            relation = {'pid': scalar(e, 'hProcessId'), 'adapter': scalar(e, 'pDxgAdapter')}
        elif e['task'] == 20:
            table, handle = context, scalar(e, 'hContext')
            relation = {'device': scalar(e, 'hDevice'), 'node': scalar(e, 'NodeOrdinal'), 'affinity': scalar(e, 'EngineAffinity')}
        else:
            table, handle = queue, scalar(e, 'ParentDxgHwQueue')
            relation = {'context': scalar(e, 'hContext')}
        table.event(handle, int(e['timestamp']), e['index'], e['opcode'], relation)
        metadata_count += 1
    save('lifetimes.json', {k: {'lifetimes': [r for values in t.rows.values() for r in values], 'anomalies': t.anomalies}
                            for k, t in [('device', device), ('context', context), ('queue', queue)]})
    report['cases'].append({'id': 'complete-bound-raw-input-and-metadata-lifetimes', 'status': 'PASS',
        'selectedEvents': len(events), 'metadataEvents': metadata_count,
        'lifetimeCounts': {k: sum(map(len, t.rows.values())) for k, t in [('device', device), ('context', context), ('queue', queue)]},
        'anomalies': {k: len(t.anomalies) for k, t in [('device', device), ('context', context), ('queue', queue)]}})
    resolved, counts, owned = [], Counter(), Counter()
    for e in events:
        if e['provider'] != '802ec45a-1e99-4b83-9920-87c98277ba9d' or e['task'] not in [8, 9]:
            continue
        name = 'hHwQueue' if e['id'] in [450, 451] else 'hContext'
        row = {'index': e['index'], 'eventId': e['id'], 'timestamp': e['timestamp'], 'handle': scalar(e, name)}
        try:
            row.update(status='TEMPORAL_METADATA_PID_LINK', **resolve_owner(device, context, queue, row['handle'], int(e['timestamp'])))
            if row['pid'] == contract['ownedGpuPid']:
                owned[e['id']] += 1
        except ValueError as error:
            row.update(status='UNRESOLVED', reason=str(error))
        counts[row['status']] += 1
        resolved.append(row)
    save('packet-ownership.json', resolved)
    assert len(resolved) == sum(counts.values())
    timestamp_events = sum(e['task'] == 108 and e['provider'].startswith('802ec45a') for e in events)
    report['cases'].append({'id': 'every-packet-resolved-or-explicitly-unresolved', 'status': 'PASS',
        'packetEvents': len(resolved), 'statusCounts': dict(counts), 'targetPid': contract['ownedGpuPid'],
        'targetPidEventIds': dict(owned), 'recordQueuePacketTimestampsEvents': timestamp_events,
        'qualifiedGpuFrames': 0, 'scope': 'Temporal metadata links only; no packet elapsed-time or main-pass GPU claim.'})

    # Independent modeled lifetimes exercise rejection, not hardware semantics.
    t = Lifetimes()
    t.event(1, 1, 1, 1, {'owner': 10})
    t.event(1, 3, 2, 2, {'owner': 10})
    t.event(1, 5, 3, 1, {'owner': 20})
    assert t.at(1, 2)['relation']['owner'] == 10 and t.at(1, 6)['relation']['owner'] == 20
    negatives = []

    def denied(name, fn):
        try:
            fn()
        except ValueError as error:
            negatives.append({'id': name, 'rejected': str(error)})
        else:
            raise AssertionError('NEGATIVE_ACCEPTED:' + name)

    denied('closed-gap', lambda: t.at(1, 4))
    denied('exact-open-boundary', lambda: t.at(1, 5))
    denied('exact-close-boundary', lambda: t.at(1, 3))
    denied('missing-handle', lambda: t.at(9, 6))
    denied('recycled-parent', lambda: parent(t, 1, {'start': 2}, 6))
    t.event(1, 7, 4, 1, {'owner': 30})
    denied('conflicting-overlap', lambda: t.at(1, 8))
    d, c, q = Lifetimes(), Lifetimes(), Lifetimes()
    d.event(10, 1, 0, 1, {'pid': 11, 'adapter': 1})
    c.event(20, 2, 1, 1, {'device': 10, 'node': 0, 'affinity': 1})
    q.event(30, 3, 2, 1, {'context': 20})
    assert resolve_owner(d, c, q, 30, 4)['pid'] == 11
    q.event(30, 5, 3, 2, {'context': 20})
    q.event(30, 6, 4, 1, {'context': 99})
    denied('recycled-alias-missing-new-context', lambda: resolve_owner(d, c, q, 30, 7))
    d.event(10, 8, 5, 2, {'pid': 11, 'adapter': 1})
    denied('parent-retired-child-remains', lambda: resolve_owner(d, c, q, 20, 9))
    report['cases'].append({'id': 'generation-and-ambiguity-rejection-vectors', 'status': 'PASS',
                            'handleReusePositive': True, 'queueParentPositive': True, 'negatives': negatives})
    report['status'] = 'PASS'
except Exception:
    report['error'] = traceback.format_exc()
(OUT / 'result.json').write_text(json.dumps(report, indent=2), encoding='utf8')
print(json.dumps({'status': report['status'], 'cases': report['cases'], 'path': str(OUT / 'result.json'), 'error': report.get('error')}))
raise SystemExit(report['status'] != 'PASS')
