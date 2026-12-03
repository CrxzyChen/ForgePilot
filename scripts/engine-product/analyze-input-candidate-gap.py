"""Bound fence readiness and scheduler exposure without treating unknown time as GPU time."""
import copy
import hashlib
import json
import math
import pathlib
import sys

def read(p):return json.loads(pathlib.Path(p).read_text(encoding='utf8'))
def stats(v):
    v=sorted(v);return dict(samples=len(v),p50=v[math.ceil(len(v)*.5)-1],p95=v[math.ceil(len(v)*.95)-1],maximum=v[-1])
def overlap(a,b,c,d):return max(0,min(b,d)-max(a,c))
def analyze(raw,pub):
    report=raw['candidateGap'];assert report['identity']=='n08-input-candidate-gap/1' and report['overflow']==report['invalid']==0 and report['retired']
    callbacks={};fences={};reasons=[];last=-1
    for kind,time,identifier,arg in report['rows']:
        assert math.isfinite(time) and time>=last;last=time
        if kind in (1,5):
            assert identifier>0 and identifier not in callbacks and arg in (0,4)
            callbacks[identifier]=dict(kind=kind,queued=time,delay=arg)
        elif kind in (2,3,4,6,7,8):
            row=callbacks[identifier];base=1 if kind<5 else 5;assert row['kind']==base
            key={2:'entered',3:'returned',4:'canceled',6:'entered',7:'returned',8:'canceled'}[kind]
            assert key not in row
            if key=='entered':assert 'canceled' not in row
            elif key=='returned':assert 'entered' in row and 'canceled' not in row
            else:assert 'entered' not in row
            row[key]=time
        elif kind in (9,12):
            assert identifier>0 and identifier not in fences and arg>=0
            fences[identifier]=dict(start=time,tick=arg,leftCensored=kind==12,polls=[])
        elif kind==10:
            f=fences[identifier];assert 'closed' not in f and 'pollStart' not in f;f['pollStart']=time
        elif kind==11:
            f=fences[identifier];assert 'closed' not in f and 'pollStart' in f and arg in (1,2)
            f['polls'].append(dict(start=f.pop('pollStart'),end=time,pending=arg==1))
            if arg==2:f['closed']=time;f['ready']=time
        elif kind==13:
            f=fences[identifier];assert 'closed' not in f and 'pollStart' not in f;f['closed']=time;f['canceled']=time
        else:
            assert kind in (20,21,22,23,24,40,41,42,43) and identifier==0;reasons.append((kind,time))
    for row in callbacks.values():
        assert 'entered' not in row or 'returned' in row
        if 'entered' in row:assert row['queued']<=row['entered']<=row['returned']
    assert all('pollStart' not in f for f in fences.values())
    frames=[r for r in raw['publicationMilestones']['rows'] if r[0]==2]
    candidates={}
    for kind,time,tick,sequence,identifier in raw['publicationMilestones']['rows']:
        if kind==3:assert identifier not in candidates;candidates[identifier]=dict(start=time,tick=tick,sequence=sequence)
        elif kind in (4,5):candidates[identifier][{4:'ready',5:'complete'}[kind]]=time
    complete=[c for c in candidates.values() if 'complete' in c]
    assert all(c['start']<=c['ready']<=c['complete'] for c in complete)
    assert all(a['complete']<=b['start'] for a,b in zip(complete,complete[1:]))
    output=[];last_end=-1
    for sample in pub['samples']:
        first=next(r for r in frames if r[1]>=sample['rendererTimes']['store'] and r[2]>=sample['appliedTick'])
        start=first[1];end=sample['rendererTimes']['candidate'];assert last_end<=start<=end;last_end=end
        assert candidates[sample['candidateId']]['start']==end
        active=[c for c in complete if c['start']<end and c['complete']>start]
        intervals=[];cursor=start
        for c in active:
            if cursor<c['start']:intervals.append((cursor,min(c['start'],end)))
            cursor=max(cursor,min(c['complete'],end))
        if cursor<end:intervals.append((cursor,end))
        known=unknown=after=unbound=0;exposure=dict(callbackRunning=0,taskBeforeRequestedDeadline=0,taskAfterRequestedDeadline=0,rafWaitingOnly=0,noObservedHandle=0)
        for left,right in intervals:
            cuts={left,right}
            for f in fences.values():
                for t in [f['start'],f.get('ready'),f.get('canceled'),*[p['start'] for p in f['polls'] if p['pending']]]:
                    if t is not None and left<t<right:cuts.add(t)
            for c in callbacks.values():
                for t in [c['queued'],c['queued']+c['delay'],c.get('entered'),c.get('returned'),c.get('canceled')]:
                    if t is not None and left<t<right:cuts.add(t)
            cuts=sorted(cuts)
            for x,y in zip(cuts,cuts[1:]):
                mid=(x+y)/2;length=y-x
                # The most recently submitted/adopted draw fence is the relevant predecessor.
                prior=[f for f in fences.values() if f['start']<=mid]
                fence=max(prior,key=lambda f:f['start']) if prior else None
                if fence and not('canceled' in fence and fence['canceled']<=mid):
                    last_pending=max([p['start'] for p in fence['polls'] if p['pending']],default=fence['start'])
                    if mid<last_pending:known+=length;continue
                    if 'ready' in fence and mid>=fence['ready']:after+=length;continue
                    unknown+=length
                else:unbound+=length
                # Exposures within readiness-unknown/unbound time only. Priority makes them exclusive.
                running=any(c.get('entered',math.inf)<=mid<c.get('returned',-math.inf) for c in callbacks.values())
                tasks=[c for c in callbacks.values() if c['kind']==5 and c['queued']<=mid<min(c.get('entered',math.inf),c.get('canceled',math.inf))]
                raf=any(c['kind']==1 and c['queued']<=mid<min(c.get('entered',math.inf),c.get('canceled',math.inf)) for c in callbacks.values())
                key='callbackRunning' if running else 'taskBeforeRequestedDeadline' if any(mid<c['queued']+c['delay'] for c in tasks) else 'taskAfterRequestedDeadline' if tasks else 'rafWaitingOnly' if raf else 'noObservedHandle'
                exposure[key]+=length
        total=sum(b-a for a,b in intervals);assert abs(total-known-unknown-after-unbound)<1e-6
        assert abs(sum(exposure.values())-unknown-unbound)<1e-6
        output.append(dict(index=sample['index'],upperBoundMs=sample['upperBoundMs'],firstToCandidateMs=end-start,emptyCandidateMs=total,confirmedFencePendingMs=known,fenceReadinessUnobservedMs=unknown,afterObservedFenceReadyMs=after,noFenceObservationMs=unbound,uncertainExposureMs=exposure,reasons={str(k):sum(k==kind and start<=t<=end for kind,t in reasons) for k in sorted(set(k for k,_ in reasons))}))
    assert len(output)==120
    return dict(rows=output,callbackCount=len(callbacks),fenceCount=len(fences),leftCensoredFences=sum(f['leftCensored'] for f in fences.values()),openFences=sum('closed' not in f for f in fences.values()),queuedCallbacksAtEnd=sum('entered' not in c and 'canceled' not in c for c in callbacks.values()),reasonCounts={str(k):sum(kind==k for kind,_ in reasons) for k in sorted(set(k for k,_ in reasons))})
if __name__=='__main__':
    path=pathlib.Path(sys.argv[1]);raw=read(path);pub=read(path.parent/'input-publication-milestones-analysis.json');result=analyze(raw,pub);controls=[]
    for name,mutate in [
        ('overflow',lambda d:d['candidateGap'].__setitem__('overflow',1)),
        ('nonfinite-clock',lambda d:d['candidateGap']['rows'][1].__setitem__(1,math.nan)),
        ('unknown-fence-poll',lambda d:next(r for r in d['candidateGap']['rows'] if r[0]==11).__setitem__(2,999999)),
        ('missing-poll-entry',lambda d:d['candidateGap'].__setitem__('rows',[r for r in d['candidateGap']['rows'] if r[0]!=10])),
        ('wrong-callback-kind',lambda d:next(r for r in d['candidateGap']['rows'] if r[0]==6).__setitem__(0,2)),
        ('missing-callback-return',lambda d:d['candidateGap'].__setitem__('rows',[r for r in d['candidateGap']['rows'] if r[0]!=7])),
    ]:
        broken=copy.deepcopy(raw);mutate(broken)
        try:analyze(broken,pub)
        except (AssertionError,KeyError):controls.append(name)
        else:raise AssertionError(name)
    rows=result['rows'];tail=sorted(rows,key=lambda r:r['upperBoundMs'])[-6:];keys=['firstToCandidateMs','emptyCandidateMs','confirmedFencePendingMs','fenceReadinessUnobservedMs','afterObservedFenceReadyMs','noFenceObservationMs']
    record=dict(identity='n08-input-candidate-gap-analysis/1',qualification='NOT_RUN',**result,summary={k:stats([r[k] for r in rows]) for k in keys},slowestSix=tail,slowestSixMeans={k:sum(r[k] for r in tail)/6 for k in keys},slowestSixUncertainExposureMeans={k:sum(r['uncertainExposureMs'][k] for r in tail)/6 for k in tail[0]['uncertainExposureMs']},negativeControls=controls,limits=['Fence status is observed only by original zero-time polls; no additional GL query. Known pending ends at the last pending poll entry, conservatively before its actual query.','Readiness between last pending and first ready remains unknown. Scheduler exposure is not proof the fence was ready or causal GPU/browser CPU time. RAF waiting includes normal frame cadence.','After-ready uses observed poll return, not actual hardware signal time. Boundary fences and queued callbacks remain explicit. Instrumented120input budget is not ordinary qualification.'],hashes={str(p.resolve()):hashlib.sha256(p.read_bytes()).hexdigest() for p in [path,path.parent/'input-publication-milestones-analysis.json',pathlib.Path(__file__),pathlib.Path('docs/development/contracts/N08-INPUT-CANDIDATE-GAP.json')]})
    out=path.parent/'input-candidate-gap-analysis.json';assert not out.exists();out.write_text(json.dumps(record,indent=2)+'\n',encoding='utf8');print(json.dumps({k:v for k,v in record.items() if k not in ('rows','slowestSix','hashes')}))
