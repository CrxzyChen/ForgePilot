"""Summarize owned diagnostic heap files without printing captured string values."""
import collections
import hashlib
import json
from pathlib import Path
import sys

root = Path(sys.argv[1]).resolve()
assert (root / 'last-heap-observation.json').is_file(), 'Wait for completed snapshots'
inputs = {}


def read(name):
    path = root / name
    data = path.read_bytes()
    inputs[str(path)] = hashlib.sha256(data).hexdigest()
    return json.loads(data)


def heap(name):
    data = read(name)
    meta = data['snapshot']['meta']
    fields = meta['node_fields']
    width = len(fields)
    kind_at, name_at, size_at = (fields.index(k) for k in ['type', 'name', 'self_size'])
    kinds = meta['node_types'][kind_at]
    nodes, strings = data['nodes'], data['strings']
    rows = collections.defaultdict(lambda: [0, 0])
    totals = collections.defaultdict(lambda: [0, 0])
    for i in range(0, len(nodes), width):
        kind = kinds[nodes[i + kind_at]]
        size = nodes[i + size_at]
        # Actual string values and closure source are intentionally not emitted.
        name = strings[nodes[i + name_at]] if kind in ['object', 'native', 'array', 'hidden'] else '<' + kind + '>'
        key = kind + ':' + name
        rows[key][0] += 1
        rows[key][1] += size
        totals[kind][0] += 1
        totals[kind][1] += size
    return dict(rows), dict(totals)


def allocations(name):
    profile = read(name)['profile']
    rows = collections.defaultdict(lambda: [0, 0])
    stack = [(profile['head'], [])]
    while stack:
        node, parents = stack.pop()
        frame = node['callFrame']
        label = {'function': frame['functionName'], 'url': frame['url'], 'line': frame['lineNumber'] + 1}
        trail = (parents + [label])[-6:]
        if node['selfSize'] and any('dist/electron/' in f['url'].replace('\\', '/') for f in trail):
            key = json.dumps(trail, ensure_ascii=False)
            rows[key][0] += node['selfSize']
            rows[key][1] += 1
        stack.extend((child, trail) for child in node.get('children', []))
    return [{'estimatedAllocatedBytes': value[0], 'sites': value[1], 'stack': json.loads(key)} for key, value in sorted(rows.items(), key=lambda item: item[1][0], reverse=True)[:30]]


hosts = {}
for host in ['main', 'renderer']:
    warm, warm_totals = heap('warm-' + host + '.heapsnapshot')
    last, last_totals = heap('last-' + host + '.heapsnapshot')
    deltas = []
    for key in warm.keys() | last.keys():
        a, b = warm.get(key, [0, 0]), last.get(key, [0, 0])
        deltas.append({'kindAndName': key, 'warmCount': a[0], 'lastCount': b[0], 'countDelta': b[0] - a[0], 'warmSelfBytes': a[1], 'lastSelfBytes': b[1], 'selfBytesDelta': b[1] - a[1]})
    hosts[host] = {'warmTotals': warm_totals, 'lastTotals': last_totals, 'largestSelfByteGrowth': sorted(deltas, key=lambda row: row['selfBytesDelta'], reverse=True)[:30], 'largestCountGrowth': sorted(deltas, key=lambda row: row['countDelta'], reverse=True)[:30], 'productAllocationSites': allocations(host + '-allocation-profile.json')}

result = {'status': 'ANALYZED', 'qualification': 'NOT_RUN', 'scope': 'Separate eight-cycle GC/heap diagnostic. Self bytes are not retained bytes or process RSS; allocation samples include objects later collected. Positive aggregate deltas are candidates for retaining-path inspection, not proof of a leak.', 'warm': read('warm-heap-observation.json'), 'last': read('last-heap-observation.json'), 'hosts': hosts, 'hashes': inputs}
destination = root / 'retainer-summary.json'
destination.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(json.dumps({'result': str(destination), 'warmDom': result['warm']['dom'], 'lastDom': result['last']['dom'], 'hostSelfByteGrowth': {host: rows['largestSelfByteGrowth'][:8] for host, rows in hosts.items()}}, ensure_ascii=False))
