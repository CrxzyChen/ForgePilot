"""Audit terminal snapshots; compare shallow inventories, never infer RSS acceptance."""
from array import array
from collections import Counter, deque
import hashlib
import json
from pathlib import Path
import re
import sys

gates = [Path(p).resolve() for p in sys.argv[1:]]
assert len(gates) == 2, 'Pass completed3 and30cycle gate receipts'
bindings = {}


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def read(path):
    path = Path(path)
    bindings[str(path)] = sha(path)
    return json.loads(path.read_text(encoding='utf8'))


roots, parents, observations = [], [], []
for gate_path, expected in zip(gates, [3, 30]):
    gate = read(gate_path)
    assert gate['status'] == 'PASS' and gate['changedInputs'] == []
    for path, digest in {**gate['hashes'], **gate['artifactHashes']}.items():
        assert sha(path) == digest, path
        bindings[path] = digest
    root = Path(gate['cases'][0]['details']['output'])
    roots.append(root)
    specialization = read(root / 'specialization.json')
    original = Path(specialization['original']).read_text(encoding='utf8')
    candidate = Path(specialization['candidate']).read_text(encoding='utf8')
    for edit in reversed(specialization['edits']):
        assert candidate.count(edit['after']) == 1
        candidate = candidate.replace(edit['after'], edit['before'])
    assert candidate == original
    rows = read(root / 'cycles.json')
    assert len(rows) == expected
    parent = read(root / 'parent-identity.json')
    parents.append(parent)
    for i, row in enumerate(rows):
        assert row['cycle'] == i and row['parent'] == parent
        assert row['completedFrames'] == len(row['frames']) == 120
        assert len({f['captureSha256'] for f in row['frames']}) == 120
        assert row['committedTicks'] >= 120
        assert row['audioClosed']['starts'] == row['audioClosed']['stops'] == (i + 1) * 32
        assert row['audioReady']['resourceRequests'] == (i + 1) * 4
        assert row['audioReady']['wavHashes'] == (i + 1) * 8
        assert row['audioReady']['decodes'] == 4
        assert not row['audioClosed']['contexts']
        before = {(p['pid'], p['birthFileTime100ns']) for p in row['beforeCloseTree']['processes'] if p['name'].lower() in ['game-runtime.exe', 'ui-runtime-v2.exe']}
        after = {(p['pid'], p['birthFileTime100ns']) for p in row['afterCloseTree']['processes']}
        assert before and before.isdisjoint(after)
    observations.append({'cycles': expected, 'parent': parent, 'before': read(root / 'before-terminal-snapshots.json'), 'after': read(root / 'after-terminal-snapshots.json')})
assert parents[0] != parents[1]
out = roots[-1] / 'analysis'
out.mkdir(exist_ok=True)


class Heap:
    def __init__(self, root, host):
        meta = read(root / f'terminal-{host}-snapshot.json')
        path = root / f'terminal-{host}.heapsnapshot'
        assert path.stat().st_size == meta['bytes'] and sha(path) == meta['sha256']
        self.data = read(path)
        schema = self.data['snapshot']['meta']
        self.nf = {n: i for i, n in enumerate(schema['node_fields'])}
        self.ef = {n: i for i, n in enumerate(schema['edge_fields'])}
        self.ns, self.es = len(self.nf), len(self.ef)
        self.nt = schema['node_types'][self.nf['type']]
        self.et = schema['edge_types'][self.ef['type']]
        self.nodes, self.edges, self.strings = (self.data[k] for k in ['nodes', 'edges', 'strings'])
        self.count = self.data['snapshot']['node_count']
        assert len(self.nodes) == self.count * self.ns
        self.starts = array('Q', [0])
        self.counts, self.sizes = Counter(), Counter()
        self.keys = []
        self.root = root
        for i in range(self.count):
            node = self.node(i)
            kind, name = node['type'], node['name']
            name = re.sub(r' / scope @\d+', ' / scope @<local>', name)
            name = name.replace(str(root).replace('\\', '/'), '<diagnostic-root>').replace(str(root), '<diagnostic-root>')
            if kind in ['string', 'concatenated string', 'sliced string', 'number', 'bigint']:
                name = f'<{kind} values>'
            key = (kind, name)
            self.keys.append(key)
            self.counts[key] += 1
            self.sizes[key] += node['selfBytes']
            self.starts.append(self.starts[-1] + self.nodes[i * self.ns + self.nf['edge_count']] * self.es)
        assert self.starts[-1] == len(self.edges) == self.data['snapshot']['edge_count'] * self.es

    def node(self, i):
        base = i * self.ns
        return {'index': i, 'type': self.nt[self.nodes[base + self.nf['type']]], 'name': self.strings[self.nodes[base + self.nf['name']]], 'selfBytes': self.nodes[base + self.nf['self_size']]}

    def safe_node(self, i):
        node = self.node(i)
        if node['type'] in ['string', 'concatenated string', 'sliced string']:
            node['name'] = '<string value omitted>'
        elif len(node['name']) > 200:
            node['name'] = node['name'][:200] + '<truncated>'
        return node

    def edge(self, offset):
        kind = self.et[self.edges[offset + self.ef['type']]]
        name = self.edges[offset + self.ef['name_or_index']]
        return {'type': kind, 'name': name if kind in ['element', 'hidden'] else self.strings[name]}

    def paths(self, targets):
        previous, via = array('i', [-1]) * self.count, array('q', [-1]) * self.count
        queue = deque([0])
        previous[0] = 0
        while queue:
            current = queue.popleft()
            for offset in range(self.starts[current], self.starts[current + 1], self.es):
                target = self.edges[offset + self.ef['to_node']]
                assert target % self.ns == 0 and 0 <= target < len(self.nodes)
                target //= self.ns
                kind = self.et[self.edges[offset + self.ef['type']]]
                # V8 also emits explanatory internal ephemeron edges. A value
                # depends on its live key; this is not an unconditional root path.
                conditional = kind == 'internal' and ' / part of key (' in self.strings[self.edges[offset + self.ef['name_or_index']]]
                if kind == 'weak' or conditional or previous[target] != -1:
                    continue
                previous[target], via[target] = current, offset
                queue.append(target)
        result = []
        for target in targets:
            path, current = [], target
            while current and previous[current] != -1:
                path.append({'node': self.safe_node(current), 'incoming': self.edge(via[current])})
                current = previous[current]
            result.append({'target': self.safe_node(target), 'strongPathAvailable': previous[target] != -1, 'path': list(reversed(path))})
        return result

    def observer_records(self):
        """Reachable plain data only, not dominator/exclusive retained size."""
        records = []
        for source in range(self.count):
            for offset in range(self.starts[source], self.starts[source + 1], self.es):
                edge = self.edge(offset)
                if edge['type'] != 'context' or edge['name'] not in ['cycles', 'processObservations']:
                    continue
                target = self.edges[offset + self.ef['to_node']] // self.ns
                seen, pending = set(), [target]
                while pending:
                    current = pending.pop()
                    if current in seen:
                        continue
                    node = self.node(current)
                    if not (node['type'] in ['string', 'concatenated string', 'sliced string', 'number'] or node['type'] == 'object' and node['name'] in ['Object', 'Array'] or node['type'] == 'array' and node['name'] in ['(object elements)', '(object properties)']):
                        continue
                    seen.add(current)
                    for child_offset in range(self.starts[current], self.starts[current + 1], self.es):
                        child_edge = self.edge(child_offset)
                        if child_edge['type'] in ['property', 'element'] and child_edge['name'] != '__proto__' or child_edge['type'] == 'internal' and child_edge['name'] in ['elements', 'properties', 'first', 'second', 'parent']:
                            pending.append(self.edges[child_offset + self.ef['to_node']] // self.ns)
                records.append({'variable': edge['name'], 'source': self.safe_node(source), 'target': self.safe_node(target), 'reachableDataNodes': len(seen), 'reachableDataSelfBytes': sum(self.node(i)['selfBytes'] for i in seen), 'path': self.paths([target])[0]})
        return records


hosts = {}
for host in ['main', 'renderer']:
    short = Heap(roots[0], host)
    long = Heap(roots[1], host)
    deltas = []
    for key in short.counts.keys() | long.counts.keys():
        deltas.append({'type': key[0], 'name': key[1], 'shortCount': short.counts[key], 'longCount': long.counts[key], 'countDelta': long.counts[key] - short.counts[key], 'shortSelfBytes': short.sizes[key], 'longSelfBytes': long.sizes[key], 'selfBytesDelta': long.sizes[key] - short.sizes[key]})
    deltas.sort(key=lambda r: -r['selfBytesDelta'])
    selected = {(r['type'], r['name']) for r in deltas[:12] if r['selfBytesDelta'] > 0}
    targets = []
    for key in selected:
        candidates = [i for i, k in enumerate(long.keys) if k == key]
        candidates.sort(key=lambda i: -long.node(i)['selfBytes'])
        targets.extend(candidates[:8])
    native_names = ['AudioContext', 'OfflineAudioContext', 'AudioBuffer', 'AudioBufferSourceNode', 'GainNode', 'FontFace', 'CanvasRenderingContext2D', 'ImageBitmap']
    targets.extend(i for i in range(long.count) if long.keys[i][0] == 'native' and long.keys[i][1] in native_names)
    targets = sorted(set(targets))
    paths = long.paths(targets)
    (out / f'{host}-deltas.json').write_text(json.dumps(deltas, indent=2), encoding='utf8')
    (out / f'{host}-paths.json').write_text(json.dumps(paths, indent=2), encoding='utf8')
    hosts[host] = {'shortNodes': short.count, 'longNodes': long.count, 'shortSelfBytes': sum(short.sizes.values()), 'longSelfBytes': sum(long.sizes.values()), 'selfBytesDelta': sum(long.sizes.values()) - sum(short.sizes.values()), 'largestGrowth': [{**r, 'name': r['name'][:200]} for r in deltas[:20]], 'paths': str(out / f'{host}-paths.json')}
    hosts[host]['selectedNativeCounts'] = {name: {'short': short.counts[('native', name)], 'long': long.counts[('native', name)]} for name in native_names}
    if host == 'main':
        observer = {'short': short.observer_records(), 'long': long.observer_records(), 'scope': 'Nonexclusive reachable plain-data shallow bytes; shared strings may overlap. No product or acceptance subtraction.'}
        (out / 'observer-records.json').write_text(json.dumps(observer, indent=2), encoding='utf8')
    del short, long
for file in out.glob('*.json'):
    if file.name != 'result.json':
        bindings[str(file)] = sha(file)
bindings[str(Path(__file__).resolve())] = sha(__file__)
result = {'identity': 'r16-current-terminal-heaps-analysis/1', 'status': 'PASS', 'qualification': 'NOT_RUN', 'observations': observations, 'hosts': hosts, 'bindingsVerified': len(bindings), 'hashes': bindings, 'limits': 'Terminal snapshot GC, independent parent IDs, shallow class inventories and shortest paths excluding weak and explanatory conditional ephemeron edges; not dominator retention or native/GPU RSS coverage. Diagnostic PASS validates evidence, not memory budget.'}
(out / 'result.json').write_text(json.dumps(result, indent=2), encoding='utf8')
print(json.dumps({'result': str(out / 'result.json'), 'bindingsVerified': len(bindings), 'hosts': hosts}))
