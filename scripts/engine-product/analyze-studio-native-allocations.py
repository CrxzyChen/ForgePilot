"""Preserve all Chromium allocator views; never sum overlapping buckets."""
import hashlib
import json
from pathlib import Path
import sys

receipt_path = Path(sys.argv[1]).resolve()
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
receipt = read(receipt_path)
assert receipt['status'] == 'PASS' and receipt['changedInputs'] == [] and receipt['skips'] == []
assert receipt['identity'] == 'engine-memory-attribution/1'
assert receipt['scope'] == 'ALLOCATION_ATTRIBUTION_DIAGNOSTIC_NOT_QUALIFICATION'
for path, expected in (receipt['hashes'] | receipt['artifactHashes']).items():
    assert sha(path) == expected, path
root = Path(receipt['cases'][0]['details']['receipt']).parent
inputs = [Path(__file__).resolve(), receipt_path]


def raw(name):
    path = root / (name + '.json')
    inputs.append(path)
    return read(path)


seal = raw('diagnostic-trace-result')
assert seal['status'] == 'SEALED' and seal['forcedGc'] is False
assert not seal['result'].get('dataLossOccurred')
trace = raw('diagnostic-native-memory-trace')
assert (root / 'diagnostic-native-memory-trace.json').stat().st_size == seal['bytes']
events = [e for e in trace['traceEvents'] if 'allocators' in e.get('args', {}).get('dumps', {})]
groups = sorted({(e['ts'], e['id']) for e in events})
assert len(groups) == 2, 'Unexpected or missing dump: association ambiguous'
samples = []
for cycle, (timestamp, exported_id) in zip([8, 38], groups):
    dump = raw('diagnostic-dump-' + str(cycle))
    boundary = raw('cycle-' + str(cycle))
    assert dump['cycle'] == boundary['cycle'] == cycle and dump['result']['success']
    tree = boundary['afterCloseTree']
    assert tree['status'] == 'MEASURED' and not tree['uncertainAncestry']
    native = {p['pid']: p for p in tree['processes']}
    metrics = {p['pid']: p for p in dump['metrics']}
    rows = {}
    for event in events:
        if (event['ts'], event['id']) != (timestamp, exported_id):
            continue
        pid = event['pid']
        # Unknown trace owners remain explicit; no omitted external allocator data.
        row = rows.setdefault(pid, dict(pid=pid, metric=metrics.get(pid), native=native.get(pid),
                                        allocators={}, edges=[], processTotals=[]))
        data = event['args']['dumps']
        for name, value in data['allocators'].items():
            assert name not in row['allocators'], ('Duplicate allocator', pid, name)
            row['allocators'][name] = dict(guid=value.get('guid'), raw=value,
                bytes={k: int(v['value'], 16) for k, v in value.get('attrs', {}).items()
                       if v.get('type') == 'scalar' and v.get('units') == 'bytes'})
        row['edges'] += data.get('allocators_graph', [])
        if 'process_totals' in data:
            row['processTotals'].append(data['process_totals'])
    assert rows
    # Browser, renderer and GPU are required attribution targets. Auxiliary roles
    # may not expose allocator providers; report their missing coverage explicitly.
    for role in ['Browser', 'Tab', 'GPU']:
        owners = [p['pid'] for p in dump['metrics'] if p['type'] == role]
        assert len(owners) == 1 and owners[0] in rows and owners[0] in native, role
    samples.append(dict(cycle=cycle, requestedGuid=dump['result']['dumpGuid'], exportedId=exported_id,
        traceTimestamp=timestamp, rows=list(rows.values()),
        ownersWithoutAllocatorData=[p for p in dump['metrics'] if p['pid'] not in rows]))

first = {r['pid']: r for r in samples[0]['rows']}
comparisons = []
for last in samples[1]['rows']:
    before = first.get(last['pid'])
    if not before:
        continue
    if before['native'] and last['native']:
        assert before['native']['birthFileTime100ns'] == last['native']['birthFileTime100ns']
    changes = []
    for name in sorted(set(before['allocators']) | set(last['allocators'])):
        a, b = before['allocators'].get(name), last['allocators'].get(name)
        a_size, b_size = (a or {}).get('bytes', {}).get('size'), (b or {}).get('bytes', {}).get('size')
        # Missing nodes are not reported as observed zero bytes.
        changes.append(dict(name=name, before=a, after=b,
                            sizeDeltaBytes=b_size-a_size if a_size is not None and b_size is not None else None))
    changes.sort(key=lambda row: row['sizeDeltaBytes'] if row['sizeDeltaBytes'] is not None else -float('inf'), reverse=True)
    metric = last['metric'] or {}
    comparisons.append(dict(pid=last['pid'], role=metric.get('type', 'UNKNOWN'), service=metric.get('serviceName'),
        privateDeltaMiB=(last['native']['privateBytes']-before['native']['privateBytes'])/1048576
        if before['native'] and last['native'] else None,
        changes=changes))
output = root / 'native-allocation-analysis.json'
result = dict(identity='engine-studio-native-allocation-analysis/1', status='ANALYZED', qualification='NOT_RUN',
    association='Exactly two explicit detailed requests and two exported dump groups, in fixed 8/38 order. Exporter IDs and requested GUIDs remain distinct. No per-request independent timestamp was recorded; this is diagnostic association, not a timing qualification.',
    limitations=['Allocator buckets overlap hierarchically and via shared ownership: do not add them or equate them to OS commit.',
                 'Unexposed auxiliary-process allocators, unmapped nodes and absent size fields are not zero.',
                 'Natural GC, sampling and tracing affect this run. It is not numeric qualification or proof of leak causality.'],
    samples=samples, comparisons=comparisons, hashes={str(p): sha(p) for p in inputs})
output.write_text(json.dumps(result, indent=2)+'\n', encoding='utf8')
print(json.dumps(dict(output=str(output), comparisons=[dict(pid=r['pid'], role=r['role'], privateDeltaMiB=r['privateDeltaMiB'],
    largestGrowth=[dict(name=c['name'], sizeDeltaBytes=c['sizeDeltaBytes']) for c in r['changes'][:12]]) for r in comparisons])))
