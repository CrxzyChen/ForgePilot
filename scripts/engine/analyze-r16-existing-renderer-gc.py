"""Reinspect immutable historical GC events; never promote current qualification."""
from collections import Counter
import hashlib
import json
from pathlib import Path
import statistics
import tempfile

ROOT = Path(__file__).resolve().parents[2]
TRACE_ROOT = ROOT / 'artifacts/engine-functional/r16-passive-gc-trace/run-YY1ZhO'
BASE = ROOT / 'artifacts/engine-functional/r16-existing-renderer-gc'
BASE.mkdir(exist_ok=True)
OUT = Path(tempfile.mkdtemp(prefix='review-', dir=BASE))


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def read(path):
    return json.loads(Path(path).read_text(encoding='utf8'))


def write(path, data):
    with Path(path).open('x', encoding='utf8') as stream:
        json.dump(data, stream, ensure_ascii=False, indent=2)
        stream.write('\n')


prior = read(TRACE_ROOT / 'passive-gc-analysis.json')
inputs = [Path(__file__), TRACE_ROOT / 'passive-gc-analysis.json']
inputs += [TRACE_ROOT / name for name in [
    'passive-gc-trace.json', 'trace-result.json', 'cycles.json',
    'gc-markers.json', 'parent-identity.json', 'process-observations.json',
    'specialization.json', 'workbench-result.json']]
inputs += [ROOT / 'artifacts/engine-functional/r16-gc-source-review' / name
           for name in ['DEPS', 'heap.cc', 'gc-tracer.cc']]
hashes = {str(p.resolve()): sha(p) for p in inputs}
for p in inputs[2:]:
    # The old analysis contains mixed absolute/relative keys. Normalize only
    # addressing; matching bytes remain mandatory for each selected old input.
    matches = [h for q, h in prior['bindings'].items()
               if Path(q).resolve() == p.resolve()]
    assert len(matches) == 1 and matches[0] == sha(p), str(p)
contract = dict(identity='r16-existing-renderer-gc-review/1',
    status='FROZEN_BEFORE_OFFLINE_RECOMPUTATION', hashes=hashes,
    sourceEpoch='HISTORICAL_TRACE_NOT_CURRENT_STUDIO',
    purpose='Inspect all natural Renderer GC pairs and capacity changes without new actors.',
    limits=['Last GC before a close marker is not a close-boundary heap sample.',
            'Natural post-GC heap size is not an object retaining path or process RSS.',
            'Heap categories overlap; do not add them or subtract them from RSS.',
            'Historical Renderer data cannot explain the new private-cap parent by itself.'],
    newActors=0, productChanged=False, qualification='NOT_RUN', formalAdmission=False)
write(OUT / 'contract.json', contract)

trace_info = read(TRACE_ROOT / 'trace-result.json')
assert trace_info['status'] == 'COLLECTED' and trace_info['dataLossOccurred'] is False
assert trace_info['forcedGc'] is False
assert trace_info['bytes'] == (TRACE_ROOT / 'passive-gc-trace.json').stat().st_size
trace = read(TRACE_ROOT / 'passive-gc-trace.json')['traceEvents']
cycles = read(TRACE_ROOT / 'cycles.json')
markers = read(TRACE_ROOT / 'gc-markers.json')
assert len(cycles) == len(markers) == 30
assert read(TRACE_ROOT / 'workbench-result.json')['status'] == 'PASS'
renderer_pids = {p['pid'] for c in cycles for p in c['afterClose'] if p['type'] == 'Tab'}
assert len(renderer_pids) == 1
renderer_pid = renderer_pids.pop()
births = {p['birthFileTime100ns'] for o in read(TRACE_ROOT / 'process-observations.json')
          for p in json.loads(o['attempts'][-1]['stdout'])['processes'] if p['pid'] == renderer_pid}
assert len(births) == 1
thread_names = {(e['pid'], e['tid']): e['args']['name']
                for e in trace if e.get('name') == 'thread_name'}
events = sorted([e for e in trace if e.get('pid') == renderer_pid and
                 thread_names.get((e['pid'], e.get('tid'))) == 'CrRendererMain' and
                 e.get('name') in ['V8.GCTraceGCNVP', 'V8.GC_Heap_Stats']], key=lambda e: e['ts'])
pending = {}
rows = []
unpaired = []
for event in events:
    key = (event['pid'], event['tid'])
    if event['name'] == 'V8.GCTraceGCNVP':
        if key in pending:
            unpaired.append(pending[key])
        pending[key] = event
        continue
    before = pending.pop(key, None)
    if before is None:
        unpaired.append(event)
        continue
    gc, heap = json.loads(before['args']['value']), json.loads(event['args']['stats'])
    assert event['ts'] >= before['ts']
    young = next(s for s in heap['spaces'] if s['name'] == 'new_space')
    old = next(s for s in heap['spaces'] if s['name'] == 'old_space')
    rows.append(dict(pid=key[0], tid=key[1], isolate=heap['isolate'], id=heap['id'],
        ts=before['ts'], statsTs=event['ts'], gc=gc, heap=heap,
        youngSpace=young, oldSpace=old))
unpaired.extend(pending.values())
assert not unpaired and len(rows) == 184
assert len({(r['pid'], r['tid'], r['isolate']) for r in rows}) == 1
assert [r['id'] for r in rows] == list(range(6, 190))
old_inventory = next(g for g in prior['gcGroups'] if g['role'] == 'Tab')
assert old_inventory['collections'] == len(rows)
assert old_inventory['first']['heap'] == rows[0]['heap']
assert old_inventory['last']['heap'] == rows[-1]['heap']
syncs = {e['args']['sync_id']: e for e in trace if e.get('name') == 'clock_sync' and
         isinstance(e.get('args', {}).get('sync_id'), str) and e['args']['sync_id'].startswith('r16-close-')}
assert len(syncs) == 30
closed_context = []
for i, (c, marker) in enumerate(zip(cycles, markers)):
    assert c['cycle'] == marker['cycle'] == i
    sync = syncs[marker['syncId']]
    preceding = [r for r in rows if r['statsTs'] <= sync['ts']]
    assert preceding
    last = preceding[-1]
    renderer = next(p for p in c['afterCloseTree']['processes'] if p['pid'] == renderer_pid)
    closed_context.append(dict(cycle=i, finalDpi=c['liveTransitionDpi'],
        markerTs=sync['ts'], lastNaturalGcId=last['id'],
        ageSinceLastGcMs=(sync['ts'] - last['statsTs']) / 1000,
        rssBytes=renderer['rssBytes'], privateBytes=renderer['privateBytes'],
        lastNaturalPostGcUsedBytes=last['heap']['used_heap_size'],
        lastNaturalHeapCapacityBytes=last['heap']['total_heap_size'],
        lastNaturalYoungCapacityBytes=last['gc']['new_space_capacity'],
        lastNaturalYoungSpaceBytes=last['youngSpace']['size']))
major = [r for r in rows if r['gc']['gc'] == 'mc']
assert len(major) == 173
changes = []
previous = None
for r in rows:
    capacity = r['gc']['new_space_capacity']
    if capacity != previous:
        changes.append(dict(id=r['id'], ts=r['ts'], fromBytes=previous, toBytes=capacity,
            firstSubsequentCloseCycle=next((c['cycle'] + 1 for c in closed_context if c['markerTs'] >= r['statsTs']), None),
            reason=r['gc']['reason'], reduceMemory=r['gc']['reduce_memory'],
            allocationThroughputBytesPerMs=r['gc']['allocation_throughput'],
            postGcUsedBytes=r['heap']['used_heap_size'], youngSpace=r['youngSpace']))
        previous = capacity
currency = []
for q, expected in prior['bindings'].items():
    p = Path(q).resolve()
    if p.is_relative_to(ROOT / 'studio') and p.suffix in ['.ts', '.tsx', '.css']:
        actual = sha(p) if p.is_file() else None
        if actual != expected:
            currency.append(dict(path=str(p.relative_to(ROOT)), expected=expected, current=actual))
summary = dict(rendererPid=renderer_pid, birthFileTime100ns=births.pop(),
    pairedCollections=len(rows), ids=[6, 189], unpairedEvents=len(unpaired),
    kinds=dict(Counter(r['gc']['gc'] for r in rows)),
    reasons=dict(Counter(r['gc']['reason'] for r in rows)),
    firstLastPostGcUsedBytes=[rows[0]['heap']['used_heap_size'], rows[-1]['heap']['used_heap_size']],
    firstLastHeapCapacityBytes=[rows[0]['heap']['total_heap_size'], rows[-1]['heap']['total_heap_size']],
    naturalMajorPostGcUsedBytes=dict(min=min(r['heap']['used_heap_size'] for r in major),
        median=statistics.median(r['heap']['used_heap_size'] for r in major),
        max=max(r['heap']['used_heap_size'] for r in major)),
    firstLastYoungSpaceBytes=[rows[0]['youngSpace']['size'], rows[-1]['youngSpace']['size']],
    firstLastOldUsedBytes=[rows[0]['oldSpace']['used_size'], rows[-1]['oldSpace']['used_size']],
    capacityChanges=changes)
for p, expected in hashes.items():
    assert sha(p) == expected, p
result = dict(identity=contract['identity'], status='PASS_HISTORICAL_OFFLINE_RECOMPUTATION_ONLY',
    contract=str(OUT / 'contract.json'), hashes=hashes, summary=summary,
    collections=rows, closeMarkerContext=closed_context, changedStudioSourceBindings=currency,
    sourceEpoch=contract['sourceEpoch'], limits=contract['limits'],
    finding='Historical Renderer natural GC repeatedly retires temporary objects while young-generation capacity rises. This identifies a capacity mechanism in this old trace, not the retaining root or current-parent cause.',
    nextAction='Collect current natural Renderer heap usage at the unchanged close boundary before another nursery intervention or product change. Do not repeat heap snapshots or unchanged qualification runs.',
    newActors=0, productChanged=False, rootCause='UNRESOLVED', qualification='NOT_RUN', formalAdmission=False)
write(OUT / 'analysis.json', result)
print(json.dumps(dict(root=str(OUT), status=result['status'], summary=summary,
    changedStudioSourceBindings=len(currency), newActors=0, qualification='NOT_RUN')))
