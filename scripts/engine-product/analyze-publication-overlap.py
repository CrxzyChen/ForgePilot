"""Observe actual request/publication overlap, without calling enqueue a publish."""
import hashlib
import json
import math
import pathlib
import statistics
import sys

folder=pathlib.Path(sys.argv[1]).resolve();gate_path=pathlib.Path(sys.argv[2]).resolve()
read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
def sha(p):
    with open(p,'rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
gate,raw=read(gate_path),read(folder/'result.json')
trace,ledger=read(folder/'schedule-timeline.json'),read(folder/'ledger.json')
assert gate['status']==raw['status']=='FAIL' and len(gate['failures'])==1 and gate['changedInputs']==gate['skips']==[]
assert raw['cleanupExit']==dict(code=0,signal=None) and not raw.get('forcedCleanup')
assert ledger['finalCount']==1 and ledger['report']['status']==ledger['report']['completionClock']['status']=='COMPLETE'
assert ledger['report']['omitted']==ledger['report']['completionClock']['omitted']==0
overload=raw['failedRuntime'].get('hostScheduleOverload');assert overload
last=overload['tick'];assert ledger['report']['afterTick']==last
def validate(t):
    assert t['capacity']==131072 and t['overwritten']==0 and t['frozenAtOverload']
    assert len(t['rows'])==t['seen']
    assert t['rows'][-1][1]==5 and t['rows'][-1][4]==last
    for i,r in enumerate(t['rows']):
        assert len(r)==6 and all(math.isfinite(v) for v in r) and r[0]==i and r[3]>=r[2] and str(r[1]) in t['kinds']
validate(trace)
kind=lambda k:[r for r in trace['rows'] if r[1]==k]
def one(rows):assert len(rows)==1,len(rows);return rows[0]
by_tick=lambda k:{r[4]:r for r in kind(k)}
requests,posts,queued=by_tick(10),by_tick(21),by_tick(4)
assert len(requests)==len(kind(10)) and len(posts)==len(kind(21)) and len(queued)==len(kind(4))
assert sorted(queued)==list(range(1,last+1))
publications=[];missing_tail=[];previous_ordinal=-1
for tick,enqueued in sorted(queued.items()):
    matches=[r for r in kind(20) if r[4]==tick and r[2]>=enqueued[2]]
    if not matches:
        assert tick==last;missing_tail.append(tick);continue
    p=matches[0];assert p[0]>previous_ordinal;previous_ordinal=p[0]
    next_request,next_post=requests.get(tick+1),posts.get(tick+1)
    after_dispatch=bool(next_post and next_post[3]<=p[2])
    overlap=max(0,min(p[3],next_request[3])-max(p[2],next_request[2])) if next_request and after_dispatch else 0
    publications.append(dict(tick=tick,actualPublishMs=p[3]-p[2],enqueueToPublishStartMs=max(0,p[2]-enqueued[3]),afterNextDispatch=after_dispatch,approximateNativeRequestOverlapMs=overlap))
stages=[];used_permits=set()
for tick in range(2,last+1):
    request=requests[tick];phase={k:one([r for r in kind(k) if r[4]==tick]) for k in [11,12,13,14,7,8,4]}
    # A pause may consume a permit without advancing. Bind by unique containment
    # and then require one use of each executed epoch/permit pair.
    permit=one([r for r in kind(1) if r[2]<=request[2]<=request[3]<=r[3]])
    identity=(permit[5],permit[4]);assert identity not in used_permits;used_permits.add(identity)
    assert request[3]<=phase[11][2]<=phase[11][3]<=phase[12][2]<=phase[12][3]<=phase[13][2]
    assert phase[13][3]<=phase[14][2]<=phase[14][3]<=phase[8][2]<=phase[8][3]<=phase[4][2]<=phase[4][3]<=permit[3]
    stages.append(dict(tick=tick,epoch=identity[0],permit=identity[1],requestMs=request[3]-request[2],projectionMs=phase[11][3]-phase[11][2],poseCompletionMs=phase[12][3]-phase[12][2],mainReplyMs=phase[8][3]-phase[8][2],summaryEnqueueMs=phase[4][3]-phase[4][2],permitMs=permit[3]-permit[2]))
assert len(used_permits)==last-1
no_request_permits=[p for p in kind(1) if (p[5],p[4]) not in used_permits]
for permit in no_request_permits:
    assert not any(permit[2]<=p[2]<=permit[3] for p in kind(21))
    assert not any(permit[2]<=p[2]<=permit[3] for p in kind(10))
controls=dict(missing=lambda t:t['rows'].pop(),overflow=lambda t:t.update(overwritten=1),unfrozen=lambda t:t.update(frozenAtOverload=False),nonfinite=lambda t:t['rows'][2].__setitem__(2,float('nan')),reversed=lambda t:t['rows'][2].__setitem__(3,t['rows'][2][2]-1))
for mutate in controls.values():
    bad=json.loads(json.dumps(trace));mutate(bad)
    try:validate(bad)
    except AssertionError:pass
    else:raise AssertionError('invalid trace accepted')
def stats(values):
    a=sorted(values);return dict(count=len(a),p50=statistics.median(a),p95=a[math.ceil(len(a)*.95)-1],maximum=a[-1]) if a else None
summary={}
for name,lo,hi in [('sameDynamicSlice',121,130),('warmup',2,600),('input',601,last)]:
    selected=[r for r in stages if lo<=r['tick']<=hi]
    summary[name]={k:stats(r[k] for r in selected) for k in selected[0] if k.endswith('Ms')} if selected else None
overlapping=[r for r in publications if r['approximateNativeRequestOverlapMs']>=.1]
hashes={**gate['hashes'],**gate['artifactHashes']}
for p,h in hashes.items():assert sha(p)==h,p
for p in [__file__,gate_path,folder/'result.json',folder/'schedule-timeline.json',folder/'ledger.json','docs/development/contracts/N08-PUBLICATION-OVERLAP-PROTOTYPE.json']:hashes[str(p)]=sha(p)
result=dict(identity='n08-publication-overlap-analysis/1',status='FAILED_ORDINARY_EXPERIMENT_ANALYZED',qualification='NOT_RUN',overload=overload,rows=trace['seen'],overwritten=0,observedCommittedPublications=len(publications),unobservedTailAfterTraceFreeze=missing_tail,
    noRequestPermits=no_request_permits,afterNextDispatch=sum(r['afterNextDispatch'] for r in publications),positiveApproximateOverlap=len(overlapping),overlapStats=stats(r['approximateNativeRequestOverlapMs'] for r in overlapping),warmup=raw.get('warmup'),inputs=len(raw['inputs']),inputUpperBoundStats=stats(r['upperBoundMs'] for r in raw['inputs'] if 'upperBoundMs' in r),summary=summary,publications=publications,stages=stages,negativeControls=list(controls),hashes=hashes,
    limitations=['Diagnostic prototype only; no production integration or complete pause/save/failure/window lifecycle qualification.',
        'Phase4measures summary creation/enqueue,not actual delivery. Phase20measures actual consumer invocation; pipeline request post is phase21.',
        'Main and Worker containment uses performance.timeOrigin conversion,not hardware calibration. Positive overlap is an approximate wall-span observation,not parallel CPU attribution.',
        'The overload hook freezes before the final pending publication drain; missing tail is explicitly listed,not asserted as delivered.',
        'Full input120samples and100ms latency acceptance remain failed; sampled upper bounds include command/observer cost.'])
output=folder/'publication-overlap-analysis.json'
with output.open('x',encoding='utf8') as f:json.dump(result,f,ensure_ascii=False,indent=2)
print(json.dumps({k:result[k] for k in ['overload','rows','observedCommittedPublications','unobservedTailAfterTraceFreeze','afterNextDispatch','positiveApproximateOverlap','overlapStats','warmup','inputs','inputUpperBoundStats','summary']},ensure_ascii=True))
