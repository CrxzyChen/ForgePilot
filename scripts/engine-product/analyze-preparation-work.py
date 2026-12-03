"""Same-owner preparation phases, with explicit terminal fence exclusions."""
from pathlib import Path
import json,hashlib,math,statistics,sys,copy,collections
path=Path(sys.argv[1]).resolve()
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
raw=read(path);probe=read(path.parent/'preparation-work.json');assert probe==raw['preparationWork']
retirement=read(path.parent/'failed-retirement.json')
assert retirement['rawSha256']==sha(path)and retirement['checked']==13 and not retirement['alive']
def stats(v):
    v=sorted(v);assert v
    return dict(samples=len(v),mean=statistics.mean(v),p50=statistics.median(v),p95=v[math.ceil(.95*len(v))-1],maximum=v[-1])
def analyze(r):
    assert r['status']=='FAIL'and r['cleanupExit']==dict(code=0,signal=None)and not r.get('forcedCleanup')
    assert 'negativeControls'not in r
    failure=r['failedRuntime']['hostScheduleOverload']
    assert failure['tick']==2056 and failure['initialDebtNs']==190910615
    assert r['preparationStart']['frames']>=600
    p=r['preparationWork'];assert p['status']=='CAPTURED'and p['frames']==256 and p['overflow']==0
    rows=p['rows'];assert 0<len(rows)<=16384
    assert all(row[3]<failure['tick']for row in rows if row[0]=='work-start')
    assert all(math.isfinite(x[1])for x in rows)
    assert all(a[1]<=b[1]for a,b in zip(rows,rows[1:]))
    by=collections.defaultdict(list)
    for i,row in enumerate(rows):by[row[2]].append((i,row))
    owners=[]
    for identity,events in by.items():
        for kind in ['raf','task']:
            start=[(i,row)for i,row in events if row[0]==kind+'-start']
            end=[(i,row)for i,row in events if row[0]==kind+'-end']
            if not start and not end:continue
            assert len(start)==len(end)==1 and start[0][0]<end[0][0]
            queue=[row for i,row in events if row[0]==kind+'-queue'];assert len(queue)<=1
            delay=queue[0][3]if queue and kind=='task'else None
            if kind=='task'and queue:assert delay in [0,4]
            owners.append(dict(id=identity,kind=kind,delay=delay,start=start[0][0],end=end[0][0],
                               at=start[0][1][1],queuedAt=queue[0][1]if queue else None))
    assert sum(o['kind']=='raf'for o in owners)==256
    samples=[];excluded=[]
    names=['work-start','materials-end','demand-start','demand-end','controller-start','skin-start','skin-plans-end','output-start']
    phases=['beforeTransaction','materials','resourcesCameraRequests','demand','admissionTail','controllerPlans','skinPlans','outputSetup','outputSubmission']
    for i,row in enumerate(rows):
        if row[0]!='fence-submit'or row[3]!=0:continue
        matches=[o for o in owners if o['start']<i<o['end']];assert len(matches)==1
        owner=matches[0];selected=[]
        for name in names:
            hits=[(j,v)for j,v in enumerate(rows)if owner['start']<j<i and v[0]==name]
            assert len(hits)==1,(name,len(hits),owner)
            selected.append(hits[0])
        assert [j for j,v in selected]==sorted(j for j,v in selected)
        outputend=[(j,v)for j,v in enumerate(rows)if i<j<owner['end']and v[0]=='output-end']
        assert len(outputend)==1
        polls=[v for j,v in by[row[2]]if j>i and v[0]=='fence-poll-end']
        assert all(v[3]in [37147,37146,37148]for v in polls)
        ready=[v for v in polls if v[3]in [37146,37148]]
        assert len(ready)<=1
        boundaries=[owner['at'],*[v[1]for j,v in selected],row[1]]
        costs={name:b-a for name,a,b in zip(phases,boundaries,boundaries[1:])}
        assert all(v>=0 for v in costs.values())
        total=row[1]-owner['at'];assert abs(sum(costs.values())-total)<1e-6
        sample=dict(fence=row[2],work=selected[0][1][2],skin=selected[5][1][2],tick=selected[0][1][3],owner=owner['id'],kind=owner['kind'],delay=owner['delay'],
                    queueToStartMs=None if owner['queuedAt']is None else owner['at']-owner['queuedAt'],
                    ownerStartToSubmitMs=total,phases=costs,submitToYieldMs=outputend[0][1][1]-row[1],
                    observedReadyMs=ready[0][1]-row[1]if ready else None)
        if not ready:excluded.append(dict(fence=row[2],reason='NO_READY_POLL_BEFORE_BOUNDED_CAPTURE_END'))
        samples.append(sample)
    assert len(samples)>0 and len(samples)==sum(row[0]=='fence-submit'and row[3]==0 for row in rows)
    return dict(samples=samples,terminalReadyExclusions=excluded,
        metrics={key:stats([s[key]for s in samples if s[key]is not None])for key in ['ownerStartToSubmitMs','submitToYieldMs','observedReadyMs']},
        phases={name:stats([s['phases'][name]for s in samples])for name in phases},
        owners={str(k)+':'+str(d):dict(count=sum(s['kind']==k and s['delay']==d for s in samples),
                startToSubmitMs=stats([s['ownerStartToSubmitMs']for s in samples if s['kind']==k and s['delay']==d]))
                for k,d in set((s['kind'],s['delay'])for s in samples)})
summary=analyze(raw);negative=[]
def duplicate_phase(r):
    rows=r['preparationWork']['rows'];i=next(i for i,x in enumerate(rows)if x[0]=='skin-start'and x[2]==summary['samples'][0]['skin'])
    rows.insert(i,copy.deepcopy(rows[i]))
for name,edit in [
    ('overflow',lambda r:r['preparationWork'].__setitem__('overflow',1)),
    ('missing-phase',lambda r:r['preparationWork']['rows'].remove(next(x for x in r['preparationWork']['rows']if x[0]=='materials-end'and x[2]==summary['samples'][0]['work']))),
    ('duplicate-phase',duplicate_phase),
    ('nonfinite-clock',lambda r:r['preparationWork']['rows'][0].__setitem__(1,float('nan'))),
    ('invalid-poll',lambda r:next(x for x in r['preparationWork']['rows']if x[0]=='fence-poll-end'and x[2]==summary['samples'][0]['fence']).__setitem__(3,999)),
    ('missing-owner-end',lambda r:r['preparationWork']['rows'].remove(next(x for x in r['preparationWork']['rows']if x[0]=='task-end'))),
    ('failed-cleanup',lambda r:r['cleanupExit'].__setitem__('code',1)),
]:
    bad=copy.deepcopy(raw);edit(bad)
    try:analyze(bad)
    except AssertionError:negative.append(name)
    else:raise AssertionError(name)
out=path.parent/'preparation-work-analysis.json'
result=dict(identity='n08-preparation-work-analysis/1',status='PRE_FAILURE_BOUNDED_PREPARATION_PHASES_MEASURED',qualification='NOT_RUN',
    wholeWindow='FAIL_HOST_SCHEDULE_OVERLOAD',originalPostWindowControls='NOT_RUN',failedTick=2056,
    summary=summary,negativeControls=negative,limitations=[
        'All durations use the renderer clock. Phase wall times include driver calls and descheduling; they are not pure CPU time.',
        'Observed fence readiness includes queue, GPU, driver and polling/scheduling delay, not isolated GPU execution.',
        'Only original passive calls, 256 RAFs after warmup. Incomplete terminal readiness is excluded explicitly; every submitted phase chain is retained.',
    ],hashes={str(p):sha(p)for p in [path,path.parent/'preparation-work.json',path.parent/'failed-retirement.json',Path('docs/development/contracts/N08-PREPARATION-WORK-PARTIAL.json').resolve(),Path(__file__).resolve()]})
with out.open('x',encoding='utf-8')as f:json.dump(result,f,indent=2)
print(json.dumps(dict(path=str(out),samples=len(summary['samples']),metrics=summary['metrics'],phases=summary['phases'],owners=summary['owners'],excluded=summary['terminalReadyExclusions'],negativeControls=negative)))
