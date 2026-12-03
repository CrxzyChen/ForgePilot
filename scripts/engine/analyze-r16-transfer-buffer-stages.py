"""Verify stage ownership without adding shared allocator buckets or qualifying RSS."""
import hashlib
import json
from pathlib import Path
import sys
from PIL import Image

gate_path = Path(sys.argv[1]); gate = json.loads(gate_path.read_text())
assert gate['status'] == 'PASS' and not gate['changedInputs'] and not gate['skips']
root = Path(gate['cases'][0]['details']['output'])
inputs = {str(gate_path): hashlib.sha256(gate_path.read_bytes()).hexdigest()}
for path, expected in (gate['hashes'] | gate['artifactHashes']).items():
    actual = hashlib.sha256(Path(path).read_bytes()).hexdigest()
    assert actual == expected, path
    inputs[path] = actual
def read(name): return json.loads((root / name).read_text())
trace = read('native-memory-trace.json'); dumps = read('memory-dumps.json')
labels = ['closed-0', 'cycle1-before-open-after-scale', 'cycle1-ready', 'cycle1-first-captured-frame', 'cycle1-after-DPR-transition-before-capture', 'closed-1']
assert [d['label'] for d in dumps] == labels
events = [e for e in trace['traceEvents'] if 'allocators' in e.get('args', {}).get('dumps', {})]
groups = sorted({(e['ts'], e['id']) for e in events})
assert len(groups) == 6
offsets = [int(d['tree']['beforeUnixNs']) / 1000 - g[0] for d, g in zip(dumps, groups)]
assert max(offsets) - min(offsets) < 100000, 'Ambiguous ordered dump association'
rows = []
for dump, (timestamp, exported_id) in zip(dumps, groups):
    assert all(isinstance(dump['stageHeap'][k], (int, float)) and dump['stageHeap'][k] >= 0 for k in ['usedSize', 'totalSize', 'embedderHeapUsedSize', 'backingStorageSize'])
    assert all(isinstance(dump['stageDom'][k], int) and dump['stageDom'][k] >= 0 for k in ['nodes', 'documents', 'jsEventListeners'])
    es = [e for e in events if e['id'] == exported_id]
    pid = next(m['pid'] for m in dump['metrics'] if m['type'] == 'Tab')
    gpu_pid = next(m['pid'] for m in dump['metrics'] if m['type'] == 'GPU')
    nodes = []; edges = {}
    for e in es:
        data = e['args']['dumps']
        for edge in data.get('allocators_graph', []):
            edges.setdefault(edge['source'], set()).add(edge['target'])
        for name, value in data['allocators'].items():
            attrs = {k: int(v['value'], 16) for k, v in value.get('attrs', {}).items() if v.get('type') == 'scalar' and v.get('units') == 'bytes'}
            nodes.append({'pid': e['pid'], 'name': name, 'guid': value['guid'], 'attrs': attrs})
    globals_ = {n['guid'] for n in nodes if n['name'].startswith('global/')}
    def owners(guid):
        seen = set(); pending = [guid]
        while pending:
            current = pending.pop()
            if current in seen: continue
            seen.add(current); pending.extend(edges.get(current, set()))
        return seen & globals_
    buffers = []
    for n in nodes:
        if n['pid'] != pid or not n['name'].startswith('gpu/transfer_buffer_memory/buffer_'): continue
        targets = owners(n['guid'])
        partners = [g for g in nodes if g['pid'] == gpu_pid and g['name'].startswith('gpu/transfer_memory/client_') and '/buffer_' in g['name'] and owners(g['guid']) & targets]
        assert len(partners) == 1, ('Missing or ambiguous shared ownership', n)
        assert 0 <= n['attrs']['free_size'] <= n['attrs']['size']
        assert partners[0]['attrs']['size'] == n['attrs']['size'] + 64
        buffers.append({'name': n['name'], **n['attrs'], 'sharedGlobalGuids': sorted(targets), 'gpuAlias': partners[0]['name'], 'gpuAliasSize': partners[0]['attrs']['size']})
    assert len(buffers) == 3
    total = next(n['attrs']['size'] for n in nodes if n['pid'] == pid and n['name'] == 'gpu/transfer_buffer_memory')
    assert total == sum(b['size'] for b in buffers)
    geo = dump['geometry']
    assert [geo['width'], geo['height']] == [2000, 1600]
    assert geo['dpi'] == (2 if dump['label'] in labels[-2:] else 1.5)
    assert geo['audio']['liveCursors'] == (0 if dump['label'] in labels[:2] + labels[-1:] else 32)
    rows.append({'label': dump['label'], 'requestedGuid': dump['result']['dumpGuid'], 'exportedId': exported_id, 'traceTimestamp': timestamp, 'DPR': geo['dpi'], 'logicalWindow': [geo['width'], geo['height']], 'rendererTransferBytes': total, 'freeBytes': sum(b['free_size'] for b in buffers), 'buffers': buffers, 'heap': dump['stageHeap'], 'dom': dump['stageDom']})
cases = []
for name, observed, expected in [
    ('unchanged-scale-before-open-growth', rows[1]['rendererTransferBytes'] - rows[0]['rendererTransferBytes'], 0),
    ('first-composed-frame-growth', rows[3]['rendererTransferBytes'] - rows[2]['rendererTransferBytes'], 0),
    ('post-transition-close-growth', rows[5]['rendererTransferBytes'] - rows[4]['rendererTransferBytes'], 0),
]:
    cases.append({'id': name, 'status': 'PASS' if observed == expected else 'FAIL', 'observedBytes': observed, 'expectedBytes': expected})
growth = rows[4]['rendererTransferBytes'] - rows[3]['rendererTransferBytes']
cases.append({'id': 'live-DPR-transition-capacity-increase', 'status': 'PASS' if growth > 0 else 'FAIL', 'observedBytes': growth, 'expected': '>0'})
for r in [rows[0], rows[1], rows[3], rows[5]]:
    occupied = r['rendererTransferBytes'] - r['freeBytes']
    cases.append({'id': r['label'] + '-all-transfer-capacity-free', 'status': 'PASS' if occupied == 0 else 'FAIL', 'observedOccupiedBytes': occupied, 'expectedBytes': 0})
cycles = read('cycles.json'); assert len(cycles) == 2
for c in cycles:
    assert len(c['frames']) == 120 and len({f['captureSha256'] for f in c['frames']}) == 120
    assert c['committedTicks'] >= 120 and c['audioClosed']['liveCursors'] == 0 and c['audioClosed']['contexts'] == []
    assert not [p for p in c['afterCloseTree']['processes'] if p['name'] in ['game-runtime.exe', 'ui-runtime-v2.exe']]
for dpi in [1.5, 2]:
    with Image.open(root / f'capture-pair-{dpi}-cdp.png') as a, Image.open(root / f'capture-pair-{dpi}-electron.png') as b:
        assert a.size == b.size == (200*dpi, 24*dpi) and a.convert('RGBA').tobytes() == b.convert('RGBA').tobytes()
inputs[__file__] = hashlib.sha256(Path(__file__).read_bytes()).hexdigest()
result = {'identity': 'r16-transfer-buffer-stage-analysis/1', 'status': 'FAIL' if any(c['status'] == 'FAIL' for c in cases) else 'PASS', 'qualification': 'NOT_RUN', 'cases': cases, 'rows': rows, 'hashes': inputs,
          'observation': f'After first composed capture growth is {cases[1]["observedBytes"]} bytes; after live DPR1.5->2 scaling before its next dynamic capture growth is {growth} bytes. At final close all recorded renderer transfer capacity is free. Each renderer buffer reaches the same shared global owner as exactly one GPU transfer buffer; GPU allocations include a64-byte header. This is shared allocator accounting, not additive RSS or a leak diagnosis. Hypothesis failures remain FAIL; different expansion timing across runs prevents unique trigger attribution.',
          'followUpConstraint': 'Choose the next hypothesis from current product and comparative evidence; a dump alone cannot identify a product allocation site. Preserve failed hypotheses and compare source-bound runs without turning traced RSS into qualification.',
          'limits': 'One diagnostic two-cycle run,240distinct captures,two static DPR pairs. Tracing perturbs allocation/scheduling. No complete three-DPR/full30/three-repeat qualification. The original untraced run-5ENrMq RSS failure remains authoritative.'}
path = root / 'transfer-buffer-stage-analysis.json'; path.write_text(json.dumps(result, indent=2), encoding='utf8')
print(json.dumps({'status': result['status'], 'path': str(path), 'rows': [{k:r[k] for k in ['label','DPR','rendererTransferBytes','freeBytes']} for r in rows]}))
sys.exit(0 if result['status'] == 'PASS' else 1)
