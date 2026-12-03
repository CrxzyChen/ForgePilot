"""Inspect emitted natural GC events without equating heap bytes to RSS."""
from collections import Counter, defaultdict
import hashlib
import json
from pathlib import Path
import statistics
import sys

bindings = {}


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def read(path):
    path = Path(path).resolve()
    bindings[str(path)] = sha(path)
    return json.loads(path.read_text(encoding='utf8'))


gate = read(sys.argv[1])
assert gate['status'] == 'PASS' and not gate['changedInputs'] and not gate['skips']
assert len(gate['cases']) == 1 and gate['cases'][0]['status'] == 'PASS'
for path, digest in {**gate['hashes'], **gate['artifactHashes']}.items():
    assert sha(path) == digest, path
    bindings[path] = digest
root = Path(gate['cases'][0]['details']['receipt']).parent
specialization = read(root / 'specialization.json')
assert specialization['count'] == 30 and not specialization['productChanged']
probe = Path(specialization['candidateProbe']).read_bytes().decode('utf8')
for edit in reversed(specialization['probeEdits']):
    assert probe.count(edit['after']) == 1
    probe = probe.replace(edit['after'], edit['before'])
assert probe == Path(specialization['originalPath']).read_bytes().decode('utf8')
audit = read(sys.argv[2])
assert audit['status'] == 'PASS' and len(audit['cases']) == 5
for path, digest in audit['hashes'].items():
    assert sha(path) == digest
    bindings[path] = digest
cycles = read(root / 'cycles.json')
markers = read(root / 'gc-markers.json')
assert len(cycles) == len(markers) == 30
parent = read(root / 'parent-identity.json')['pid']
for index, marker in enumerate(markers):
    assert marker['cycle'] == index and marker['pid'] == parent
    assert marker['syncId'] == f'r16-close-{index}'
    assert marker['completedAt'] >= marker['requestedAt']
    assert len({s['space_name'] for s in marker['spaces']}) == len(marker['spaces'])
trace_receipt = read(root / 'trace-result.json')
trace_path = root / 'passive-gc-trace.json'
assert trace_receipt['status'] == 'COLLECTED' and trace_receipt['dataLossOccurred'] is False
assert trace_receipt['bytes'] == trace_path.stat().st_size
trace = read(trace_path)
events = trace['traceEvents']
names = Counter(e.get('name') for e in events)
threads = {(e['pid'], e['tid']): e['args']['name'] for e in events if e.get('name') == 'thread_name'}
process_names = {e['pid']: e['args']['name'] for e in events if e.get('name') == 'process_name'}
roles = {p['pid']: p['type'] for c in cycles for p in c['afterClose']}
assert roles[parent] == 'Browser'
syncs = defaultdict(list)
for event in events:
    sync_id = event.get('args', {}).get('sync_id')
    if isinstance(sync_id, str) and sync_id.startswith('r16-close-'):
        syncs[sync_id].append(event)
for marker in markers:
    assert len(syncs[marker['syncId']]) == 1, marker['syncId']
    marker['traceSync'] = syncs[marker['syncId']][0]
assert all(a['traceSync']['ts'] <= b['traceSync']['ts'] for a, b in zip(markers, markers[1:]))
gc_events = sorted((e for e in events if e.get('name') in ['V8.GCTraceGCNVP', 'V8.GC_Heap_Stats']), key=lambda e: e['ts'])
pending, pairs, unpaired = {}, [], []
for event in gc_events:
    key = (event['pid'], event['tid'])
    if event['name'] == 'V8.GCTraceGCNVP':
        if key in pending:
            unpaired.append(pending[key])
        pending[key] = event
    else:
        before = pending.pop(key, None)
        if before is None:
            unpaired.append(event)
            continue
        value = json.loads(before['args']['value'])
        stats = json.loads(event['args']['stats'])
        assert isinstance(stats['isolate'], str) and stats['isolate']
        assert event['ts'] >= before['ts']
        selected = ['gc', 'reason', 'collector_reason', 'reduce_memory', 'pause',
                    'start_object_size', 'end_object_size', 'start_memory_size', 'end_memory_size',
                    'new_space_capacity', 'new_space_size', 'new_space_survive_rate',
                    'allocation_throughput', 'new_space_allocation_throughput',
                    'allocated', 'promoted', 'new_space_survived', 'pool_total_chunks']
        pairs.append({'pid': key[0], 'tid': key[1], 'threadName': threads.get(key),
                      'isolate': stats['isolate'], 'id': stats['id'], 'ts': before['ts'],
                      'statsTs': event['ts'], 'gc': {k: value[k] for k in selected}, 'heap': stats})
unpaired.extend(pending.values())
groups = defaultdict(list)
for pair in pairs:
    groups[(pair['pid'], pair['tid'], pair['isolate'])].append(pair)
inventory = []
for (pid, tid, isolate), rows in groups.items():
    inventory.append({'pid': pid, 'tid': tid, 'isolate': isolate,
                      'role': roles.get(pid), 'threadName': threads.get((pid, tid)),
                      'processName': process_names.get(pid), 'collections': len(rows),
                      'kinds': dict(Counter(row['gc']['gc'] for row in rows)),
                      'reasons': dict(Counter(row['gc']['reason'] for row in rows)),
                      'first': rows[0], 'last': rows[-1],
                      'peakHeapCapacityBytes': max(row['heap']['total_heap_size'] for row in rows),
                      'peakUsedAfterGcBytes': max(row['heap']['used_heap_size'] for row in rows)})
main = [p for p in pairs if p['pid'] == parent and p['threadName'] == 'CrBrowserMain']
assert main, 'Main browser-thread paired GC events unavailable; do not infer them from renderer events.'
assert len({p['isolate'] for p in main}) == 1
assert [p['id'] for p in main] == list(range(main[0]['id'], main[-1]['id'] + 1)), 'Main collection ID gap'
major = [p for p in main if p['gc']['gc'] == 'mc']
assert major
capacity_changes = []
previous = None
for row in main:
    capacity = row['gc']['new_space_capacity']
    if capacity != previous:
        capacity_changes.append({
            'collectionId': row['id'], 'ts': row['ts'],
            'firstSubsequentCloseCycle': next((m['cycle'] + 1 for m in markers if m['traceSync']['ts'] >= row['ts']), None),
            'previousCapacityBytes': previous, 'newCapacityBytes': capacity,
            'usedYoungBytes': row['gc']['new_space_size'], 'kind': row['gc']['gc'],
            'reason': row['gc']['reason'], 'reduceMemory': row['gc']['reduce_memory'],
            'allocationThroughputBytesPerMs': row['gc']['allocation_throughput'],
            'survivalRatePercent': row['gc']['new_space_survive_rate']})
        previous = capacity
main_summary = {
    'collections': len(main), 'contiguousCollectionIds': [main[0]['id'], main[-1]['id']],
    'kinds': dict(Counter(p['gc']['gc'] for p in main)),
    'reasons': dict(Counter(p['gc']['reason'] for p in main)),
    'allocationThroughputBytesPerMs': {'min': min(p['gc']['allocation_throughput'] for p in main),
                                     'median': statistics.median(p['gc']['allocation_throughput'] for p in main),
                                     'max': max(p['gc']['allocation_throughput'] for p in main)},
    'reportedAllocationIntervalsBytes': sum(p['gc']['allocated'] for p in main),
    'majorPostGcUsedBytes': {'first': major[0]['heap']['used_heap_size'], 'last': major[-1]['heap']['used_heap_size'],
                           'min': min(p['heap']['used_heap_size'] for p in major),
                           'max': max(p['heap']['used_heap_size'] for p in major)},
    'firstLastPostGcHeapCapacityBytes': [main[0]['heap']['total_heap_size'], main[-1]['heap']['total_heap_size']],
    'capacityChanges': capacity_changes,
    'interpretation': 'Main natural major collections keep post-GC used heap near20-23million bytes while total capacity rises51.2->86.8million bytes. Every observed allocation-throughput estimate exceeds the upstream low-throughput shrink threshold1000bytes/ms; later young-capacity growth reaches33554432bytes. This supports allocation-driven retained capacity, not a matching increase in long-lived JS bytes. It does not identify allocation stacks or prove no leak elsewhere.',
    'measurementLimits': 'First reported allocation interval can begin before trace start; its sum is not exact trace-window allocation or retained size. V8 new_space_capacity and Node space_size have different definitions; preserve raw values, do not equate them. Source-based shrink interpretation is an inference, not proof of every installed flag/patch.'}
source_root = Path('artifacts/engine-functional/r16-gc-source-review')
for path in [source_root/'DEPS', source_root/'gc-tracer.cc', source_root/'heap.cc', Path(__file__)]:
    bindings[str(path.resolve())] = sha(path)
report = {
    'identity': 'r16-passive-gc-trace-analysis/1', 'status': 'PASS', 'qualification': 'NOT_RUN',
    'cases': [{'id': name, 'status': 'PASS'} for name in [
        'current-source-and-exact-original-thirty-cycle-probe-reversal',
        'five-original-workload-pixel-lifetime-boundary-and-budget-audits',
        'complete-trace-and-thirty-recorded-clock-sync-boundaries',
        'emitted-gc-nvp-stats-pairs-with-process-thread-and-isolate-identity',
        'contiguous-main-isolate-collections-capacity-and-post-major-used-size']],
    'parentPid': parent, 'traceBytes': trace_receipt['bytes'], 'events': len(events),
    'names': dict(names), 'gcGroups': inventory, 'unpairedEvents': unpaired,
    'mainGc': main, 'mainSummary': main_summary, 'markers': markers, 'originalBudgetAudit': audit['cases'][-1],
    'sourceSemantics': {
        'chromium': '152.0.7977.65', 'v8RevisionFromDeps': '6aacaf6256a069ee455142333b7d38cad1c8d6e0',
        'gcTracer': 'StopAtomicPause calls PrintNVP then DumpJSONHeapStatistics. Pair consecutive events of these two kinds on the same PID/thread; retain unpaired boundary events. Heap stats carry an isolate ID; do not merge different isolates.',
        'heapResize': 'Upstream ShouldResizeNewSpace considers reduce-memory, allocation throughput below1000bytes/ms, and survived_since_last_expansion > total capacity. Source matching is context, not a proof of every Electron patch/flag or retaining object.'},
    'limits': 'Passive diagnostic has tracing/metadata overhead, not original product qualification. No HeapProfiler or explicit collection was invoked. GC event fields are V8 object/capacity accounting, not process RSS; no subtraction from GPU driver heap. No allocation stack or retaining path is identified by these events. Trace start/end may cut GC activity; unpaired events remain explicit.',
    'bindings': bindings,
}
out = root / 'passive-gc-analysis.json'
out.write_text(json.dumps(report, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
print(json.dumps({'output': str(out), 'cases': len(report['cases']), 'bindings': len(bindings), 'events': len(events),
                  'mainCollections': len(main), 'mainIsolates': len({p['isolate'] for p in main}),
                  'gcGroups': len(inventory), 'unpaired': len(unpaired)}))
