"""Metadata-driven terminal heap graph inventory; never an RSS qualification."""
from array import array
from collections import Counter, deque
import hashlib
import json
import re
from pathlib import Path
import sys
import tempfile


def read(p):
    return json.loads(Path(p).read_text(encoding='utf8'))


def sha(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


base = Path('artifacts/engine-functional/r16-retained-owners-analysis')
base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
stages = []
inputs = [Path(__file__)]
counts_by_stage = []
parents = []
for expected, gate_path in zip([3, 6], map(Path, sys.argv[1:3]), strict=True):
    gate = read(gate_path)
    assert gate['cases'][0]['status'] == 'PASS' and not gate['changedInputs'] and not gate['skips']
    for p, h in (gate['hashes'] | gate['artifactHashes']).items():
        assert sha(p) == h, p
    inputs.append(gate_path)
    root = Path(gate['cases'][0]['details']['receipt']).parent
    receipt = read(root / 'workbench-result.json')
    cycles = read(root / 'cycles.json')
    assert receipt['status'] == 'PASS' and receipt['cycles'] == len(cycles) == expected
    assert not receipt['errors']
    identity = (cycles[0]['afterCloseTree']['rootPid'], cycles[0]['afterCloseTree']['rootBirth'])
    parents.append(identity)
    for index, c in enumerate(cycles):
        assert c['cycle'] == index and c['completedFrames'] == len(c['frames']) == 120
        assert len({f['captureSha256'] for f in c['frames']}) == 120
        assert c['lastTick'] - c['firstTick'] == c['committedTicks'] >= 120
        assert c['audioReady']['liveCursors'] == 32
        assert c['audioClosed']['starts'] == c['audioClosed']['stops'] == 32 * (index + 1)
        assert c['audioClosed']['contexts'] == [] and c['audioClosed']['liveCursors'] == 0
        assert (c['afterCloseTree']['rootPid'], c['afterCloseTree']['rootBirth']) == identity
        assert not [p for p in c['afterCloseTree']['processes'] if p['name'] in ['game-runtime.exe', 'ui-runtime-v2.exe', 'studio-host-clock.exe']]
    warm = cycles[0]['afterCloseTree']['rssBytes']
    growth = [(c['afterCloseTree']['rssBytes'] - warm) / 1048576 for c in cycles]
    budget_pass = all(v <= 32 for v in growth) and all(c['closeMs'] <= 2000 for c in cycles)
    assert gate['cases'][1]['status'] == ('PASS' if budget_pass else 'FAIL')
    snapshot_path = root / 'closed-renderer.heapsnapshot'
    observed = read(root / 'heap-snapshot.json')
    assert not observed['overflow'] and snapshot_path.stat().st_size == observed['snapshotBytes']
    assert sha(snapshot_path) == observed['sha256']
    heap = read(snapshot_path)
    meta = heap['snapshot']['meta']
    nf = {name: i for i, name in enumerate(meta['node_fields'])}
    ef = {name: i for i, name in enumerate(meta['edge_fields'])}
    ns, es = len(nf), len(ef)
    nodes, edges, strings = heap['nodes'], heap['edges'], heap['strings']
    nt, et = meta['node_types'][nf['type']], meta['edge_types'][ef['type']]
    count = heap['snapshot']['node_count']
    assert len(nodes) == count * ns and len(edges) == heap['snapshot']['edge_count'] * es
    starts = array('Q', [0])
    totals, sizes, detached = Counter(), Counter(), Counter()
    candidates = []
    for index in range(count):
        offset = index * ns
        kind = nt[nodes[offset + nf['type']]]
        name = strings[nodes[offset + nf['name']]]
        # Context scope IDs and diagnostic root paths are snapshot-local,
        # not comparable constructor identities across these independent parents.
        group_name = re.sub(r' / scope @\d+', ' / scope @<snapshot-local>', name)
        group_name = group_name.replace(str(root).replace('\\', '/'), '<diagnostic-root>')
        if kind in ['string', 'concatenated string', 'sliced string', 'number', 'bigint']:
            group_name = '(' + kind + ' values grouped)'
        key = (kind, group_name)
        totals[key] += 1
        sizes[key] += nodes[offset + nf['self_size']]
        starts.append(starts[-1] + nodes[offset + nf['edge_count']] * es)
        if 'detachedness' in nf:
            detached[nodes[offset + nf['detachedness']]] += 1
        if kind in ['object', 'native'] and name in ['AudioContext', 'OfflineAudioContext', 'AudioBuffer', 'AudioBufferSourceNode', 'HTMLCanvasElement', 'CanvasRenderingContext2D', 'OffscreenCanvas', 'ImageBitmap', 'FontFace']:
            candidates.append(index)
    assert starts[-1] == len(edges)
    previous = array('i', [-1]) * count
    via = array('q', [-1]) * count
    queue = deque([0])
    previous[0] = 0
    while queue:
        current = queue.popleft()
        for offset in range(starts[current], starts[current + 1], es):
            edge_type = et[edges[offset + ef['type']]]
            target_offset = edges[offset + ef['to_node']]
            assert target_offset % ns == 0 and 0 <= target_offset < len(nodes)
            target = target_offset // ns
            if edge_type == 'weak' or previous[target] != -1:
                continue
            previous[target], via[target] = current, offset
            queue.append(target)

    def node_info(index):
        offset = index * ns
        return {'nodeIndex': index, 'id': nodes[offset + nf['id']], 'type': nt[nodes[offset + nf['type']]],
                'name': strings[nodes[offset + nf['name']]], 'selfBytes': nodes[offset + nf['self_size']]}

    def edge_info(offset):
        kind = et[edges[offset + ef['type']]]
        name = edges[offset + ef['name_or_index']]
        return {'edgeIndex': offset // es, 'type': kind, 'name': name if kind in ['element', 'hidden'] else strings[name]}

    paths = []
    for index in candidates:
        path, current = [], index
        while current and previous[current] != -1:
            path.append({'node': node_info(current), 'incoming': edge_info(via[current])})
            current = previous[current]
        outgoing = []
        for offset in range(starts[index], starts[index + 1], es):
            outgoing.append({**edge_info(offset), 'target': node_info(edges[offset + ef['to_node']] // ns)})
        paths.append({'candidate': node_info(index), 'strongPathAvailable': previous[index] != -1,
                      'pathFromSyntheticRoot': list(reversed(path)), 'outgoing': outgoing})
    inventory = [{'type': k[0], 'name': k[1], 'count': n, 'selfBytes': sizes[k]} for k, n in totals.items()]
    inventory.sort(key=lambda row: -row['selfBytes'])
    inventory_path, paths_path = out / f'cycles-{expected}-inventory.json', out / f'cycles-{expected}-paths.json'
    inventory_path.write_text(json.dumps(inventory, indent=2), encoding='utf8')
    paths_path.write_text(json.dumps(paths, indent=2), encoding='utf8')
    inputs.extend([inventory_path, paths_path])
    counts_by_stage.append((totals, sizes))
    stages.append({'cycles': expected, 'raw': str(root), 'parent': identity, 'snapshotBytes': observed['snapshotBytes'],
                   'nodes': count, 'edges': heap['snapshot']['edge_count'], 'selfBytes': sum(sizes.values()),
                   'detachednessRawCounts': dict(detached), 'withoutStrongRootPath': previous.count(-1),
                   'growthMiBBeforeSnapshot': growth, 'originalGateStatus': gate['status'],
                   'heapBeforeSnapshot': observed['beforeSnapshotHeap'], 'heapAfterSnapshot': observed['afterSnapshotHeap'],
                   'selectedNativeCounts': {name: totals[('native', name)] for name in ['AudioContext', 'OfflineAudioContext', 'AudioBuffer', 'AudioBufferSourceNode', 'FontFace', 'CanvasRenderingContext2D', 'ImageBitmap']}})
assert parents[0] != parents[1]
first_counts, first_sizes = counts_by_stage[0]
last_counts, last_sizes = counts_by_stage[1]
changes = [{'type': k[0], 'name': k[1], 'countDelta': last_counts[k] - first_counts[k],
            'selfBytesDelta': last_sizes[k] - first_sizes[k]} for k in first_counts.keys() | last_counts.keys()]
changes.sort(key=lambda row: -row['selfBytesDelta'])
delta_path = out / 'class-deltas.json'
delta_path.write_text(json.dumps(changes, indent=2), encoding='utf8')
inputs.append(delta_path)
report = {'identity': 'r16-retained-owners-analysis/1', 'status': 'PASS', 'qualification': 'NOT_RUN',
          'cases': [
              {'id': 'source-artifact-snapshot-hashes-and-original-pre-snapshot-budget-verdicts', 'status': 'PASS'},
              {'id': 'distinct-parents-complete-three-six-cycle-workloads-and-native-retirement', 'status': 'PASS'},
              {'id': 'metadata-strides-and-strong-edge-paths-with-weak-edges-excluded', 'status': 'PASS'},
          ], 'stages': stages,
          'limits': 'Snapshot-local scope IDs normalized and string values grouped for independent-parent class deltas; original node names/IDs remain in paths. Terminal snapshots perform GC. Class aggregates and shortest strong paths are not dominator retained sizes; prototype/internal-cache JS objects are not live native AudioContexts. Different parents have unrelated IDs and allocation histories. Missing native snapshot nodes do not prove GPU/driver memory release. Short diagnostics and audit PASS never qualify30x3RSS or wholeR16.',
          'hashes': {str(p): sha(p) for p in inputs}}
(out / 'result.json').write_text(json.dumps(report, indent=2), encoding='utf8')
print(json.dumps({'path': str(out / 'result.json'), 'status': report['status'], 'stages': stages,
                  'largestShallowDeltas': [{**v, 'name': v['name'][:150]} for v in changes[:12]]}))
