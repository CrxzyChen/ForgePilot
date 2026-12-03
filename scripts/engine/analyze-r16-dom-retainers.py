"""Find strong root paths for added native image nodes in the owned heap pair."""
from collections import deque
import hashlib
import json
from pathlib import Path
import sys

root = Path(sys.argv[1]).resolve()
warm_path = root / 'warm-renderer.heapsnapshot'
last_path = root / 'last-renderer.heapsnapshot'
warm = json.loads(warm_path.read_bytes())
data = json.loads(last_path.read_bytes())


def layout(snapshot):
    fields = snapshot['snapshot']['meta']['node_fields']
    kinds = snapshot['snapshot']['meta']['node_types'][fields.index('type')]
    return len(fields), {name: fields.index(name) for name in fields}, kinds


w_width, w_fields, w_types = layout(warm)
old_ids = {warm['nodes'][i + w_fields['id']] for i in range(0, len(warm['nodes']), w_width) if w_types[warm['nodes'][i + w_fields['type']]] == 'native' and warm['strings'][warm['nodes'][i + w_fields['name']]] == '<img>'}
del warm
width, fields, kinds = layout(data)
nodes, edges, strings = data['nodes'], data['edges'], data['strings']
edge_fields = data['snapshot']['meta']['edge_fields']
edge_width = len(edge_fields)
edge_kinds = data['snapshot']['meta']['edge_types'][edge_fields.index('type')]
count = len(nodes) // width
starts = [0] * count
at = 0
for n in range(count):
    starts[n] = at
    at += nodes[n * width + fields['edge_count']] * edge_width
targets = [n for n in range(count) if kinds[nodes[n * width + fields['type']]] == 'native' and strings[nodes[n * width + fields['name']]] == '<img>' and nodes[n * width + fields['id']] not in old_ids]
parents = [-1] * count
parent_edges = [-1] * count
parents[0] = 0
queue = deque([0])
while queue:
    n = queue.popleft()
    end = starts[n] + nodes[n * width + fields['edge_count']] * edge_width
    for e in range(starts[n], end, edge_width):
        if edge_kinds[edges[e]] == 'weak':
            continue
        target = edges[e + edge_fields.index('to_node')] // width
        if parents[target] != -1:
            continue
        parents[target], parent_edges[target] = n, e
        queue.append(target)


def describe(n):
    i = n * width
    kind = kinds[nodes[i + fields['type']]]
    name = strings[nodes[i + fields['name']]] if kind not in ['string', 'concatenated string', 'sliced string'] else '<string value omitted>'
    return {'id': nodes[i + fields['id']], 'type': kind, 'name': name[:180], 'selfBytes': nodes[i + fields['self_size']]}


paths = []
for target in targets[:12]:
    trail = []
    current = target
    while current > 0 and parents[current] != -1:
        e = parent_edges[current]
        kind = edge_kinds[edges[e]]
        label = str(edges[e + 1]) if kind in ['element', 'hidden'] else strings[edges[e + 1]][:180]
        trail.append({'node': describe(current), 'via': {'type': kind, 'name': label}})
        current = parents[current]
    trail.append({'node': describe(current), 'rootReachable': parents[current] != -1})
    paths.append(list(reversed(trail)))
result = {'qualification': 'NOT_RUN', 'scope': 'Shortest strong heap edge paths, excluding weak edges; no captured string values printed. Diagnostic snapshots may trigger GC.', 'addedImageNodes': len(targets), 'paths': paths, 'hashes': {str(p): hashlib.sha256(p.read_bytes()).hexdigest() for p in [warm_path, last_path]}}
destination = root / 'dom-retainer-paths.json'
destination.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(json.dumps({'result': str(destination), 'addedImageNodes': len(targets), 'firstPaths': paths[:3]}, ensure_ascii=False))
