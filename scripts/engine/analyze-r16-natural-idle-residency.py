"""Audit stopped-scene natural idle; allocator categories overlap and are never added."""
import hashlib
import json
from pathlib import Path
import sys

gate_path = Path(sys.argv[1]).resolve()
bindings = {}


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def read(path):
    path = Path(path)
    bindings[str(path)] = sha(path)
    return json.loads(path.read_text(encoding='utf8'))


gate = read(gate_path)
assert gate['status'] == 'PASS' and not gate['changedInputs'] and not gate['skips']
assert len(gate['cases']) == 1 and gate['cases'][0]['status'] == 'PASS'
for path, digest in {**gate['hashes'], **gate['artifactHashes']}.items():
    assert sha(path) == digest, path
    bindings[path] = digest
root = Path(gate['cases'][0]['details']['output'])
specialization = read(root / 'specialization.json')
probe = Path(specialization['candidate']).read_text(encoding='utf8')
for edit in reversed(specialization['edits']):
    assert probe.count(edit['after']) == 1
    probe = probe.replace(edit['after'], edit['before'])
assert probe == Path(specialization['original']).read_text(encoding='utf8')
assert 'HeapProfiler' not in Path(specialization['candidate']).read_text(encoding='utf8')
cycles = read(root / 'cycles.json')
parent = read(root / 'parent-identity.json')
assert len(cycles) == 30
for i, row in enumerate(cycles):
    assert row['cycle'] == i and row['parent'] == parent
    assert row['completedFrames'] == len(row['frames']) == 120
    assert len({f['captureSha256'] for f in row['frames']}) == 120
    assert row['committedTicks'] >= 120
    assert row['audioReady']['resourceRequests'] == (i + 1) * 4
    assert row['audioReady']['wavHashes'] == (i + 1) * 8
    assert row['audioReady']['decodes'] == 4
    assert row['audioClosed']['starts'] == row['audioClosed']['stops'] == (i + 1) * 32
    assert not row['audioClosed']['contexts']
    old = {(p['pid'], p['birthFileTime100ns']) for p in row['beforeCloseTree']['processes'] if p['name'].lower() in ['game-runtime.exe', 'ui-runtime-v2.exe']}
    current = {(p['pid'], p['birthFileTime100ns']) for p in row['afterCloseTree']['processes']}
    assert old and old.isdisjoint(current)
observations = read(root / 'process-observations.json')
assert len(observations) == 65
assert [r['observation'] for r in observations] == list(range(65))
dumps = read(root / 'memory-dumps.json')
assert [d['label'] for d in dumps] == ['closed-2', 'closed-29', 'idle-30', 'idle-120']
assert all(d['result']['success'] and d['geometry']['dpi'] == 1 for d in dumps)
assert dumps[0]['geometry']['width'] == dumps[1]['geometry']['width']
assert dumps[0]['geometry']['height'] == dumps[1]['geometry']['height']
idle = read(root / 'idle-observations.json')
assert [r['seconds'] for r in idle] == [30, 120]
for row in idle:
    assert row['elapsedMs'] >= row['seconds'] * 1000 - 1
    state = row['state']
    assert state['gameUI'] is False and state['dpi'] == 1
    assert state['runtime']['status'] != 'running'
    assert state['audio']['starts'] == state['audio']['stops'] == 960
    assert state['audio']['liveCursors'] == 0 and not state['audio']['contexts']
    assert state['audio']['decodes'] == 4 and state['audio']['wavHashes'] == 240
for dump in dumps[1:]:
    assert not any(p['name'].lower() in ['game-runtime.exe','ui-runtime-v2.exe','studio-host-clock.exe'] for p in dump['tree']['processes'])
assert len({(d['geometry']['width'], d['geometry']['height']) for d in dumps}) == 1
trace = read(root / 'native-memory-trace.json')
events = [e for e in trace['traceEvents'] if 'allocators' in e.get('args', {}).get('dumps', {})]
groups = sorted({(e['ts'], e['id']) for e in events})
assert len(groups) == 4
offsets = [int(d['tree']['beforeUnixNs']) / 1000 - g[0] for d, g in zip(dumps, groups)]
assert max(offsets) - min(offsets) < 100000, 'Dump association ambiguous'
samples = []
for dump, (timestamp, exported_id) in zip(dumps, groups):
    pids = {p['pid']: p for p in dump['tree']['processes']}
    metrics = {p['pid']: p['type'] for p in dump['metrics']}
    rows = {}
    for event in events:
        if (event['ts'], event['id']) != (timestamp, exported_id) or event['pid'] not in pids:
            continue
        pid = event['pid']
        allocators = {}
        for name, value in event['args']['dumps']['allocators'].items():
            attrs = {key: int(v['value'], 16) for key, v in value.get('attrs', {}).items() if v.get('type') == 'scalar' and v.get('units') == 'bytes'}
            if attrs:
                allocators[name] = attrs
        row = rows.setdefault(pid, {'pid': pid, 'birth': pids[pid]['birthFileTime100ns'], 'type': metrics.get(pid, 'unknown'), 'rssBytes': pids[pid]['rssBytes'], 'privateBytes': pids[pid]['privateBytes'], 'allocators': {}})
        assert not set(row['allocators']) & set(allocators)
        row['allocators'].update(allocators)
    assert {'Browser', 'Tab', 'GPU'}.issubset({r['type'] for r in rows.values()})
    samples.append({'label': dump['label'], 'requestedGuid': dump['result']['dumpGuid'], 'exportedId': exported_id, 'timestamp': timestamp, 'rows': list(rows.values()), 'rendererHeap': dump['stageHeap'], 'dom': dump['stageDom']})

selected = {'v8', 'v8/main/heap', 'v8/utility/heap', 'blink_gc/main/heap', 'malloc', 'malloc/allocated_objects', 'malloc/partitions/allocator', 'malloc/partitions/allocator/thread_cache', 'malloc/metadata_fragmentation_caches', 'malloc/win_heap', 'partition_alloc/partitions/array_buffer', 'partition_alloc/partitions/buffer', 'gpu/shared_images', 'cc/tile_memory'}
comparisons = []
for old_index, new_index in [(0, 1), (1, 2), (1, 3)]:
    first = {(r['pid'], r['birth']): r for r in samples[old_index]['rows']}
    for last in samples[new_index]['rows']:
        identity = (last['pid'], last['birth'])
        if identity not in first:
            continue
        old = first[identity]
        rows = []
        for name in sorted(set(old['allocators']) | set(last['allocators'])):
            if name not in selected and not (name.startswith('v8/') and ('/new_space' in name or '/old_space' in name)):
                continue
            before, after = old['allocators'].get(name), last['allocators'].get(name)
            delta = {key: after[key] - before[key] for key in before.keys() & after.keys()} if before is not None and after is not None else None
            rows.append({'allocator': name, 'before': before, 'after': after, 'delta': delta})
        comparisons.append({'from': samples[old_index]['label'], 'to': samples[new_index]['label'], 'pid': last['pid'], 'birth': last['birth'], 'type': last['type'], 'rssDeltaBytes': last['rssBytes'] - old['rssBytes'], 'privateDeltaBytes': last['privateBytes'] - old['privateBytes'], 'allocators': rows})
bindings[str(Path(__file__).resolve())] = sha(__file__)
report = {'identity': 'r16-natural-idle-residency-analysis/1', 'status': 'PASS', 'qualification': 'NOT_RUN', 'cases': [{'id': name, 'status': 'PASS'} for name in ['source-artifact-hashes-and-exact-probe-reversal', 'all-thirty-lifetimes-frames-audio-and-native-retirements', 'four-same-dpi-dumps-matched-to-trace-and-pid-birth', 'stopped-scene-audio-and-native-child-invariants-at-both-idle-boundaries']], 'parent': parent, 'cycles': 30, 'frames': 3600, 'audioPairs': 960, 'ticks': sum(r['committedTicks'] for r in cycles), 'observations': len(observations), 'traceBytes': (root / 'native-memory-trace.json').stat().st_size, 'idleObservations': idle, 'samples': samples, 'comparisons': comparisons, 'hashes': bindings, 'limits': 'Tracing and four dumps still perturb allocation and scheduling. Natural idle may demonstrate delayed retirement; unchanged counters only prove retention within120seconds,not an unbounded leak. Category hierarchies overlap and must not be summed or subtracted from RSS. These are same-process allocator counters, not retaining paths or proof of exclusive causality. Missing native/driver accounting remains unknown. No GC command, acceptance promotion or budget change.'}
destination = root / 'natural-idle-analysis.json'
destination.write_text(json.dumps(report, indent=2)+'\n', encoding='utf8')
print(json.dumps({'result': str(destination), 'bindings': len(bindings), 'comparisons': [{k:v for k,v in row.items() if k!='allocators'} for row in comparisons]}))
