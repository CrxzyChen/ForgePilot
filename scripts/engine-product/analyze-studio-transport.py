"""Bounded transport intervals retain clock uncertainty and missing history."""
from collections import defaultdict
import hashlib
import json
from pathlib import Path
import sys

hashes={}
def read(path):
    p=Path(path).resolve();raw=p.read_bytes();hashes[str(p)]=hashlib.sha256(raw).hexdigest();return json.loads(raw)

path=Path(sys.argv[1]).resolve();receipt=read(path)
assert receipt['identity']=='studio-host-overload-attribution/1' and receipt['status'] in ['COLLECTED_DIAGNOSTIC','INCOMPLETE']
assert receipt['changedInputs']==[]
for p,h in {**receipt['hashes'],**receipt['artifactHashes']}.items():assert hashlib.sha256(Path(p).read_bytes()).hexdigest()==h,p
transport=read(receipt['transport']);assert transport['identity']=='studio-transport-attribution/1'
cpu=read(receipt['profile']);assert cpu['clock']['timeOriginUnixMs']==transport['clock']['timeOriginUnixMs']
cycles=read(path.parent/'cycles.json')
intervals=[dict(cycle=c['cycle'],first=c['frames'][0]['completedAt'],last=c['frames'][-1]['completedAt']) for c in cycles]
pending=path.parent/f'cycle-{len(cycles)}-pending.json'
if pending.exists():
    partial=read(pending)
    if partial['frames']:intervals.append(dict(cycle=partial['cycle'],first=partial['frames'][0]['completedAt'],last=partial['frames'][-1]['completedAt'],partial=True))
failure_path=path.parent/'failure-runtime.json';failure=read(failure_path) if failure_path.exists() else None
failure_at=(failure['timeOriginUnixMs']+failure['observedAt']-transport['clock']['timeOriginUnixMs']) if isinstance(failure,dict) and 'observedAt' in failure else None
metrics=defaultdict(list);owners=[];overloads=[]
for child in transport['children']:
    assert len(child['recent'])<=transport['limits']['recent']
    assert child['events']==sum(child['counts'].values())==child['replaced']+len(child['recent'])
    assert [r['sequence'] for r in child['recent']]==list(range(child['replaced'],child['events']))
    owner={k:child.get(k) for k in ['ordinal','pid','mode','createdAt','closed','closedAt','events','replaced','counts','pendingAtClose']}
    owners.append(owner)
    for metric,rows in child['longest'].items():
        assert len(rows)<=transport['limits']['longest']
        for row in rows:
            lower=row['completed']-row['started'];upper=row['durationMs']
            assert lower>=0 and upper+0.000001>=lower
            metrics[metric].append(dict(**row,owner=child['ordinal'],pid=child['pid'],mode=child['mode'],
                durationLowerMs=lower,durationUpperMs=upper,clockReadBracketMs=upper-lower,
                overlappingFrameIntervals=[r for r in intervals if row['started']<r['last'] and row['completed']>r['first']]))
    overloads += [dict(owner=child['ordinal'],pid=child['pid'],**r) for r in child['recent'] if r['kind']=='schedule-reply' and r['value']['status']=='overloaded']
summaries={name:dict(retainedIntervals=len(rows),maximumLowerMs=max(r['durationLowerMs'] for r in rows),maximumUpperMs=max(r['durationUpperMs'] for r in rows),
    maximumClockReadBracketMs=max(r['clockReadBracketMs'] for r in rows),longest=sorted(rows,key=lambda r:r['durationUpperMs'],reverse=True)[:30]) for name,rows in metrics.items()}
near_failure=[]
if failure_at is not None:
    for child in transport['children']:
        near_failure += [dict(owner=child['ordinal'],pid=child['pid'],mode=child['mode'],**r) for r in child['recent'] if failure_at-5000<=r['at']<=failure_at+100]
    near_failure.sort(key=lambda r:r['at'])
hashes[str(Path(__file__).resolve())]=hashlib.sha256(Path(__file__).read_bytes()).hexdigest()
result=dict(identity='studio-transport-attribution-analysis/1',status='ANALYZED_DIAGNOSTIC' if receipt['status']=='COLLECTED_DIAGNOSTIC' else 'ANALYZED_PARTIAL_DIAGNOSTIC',
    qualification='NOT_RUN',formalAdmission=False,captureStatus=receipt['status'],transportStatus=transport['status'],transportErrors=transport['errors'],
    workloadStatus=receipt['workloadStatus'],completedCycles=receipt['completedCycles'],failure=failure,failureObservedHostMs=failure_at,
    owners=owners,metrics=summaries,retainedOverloads=overloads,retainedRecordsNearFailure=near_failure,hashes=hashes,
    limitations=['Intervals are main-process receipt/write timestamps; they include OS scheduling and host dispatch, not just native execution.',
        'Only the longest 16 intervals per metric per child and last 128 events per child are retained. No full-trace or latency-percentile claim.',
        'Two adjacent completion clock reads give a retained lower/upper bracket. Frame-interval overlap is correlation, not exact activity attribution.',
        'A passing diagnostic does not replace the prior failed Studio numeric window or establish that its overload is fixed.'])
output=path.parent/'transport-analysis.json';output.write_text(json.dumps(result,indent=2),encoding='utf8')
print(json.dumps(dict(result=str(output),status=result['status'],workloadStatus=result['workloadStatus'],completedCycles=result['completedCycles'],owners=len(owners),
    errors=transport['errors'],metrics={k:{n:v[n] for n in ['maximumLowerMs','maximumUpperMs','maximumClockReadBracketMs']} for k,v in summaries.items()},overloads=overloads)))
