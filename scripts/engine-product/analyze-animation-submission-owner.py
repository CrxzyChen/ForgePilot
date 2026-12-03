"""Post-capture attribution using exact scalar event order, not timestamp ties."""
from pathlib import Path
import collections,copy,hashlib,json,math,statistics,sys

def stats(values):
    values=sorted(values)
    return dict(n=len(values),meanMs=statistics.mean(values),p95Ms=values[math.ceil(len(values)*.95)-1],maxMs=max(values))if values else dict(n=0)

def analyze(seal):
    assert seal['status']=='SEALED'and seal['browserTrace']==seal['gpuQueries']=='NOT_ENABLED'
    scalar=seal['scalar'];rows=scalar['rows']
    assert scalar['frames']==256 and scalar['overflow']==0
    assert all(math.isfinite(r[1])for r in rows)and all(a[1]<=b[1]for a,b in zip(rows,rows[1:]))
    by=collections.defaultdict(list)
    for i,r in enumerate(rows):by[r[2]].append((i,r))
    roles={};owners=[]
    for identity,events in by.items():
        submissions=[(i,r)for i,r in events if r[0]=='fence-submit']
        if submissions:
            assert len(submissions)==1 and submissions[0][1][3]in(0,1)
            roles[identity]=submissions[0][1][3]
        for kind in ('raf','task'):
            starts=[(i,r)for i,r in events if r[0]==kind+'-start']
            ends=[(i,r)for i,r in events if r[0]==kind+'-end']
            if not starts and not ends:continue
            assert len(starts)==len(ends)==1 and starts[0][0]<ends[0][0]
            queued=[r for i,r in events if r[0]==kind+'-queue'];assert len(queued)<=1
            delay=queued[0][3]if queued else None
            if kind=='task':assert delay in(0,4)
            owners.append(dict(id=identity,start=starts[0][0],end=ends[0][0],at=starts[0][1][1],kind=kind,delay=delay))
    assert sum(o['kind']=='raf'for o in owners)==256
    samples=[]
    for i,r in enumerate(rows):
        if r[0]!='fence-submit'or r[3]!=0:continue
        matches=[o for o in owners if o['start']<i<o['end']];assert len(matches)==1
        owner=matches[0]
        ready=[(j,v)for j,v in enumerate(rows)if owner['start']<j<i and v[0]=='fence-poll-end'and roles.get(v[2])==1 and v[3]in(37146,37148)]
        assert len(ready)==1
        main=ready[0][1][2];ev=by[main]
        begin=[(j,v)for j,v in ev if v[0]=='fence-error-begin'and ready[0][0]<j<i]
        end=[(j,v)for j,v in ev if v[0]=='fence-error-end'and ready[0][0]<j<i]
        assert len(begin)==len(end)==1 and begin[0][0]<end[0][0]
        cost=r[1]-owner['at'];error=end[0][1][1]-begin[0][1][1]
        polls=[v for j,v in by[r[2]]if v[0]=='fence-poll-end'and j>i]
        assert all(v[3]in(37147,37146,37148)for v in polls)
        completed=[v for v in polls if v[3]in(37146,37148)];assert len(completed)==1
        samples.append(dict(fence=r[2],owner=owner['id'],kind=owner['kind'],delay=owner['delay'],
            ownerStartToSubmitMs=cost,mainErrorMs=error,otherOwnerWallMs=cost-error,
            mainReadyToSubmitMs=r[1]-ready[0][1][1],observedReadyMs=completed[0][1]-r[1]))
    assert samples
    metrics=['ownerStartToSubmitMs','mainErrorMs','otherOwnerWallMs','mainReadyToSubmitMs','observedReadyMs']
    groups=sorted(set((r['kind'],r['delay'])for r in samples))
    return dict(status='EXACT_PASSIVE_ANIMATION_SUBMISSION_OWNER_ATTRIBUTION',qualification='NOT_RUN',samples=samples,
        metrics={m:stats(r[m]for r in samples)for m in metrics},
        byOwner={str(k)+':'+str(d):dict(n=sum(r['kind']==k and r['delay']==d for r in samples),
            metrics={m:stats(r[m]for r in samples if r['kind']==k and r['delay']==d)for m in metrics})for k,d in groups},
        scope='Retrospective exact event-order attribution; no new measurement or performance threshold. Other owner wall time is NOT pure CPU/GPU/driver time. No GC/browser attribution in this passive capture.')

if __name__=='__main__':
    path=Path(sys.argv[1]).resolve();seal=json.loads(path.read_text(encoding='utf-8'));report=analyze(seal);controls=[]
    for name in ['missing-owner-end','duplicate-owner-start','missing-main-ready','wrong-main-role','missing-error-end','bad-animation-poll','reversed-clock','overflow']:
        p=copy.deepcopy(seal);rows=p['scalar']['rows'];first=report['samples'][0];owner=first['owner']
        main=next(r[2]for r in rows if r[0]=='fence-poll-end'and r[3]in(37146,37148)and r[1]>=next(v[1]for v in rows if v[0]in('task-start','raf-start')and v[2]==owner))
        if name=='missing-owner-end':rows.remove(next(r for r in rows if r[2]==owner and r[0]in('task-end','raf-end')))
        if name=='duplicate-owner-start':
            at=next(i for i,r in enumerate(rows)if r[2]==owner and r[0]in('task-start','raf-start'));rows.insert(at,copy.deepcopy(rows[at]))
        if name=='missing-main-ready':rows.remove(next(r for r in rows if r[0]=='fence-poll-end'and r[2]==main and r[3]in(37146,37148)))
        if name=='wrong-main-role':next(r for r in rows if r[0]=='fence-submit'and r[2]==main)[3]=0
        if name=='missing-error-end':rows.remove(next(r for r in rows if r[0]=='fence-error-end'and r[2]==main))
        if name=='bad-animation-poll':next(r for r in rows if r[0]=='fence-poll-end'and r[2]==first['fence'])[3]=999
        if name=='reversed-clock':rows[1][1]=rows[0][1]-1
        if name=='overflow':p['scalar']['overflow']=1
        try:analyze(p)
        except AssertionError:controls.append(name)
        else:raise AssertionError(name)
    report['negativeControls']=controls
    report['hashes']={str(p):hashlib.sha256(p.read_bytes()).hexdigest()for p in(path,Path(__file__).resolve())}
    out=path.parent/'animation-submission-owner-analysis.json';out.write_text(json.dumps(report,indent=2)+'\n',encoding='utf-8')
    print(json.dumps({k:v for k,v in report.items()if k not in('samples','hashes','byOwner')}))
