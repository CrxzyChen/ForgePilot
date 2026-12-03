"""Attribute long-run allocation growth without treating traced RSS as acceptance."""
import hashlib
import json
from pathlib import Path
import sys
from PIL import Image

def read(p): return json.loads(Path(p).read_text(encoding='utf8'))
def sha(p): return hashlib.sha256(Path(p).read_bytes()).hexdigest()

gate_path = Path(sys.argv[1]); gate = read(gate_path)
assert gate['status'] == 'PASS' and not gate['changedInputs'] and not gate['skips']
inputs = {str(gate_path): sha(gate_path), __file__: sha(__file__)}
for p, h in (gate['hashes'] | gate['artifactHashes']).items():
    assert sha(p) == h, p
    inputs[p] = h
root = Path(gate['cases'][0]['details']['output'])
cycles = read(root/'cycles.json'); precise = read(root/'precise-closed.json')
dumps = read(root/'memory-dumps.json'); trace = read(root/'native-memory-trace.json')
assert len(cycles) == len(precise) == 30
assert [d['label'] for d in dumps] == ['closed-0', 'closed-6', 'closed-17', 'closed-25', 'closed-29']
observations = read(root/'process-observations.json')
assert len(observations) == 66
by_label = {}
identity = None
for observation in observations:
    attempts = observation['attempts']
    assert 1 <= len(attempts) <= 3 and not attempts[-1]['error']
    assert all(a['error'] for a in attempts[:-1])
    tree = json.loads(attempts[-1]['stdout'])
    assert tree['status'] == 'MEASURED' and tree['version'] == 'owned-process-tree/2'
    current = (tree['rootPid'], tree['rootBirth']); identity = identity or current
    assert current == identity
    nodes = {n['pid']: n for n in tree['processes']}
    for field in ['rssBytes', 'privateBytes']:
        assert tree[field] == sum(n[field] for n in nodes.values())
    for n in nodes.values():
        assert n['snapshotBirth'] == n['birthFileTime100ns']
        if n['pid'] != tree['rootPid']:
            assert int(n['birthFileTime100ns']) >= int(nodes[n['parent']]['birthFileTime100ns'])
    assert observation['label'] not in by_label
    by_label[observation['label']] = tree
tokens = set()
for i, (c, p) in enumerate(zip(cycles, precise)):
    assert c['cycle'] == p['cycle'] == i
    assert c['beforeCloseTree'] == by_label['before-close-'+str(i)]
    assert c['afterCloseTree'] == by_label['after-close-'+str(i)]
    assert c['token'] not in tokens; tokens.add(c['token'])
    assert len(c['frames']) == c['completedFrames'] == 120
    assert len({f['captureSha256'] for f in c['frames']}) == 120
    assert c['committedTicks'] == c['lastTick']-c['firstTick'] >= 120
    for n, f in enumerate(c['frames']):
        dpi = [1, 1.5, 2][(i+(n >= 60)) % 3]
        assert f['frame'] == n and f['dpi'] == dpi and f['physical'] == [200*dpi, 24*dpi]
        assert f['captures'][-1]['sha256'] == f['captureSha256']
    assert c['audioReady']['starts'] == (i+1)*32 and c['audioReady']['liveCursors'] == 32
    assert c['audioClosed']['starts'] == c['audioClosed']['stops'] == (i+1)*32
    assert c['audioClosed']['liveCursors'] == 0 and c['audioClosed']['contexts'] == []
    assert c['retiredObserver'] == {'width': 0, 'height': 0}
    assert not [f for f in c['closedFonts'] if f['family'].startswith('NativeUiPinned')]
    assert not [n for n in c['afterCloseTree']['processes'] if n['name'] in ['game-runtime.exe', 'ui-runtime-v2.exe']]
for dpi in [1, 1.5, 2]:
    with Image.open(root/f'capture-pair-{dpi}-cdp.png') as a, Image.open(root/f'capture-pair-{dpi}-electron.png') as b:
        assert a.size == b.size == (200*dpi, 24*dpi)
        assert a.convert('RGBA').tobytes() == b.convert('RGBA').tobytes()

events = [e for e in trace['traceEvents'] if 'allocators' in e.get('args', {}).get('dumps', {})]
groups = sorted({(e['ts'], e['id']) for e in events}); assert len(groups) == 5
offsets = [int(d['tree']['beforeUnixNs'])/1000 - g[0] for d, g in zip(dumps, groups)]
assert max(offsets)-min(offsets) < 100000, 'Ambiguous ordered dump association'
stages = []
for d, (timestamp, exported_id) in zip(dumps, groups):
    assert d['result']['success']
    assert d['tree'] == by_label['memory-dump-'+d['label']]
    pids = {m['type']: m['pid'] for m in d['metrics'] if m['type'] in ['Tab', 'GPU', 'Browser']}
    assert len(pids) == 3
    allocations = {kind: {} for kind in pids}
    for e in events:
        if e['id'] != exported_id: continue
        for kind, pid in pids.items():
            if e['pid'] != pid: continue
            for name, node in e['args']['dumps']['allocators'].items():
                assert name not in allocations[kind]
                allocations[kind][name] = {k: int(v['value'], 16) for k, v in node.get('attrs', {}).items()
                                          if v.get('type') == 'scalar' and v.get('units') == 'bytes'}
    renderer = allocations['Tab']
    assert renderer['v8/main/heap']['size'] > 0
    transfer = {n: v for n, v in renderer.items() if n.startswith('gpu/transfer_buffer_memory/buffer_')}
    assert transfer and sum(v['size'] for v in transfer.values()) == renderer['gpu/transfer_buffer_memory']['size']
    assert all(0 <= v['free_size'] <= v['size'] for v in transfer.values())
    stages.append({'label': d['label'], 'requestedGuid': d['result']['dumpGuid'], 'exportedId': exported_id,
                   'timestamp': timestamp, 'pids': pids, 'heap': d['stageHeap'], 'dom': d['stageDom'],
                   'rendererTransferCapacityBytes': sum(v['size'] for v in transfer.values()),
                   'rendererTransferFreeBytes': sum(v['free_size'] for v in transfer.values()), 'allocations': allocations})

rows = []
warm = cycles[0]['afterCloseTree']
warm_nodes = {(n['pid'], n['birthFileTime100ns']): n for n in warm['processes']}
for c, p in zip(cycles, precise):
    nodes = {(n['pid'], n['birthFileTime100ns']): n for n in c['afterCloseTree']['processes']}
    changes = []
    for key in sorted(warm_nodes.keys() | nodes.keys()):
        before = warm_nodes.get(key); after = nodes.get(key); n = after or before
        changes.append({'pid': key[0], 'name': n['name'], 'presence': 'surviving' if before and after else 'new' if after else 'retired',
                        'rssChangeBytes': (after['rssBytes'] if after else 0)-(before['rssBytes'] if before else 0)})
    growth = c['afterCloseTree']['rssBytes']-warm['rssBytes']
    assert sum(n['rssChangeBytes'] for n in changes) == growth
    rows.append({'cycle': c['cycle'], 'diagnosticRssGrowthBytes': growth, 'heap': p['heap'], 'dom': p['dom'], 'mainSpaces': p['mainSpaces'], 'mainHeap': p['mainHeap'], 'processChanges': changes})

delta = {}
for kind in ['Tab', 'GPU', 'Browser']:
    first = stages[0]['allocations'][kind]; last = stages[-1]['allocations'][kind]
    names = first.keys() | last.keys()
    delta[kind] = {n: {k: last.get(n, {}).get(k, 0)-first.get(n, {}).get(k, 0)
                      for k in first.get(n, {}).keys() | last.get(n, {}).keys()}
                   for n in names if first.get(n) != last.get(n)}
stage_deltas = []
for s in stages[1:]:
    changes = {}
    for kind in ['Tab', 'GPU', 'Browser']:
        before = stages[0]['allocations'][kind]; after = s['allocations'][kind]
        changes[kind] = {n: {k: after.get(n, {}).get(k, 0)-before.get(n, {}).get(k, 0)
                             for k in before.get(n, {}).keys() | after.get(n, {}).keys()}
                         for n in before.keys() | after.keys() if before.get(n) != after.get(n)}
    stage_deltas.append({'label': s['label'], 'allocations': changes})
selected = ['v8/main/heap', 'v8/main/heap/new_space', 'v8/main/heap/old_space', 'malloc', 'malloc/allocated_objects',
            'partition_alloc', 'partition_alloc/partitions/buffer', 'gpu/transfer_buffer_memory', 'skia']
summary = [{'label': s['label'], 'heap': s['heap'], 'dom': s['dom'], 'selectedRendererAllocations':
            {n: s['allocations']['Tab'][n] for n in selected if n in s['allocations']['Tab']},
            'rendererTransferFreeBytes': s['rendererTransferFreeBytes']} for s in stages]
result = {'identity': 'r16-current-long-memory-attribution-analysis/1', 'status': 'ANALYZED', 'qualification': 'NOT_RUN',
          'workload': {'cycles': 30, 'distinctCaptures': 3600, 'committedTicks': sum(c['committedTicks'] for c in cycles), 'pairedAudioSources': 960},
          'rows': rows, 'stages': stages, 'allocatorDeltas': delta, 'stageAllocatorDeltas': stage_deltas, 'summary': summary,
          'limits': 'Tracing and precise observations perturb execution. Used heap includes not-yet-collected garbage; no reachability claim. Allocator trees and GPU shared aliases overlap; do not add their buckets or equate sizes to RSS. No leak attribution, product policy adoption, original budget acceptance or formal progress is inferred.',
          'hashes': inputs}
path = root/'current-long-memory-attribution-analysis.json'; path.write_text(json.dumps(result, indent=2), encoding='utf8')
print(json.dumps({'path': str(path), 'status': result['status'], 'workload': result['workload'], 'summary': summary}))
