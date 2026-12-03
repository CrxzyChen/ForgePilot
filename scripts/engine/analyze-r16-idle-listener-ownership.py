"""Audit idle observations and terminal GC separately from RSS qualification."""
from collections import Counter
import hashlib
import json
from pathlib import Path
import sys


bindings = {}


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def read(path):
    path = Path(path).resolve()
    bindings[str(path)] = sha(path)
    return json.loads(path.read_text(encoding='utf8'))


gate_path = Path(sys.argv[1]).resolve()
bindings[str(Path(__file__).resolve())] = sha(__file__)
gate = read(gate_path)
assert gate['status'] == 'PASS' and gate['changedInputs'] == []
assert len(gate['cases']) == 1 and gate['cases'][0]['status'] == 'PASS'
for path, digest in {**gate['hashes'], **gate['artifactHashes']}.items():
    assert sha(path) == digest, path
    bindings[path] = digest
root = Path(gate['cases'][0]['details']['output'])
specialization = read(root / 'specialization.json')
candidate = Path(specialization['candidate']).read_text(encoding='utf8')
for edit in reversed(specialization['edits']):
    assert candidate.count(edit['after']) == 1
    candidate = candidate.replace(edit['after'], edit['before'])
assert candidate == Path(specialization['original']).read_text(encoding='utf8')
rows = read(root / 'cycles.json')
assert len(rows) == 1
row = rows[0]
assert row['completedFrames'] == len(row['frames']) == 120
assert len({frame['captureSha256'] for frame in row['frames']}) == 120
assert row['committedTicks'] >= 120
assert row['audioClosed']['starts'] == row['audioClosed']['stops'] == 32
assert row['audioReady']['resourceRequests'] == 4
assert row['audioReady']['wavHashes'] == 8
assert row['audioReady']['decodes'] == 4
before_children = {(p['pid'], p['birthFileTime100ns']) for p in row['beforeCloseTree']['processes'] if p['name'].lower() in ['game-runtime.exe', 'ui-runtime-v2.exe']}
assert before_children
observed = read(root / 'listener-idle-result.json')
samples = observed['listenerSamples']
assert samples == read(root / 'listener-samples.json')
assert [sample['seconds'] for sample in samples] == [0, 30, 120]
for sample in samples:
    assert sample['elapsedMs'] >= sample['seconds'] * 1000 - 1
    state = sample['state']
    assert state['gameUI'] is False and state['runtime']['status'] != 'running'
    assert state['audio']['starts'] == state['audio']['stops'] == 32
    assert state['audio']['decodes'] == 4
    assert state['audio']['liveCursors'] == 0 and not state['audio']['contexts']
    assert state['listeners']['overflow'] == 0
    assert state['listeners']['calls'] == sum(group['count'] for group in state['listeners']['groups'])
    tree = sample['tree']
    assert tree['status'] == 'MEASURED' and not tree['rejectedAncestry'] and not tree['uncertainAncestry']
    assert before_children.isdisjoint((p['pid'], p['birthFileTime100ns']) for p in tree['processes'])
assert len({(sample['tree']['rootPid'], sample['tree']['rootBirth']) for sample in samples}) == 1
snapshot = observed['snapshot']
assert snapshot['terminalOnly'] is True and snapshot['canForceGc'] is True
assert Path(snapshot['file']).stat().st_size == snapshot['bytes']
assert sha(snapshot['file']) == snapshot['sha256']
heap = read(snapshot['file'])
meta = heap['snapshot']['meta']
nf = {name: index for index, name in enumerate(meta['node_fields'])}
width = len(nf)
assert len(heap['nodes']) == width * heap['snapshot']['node_count']
types = meta['node_types'][nf['type']]
inventory = Counter()
for offset in range(0, len(heap['nodes']), width):
    kind = types[heap['nodes'][offset + nf['type']]]
    name = heap['strings'][heap['nodes'][offset + nf['name']]]
    if kind in ['native', 'object'] and any(part in name for part in ['EventListener', 'AudioContext', 'OfflineAudioContext', 'AudioBuffer', 'GainNode']):
        inventory[(kind, name)] += 1
api_totals = Counter()
for group in samples[-1]['state']['listeners']['groups']:
    api_totals[(group['method'], group['type'], group['target'])] += group['count']
comparisons = []
for sample in samples[1:]:
    first = samples[0]['invocations']
    deltas = {channel: count - first.get(channel, 0) for channel, count in sample['invocations'].items() if count != first.get(channel, 0)}
    assert all(delta >= 0 for delta in deltas.values())
    comparisons.append({'seconds': sample['seconds'], 'invocationDeltas': deltas})
report = {
    'identity': 'r16-idle-listener-ownership-analysis/1',
    'status': 'PASS', 'qualification': 'NOT_RUN',
    'cases': [
        {'id': 'source-and-exact-specialization-bindings', 'status': 'PASS'},
        {'id': 'original-one-cycle-120-distinct-frames-32-paired-voices-and-child-retirement', 'status': 'PASS'},
        {'id': 'stopped-0-30-120-observations-and-bounded-no-overflow-counters', 'status': 'PASS'},
        {'id': 'terminal-snapshot-integrity-and-schema', 'status': 'PASS'},
    ],
    'sourceGate': str(gate_path),
    'domCounters': [{'seconds': sample['seconds'], **sample['dom']} for sample in samples],
    'afterTerminalSnapshot': observed['afterSnapshot'],
    'listenerCountRemovedByTerminalCollection': samples[-1]['dom']['jsEventListeners'] - observed['afterSnapshot']['dom']['jsEventListeners'],
    'apiCallTotals': [{'method': method, 'type': event, 'target': target, 'count': count} for (method, event, target), count in api_totals.items()],
    'callsiteGroups': samples[-1]['state']['listeners']['groups'],
    'backgroundIpc': comparisons,
    'terminalHeapInventory': [{'type': kind, 'name': name, 'count': count} for (kind, name), count in inventory.items()],
    'limits': [
        'One lifecycle plus idle is not the original30cycle memory acceptance. Original107.95703125MiB peak failure and32MiB budget unchanged.',
        'API add/remove calls do not equal live native listeners; only the main renderer world prototype was observed. IDL handlers, isolated worlds and native registrations are not covered.',
        'Terminal heap snapshot can forceGC. Post-snapshot counts cannot qualify RSS, and no subsequent workload was executed.',
        'IPC frequency identifies work, not allocated bytes or retaining owners. Balanced API calls do not prove that every handler identity was removed.',
        'Heap name inventory includes JS prototypes, constructors and internal caches; object-name matches must not be counted as live native audio instances.',
    ],
    'bindings': bindings,
}
out = root / 'listener-ownership-analysis.json'
out.write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps({'output': str(out), 'cases': len(report['cases']), 'bindings': len(bindings), 'dom': report['domCounters'], 'after': observed['afterSnapshot']['dom'], 'apiCalls': report['apiCallTotals'], 'ipc': comparisons}, ensure_ascii=False))
