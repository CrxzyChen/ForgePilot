"""Attribute Chromium allocator sizes; hierarchical buckets must not be summed."""
import hashlib
import json
from pathlib import Path
import sys

root = Path(sys.argv[1]).resolve()
trace = json.loads((root / 'native-memory-trace.json').read_text(encoding='utf-8'))
dumps = json.loads((root / 'memory-dumps.json').read_text(encoding='utf-8'))
assert len(dumps) == 30 and all(d['result']['success'] for d in dumps)
events = [e for e in trace['traceEvents'] if 'allocators' in e.get('args', {}).get('dumps', {})]
groups = sorted({(e['ts'], e['id']) for e in events})
# This JSON exporter renumbers memory-dump IDs (0..29 vs CDP replies1..30).
# Associate only a complete one-to-one ordered sequence, with independently
# recorded wall-clock intervals agreeing. Preserve both IDs; do not relabel.
assert len(groups) == len(dumps)
offsets = [int(d['tree']['beforeUnixNs']) / 1000 - g[0] for d, g in zip(dumps, groups)]
assert max(offsets) - min(offsets) < 100000, 'Memory dump/cycle association ambiguous'
samples = []
for dump, (timestamp, exported_id) in zip(dumps, groups):
    pids = {p['pid']: p for p in dump['tree']['processes']}
    metrics = {p['pid']: p['type'] for p in dump['metrics']}
    rows = {}
    for event in events:
        if event.get('id') != exported_id or event['pid'] not in pids:
            continue
        pid = event['pid']
        allocators = {}
        for name, value in event['args']['dumps']['allocators'].items():
            attrs = {key: int(v['value'], 16) for key, v in value.get('attrs', {}).items() if v.get('type') == 'scalar' and v.get('units') == 'bytes'}
            if attrs:
                allocators[name] = attrs
        row = rows.setdefault(pid, {'pid': pid, 'type': metrics.get(pid, 'unknown'), 'rssBytes': pids[pid]['rssBytes'], 'privateBytes': pids[pid]['privateBytes'], 'allocators': {}})
        assert not set(row['allocators']) & set(allocators), 'Duplicated allocator records'
        row['allocators'].update(allocators)
    assert rows
    samples.append({'label': dump['label'], 'requestedGuid': dump['result']['dumpGuid'], 'exportedId': exported_id, 'traceTimestamp': timestamp, 'association': 'Ordered complete sequence and wall-clock interval agreement; exported IDs differ from request IDs.', 'rows': list(rows.values())})
first = {r['pid']: r for r in samples[0]['rows']}
comparisons = []
for row in samples[-1]['rows']:
    if row['pid'] not in first:
        continue
    warm = first[row['pid']]
    changes = []
    for name in set(row['allocators']) | set(warm['allocators']):
        a, b = warm['allocators'].get(name, {}), row['allocators'].get(name, {})
        before, after = a.get('size', 0), b.get('size', 0)
        changes.append({'name': name, 'beforeBytes': before, 'afterBytes': after, 'sizeDeltaBytes': after-before, 'before': a, 'after': b})
    changes.sort(key=lambda r: r['sizeDeltaBytes'], reverse=True)
    comparisons.append({'pid': row['pid'], 'type': row['type'], 'rssDeltaMiB': (row['rssBytes']-warm['rssBytes'])/1048576, 'privateDeltaMiB': (row['privateBytes']-warm['privateBytes'])/1048576, 'largestSizeGrowth': changes[:25], 'rootAllocators': [r for r in changes if '/' not in r['name']]})
inputs = [root/'native-memory-trace.json', root/'memory-dumps.json', Path(__file__)]
report = {'status': 'ANALYZED', 'qualification': 'NOT_RUN', 'scope': 'Thirty diagnostic cycles. Allocator sizes are hierarchical and overlapping, not a sum or a direct RSS explanation. Dump tracing itself may change memory. No forced GC or performance-baseline replacement.', 'samples': samples, 'comparisons': comparisons, 'hashes': {str(p): hashlib.sha256(p.read_bytes()).hexdigest() for p in inputs}}
(root/'native-memory-analysis.json').write_text(json.dumps(report, indent=2), encoding='utf-8')
print(json.dumps({'path':str(root/'native-memory-analysis.json'),'processes':[{'pid':r['pid'],'type':r['type'],'rssDeltaMiB':r['rssDeltaMiB'],'topGrowth':[{k:v for k,v in a.items() if k in ['name','sizeDeltaBytes']} for a in r['largestSizeGrowth'][:6]]} for r in comparisons]}))
