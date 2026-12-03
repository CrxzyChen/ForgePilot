"""Read-only attribution: child isolate counters are not process commit totals."""
import hashlib
import json
from pathlib import Path
from statistics import median
import sys

hashes = {}
def read(path, lines=False):
    path = Path(path).resolve(); raw = path.read_bytes()
    hashes[str(path)] = hashlib.sha256(raw).hexdigest()
    return [json.loads(line) for line in raw.splitlines()] if lines else json.loads(raw)

path = Path(sys.argv[1]).resolve(); capture = read(path)
assert capture['status'] in ['RECORDED_DIAGNOSTIC', 'INCOMPLETE']
assert capture['changedInputs'] == []
assert set(capture['errors']).issubset({'CHILD_OBSERVATION_INCOMPLETE', 'CHILD_BOUNDARY_COVERAGE:0'})
assert len(capture['childWorkers']) == 2
for p, h in {**capture['hashes'], **capture['artifactHashes']}.items():
    assert hashlib.sha256(Path(p).read_bytes()).hexdigest() == h, p
collector_path = Path(capture['collectors'][0]['path']); collector = read(collector_path)
assert collector['identity'] == 'engine-native-control-diagnostic-memory/1' and collector['diagnostic']
assert collector['status'] == 'RECORDED' and collector['coverage']['status'] == 'COMPLETE_SAMPLED_WINDOW'
assert collector['retirement']['status'] == 'OBSERVED_OWNERS_RETIRED'
actor = read(collector['actorReceipt']['path'])
assert actor['status'] == 'PASS' and len(actor['cases']) == 4 and all(c['status'] == 'PASS' for c in actor['cases'])
assert actor['failures'] == actor['skips'] == actor['changedInputs'] == []
events = read(collector_path.parent/'memory-window-events.jsonl', True)
request_thread = next(r['threadId'] for r in capture['diagnostics'] if not r['isMainThread'])
children = []
for report in capture['childWorkers']:
    assert report['status'] in ['RECORDED_DIAGNOSTIC', 'INCOMPLETE'] and report['created'] == 1 and report['overflow'] == 0
    if report['parentThreadId'] != 0:
        assert report['status'] == 'RECORDED_DIAGNOSTIC' and not report['errors']
    rows = report['rows']; assert [r['sequence'] for r in rows] == list(range(len(rows)))
    created = [r for r in rows if r['kind'] == 'created']; assert len(created) == 1
    child = created[0]; samples = [r for r in rows if r['kind'] == 'sample']
    assert samples and all(r['threadId'] == child['threadId'] and r['parentThreadId'] == child['parentThreadId'] for r in samples)
    if child['parentThreadId'] == 0:
        assert child['threadId'] == request_thread
        role = 'request Worker: observed parent/child identity matches separately captured request isolate'
    else:
        assert child['parentThreadId'] == request_thread
        role = 'auxiliary Worker: topology consistent with the unchanged workspace mutex creation path; Worker API supplies no module URL'
    groups = []
    for i, event in enumerate(events):
        if event['preset'] != '2d' or event['boundary'] != 'begin': continue
        end = events[i+1]; assert end['boundary'] == 'end'
        assert all(end[k] == event[k] for k in ['preset', 'phase', 'direction', 'block'])
        within = [r for r in samples if r['label']['boundary'] == 'periodic' and event['afterUnixMs']+1 <= r['requested']['unixMs'] <= r['unixMs'] < end['beforeUnixMs']]
        assert within, (child, event)
        fields = ['total_heap_size', 'total_physical_size', 'used_heap_size', 'external_memory', 'malloced_memory', 'peak_malloced_memory']
        groups.append(dict(phase=event['phase'], direction=event['direction'], block=event['block'], samples=len(within),
            medianMiB={k:median(r['heap'][k] for r in within)/1048576 for k in fields},
            maximumRequestMs=max(r['monotonicMs']-r['requested']['monotonicMs'] for r in within),
            cumulativeCpuFirst=within[0]['cpu'], cumulativeCpuLast=within[-1]['cpu']))
    assert len(groups) == 8
    boundary_rows = [r for r in samples if r['label'].get('phase') == 'measured']
    expected = {(d,b,i) for d in ['forward','restore'] for b,i in [('begin',0),('end',0),('end',1),('end',2)]}
    observed = {(r['label']['direction'],r['label']['boundary'],r['label']['block']) for r in boundary_rows}
    assert observed.issubset(expected)
    missing = sorted(expected-observed)
    if child['parentThreadId'] != 0: assert not missing
    children.append(dict(pid=report['pid'], parentThreadId=child['parentThreadId'], threadId=child['threadId'], role=role,
        resourceLimits=child['resourceLimits'], groups=groups, skippedPeriodic=report['skippedPeriodic'],
        boundaryRequestLagMs=[r['requested']['unixMs']-r['label']['afterUnixMs'] for r in boundary_rows],
        boundaryCompletionLagMs=[r['unixMs']-r['label']['afterUnixMs'] for r in boundary_rows],
        exits=[r for r in rows if r['kind']=='exit'], status=report['status'], errors=report['errors'],
        requestErrors=[r for r in rows if r['kind']=='request-error'], missingBoundaryObservations=missing))
assert len({c['pid'] for c in children}) == 1 and {c['parentThreadId'] for c in children} == {0,request_thread}
hashes[str(Path(__file__).resolve())] = hashlib.sha256(Path(__file__).read_bytes()).hexdigest()
result = dict(identity='native-control-child-worker-analysis/1', status='ANALYZED_PARTIAL_DIAGNOSTIC' if capture['errors'] else 'ANALYZED_DIAGNOSTIC', qualification='NOT_RUN', formalAdmission=False,
    captureStatus=capture['status'], captureErrors=capture['errors'],
    children=children, nativeCoverage=collector['coverage'], originalFunctionalCases=4, hashes=hashes,
    limitations=['Read-only Worker heap/CPU counters do not identify every native allocation or explain whole-process private commit.',
        'Sampling changes the run. The prior unprofiled 2D numeric failure remains unchanged.',
        'Worker roles beyond observed request identity are source/topology inferences, not module URL observations.',
        'Parent-side request-Worker retirement errors and missing boundary observations remain explicit; full observer admission is not repaired by analysis.'])
output = path.parent/'child-analysis.json'; output.write_text(json.dumps(result,indent=2),encoding='utf8')
print(json.dumps(dict(result=str(output),status=result['status'],children=children)))
