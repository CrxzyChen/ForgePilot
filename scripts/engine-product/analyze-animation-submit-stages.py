"""Partition pre-fence synchronous callback wall time; no CPU/GPU inference."""
from pathlib import Path
import collections,copy,hashlib,json,math,statistics,sys
GROUPS={'submit-renderer':['material','context','retention-matrices','camera-controls','budget-shadow','requests-demand','animation-budget'],
 'submit-controller':['validation-actors','model-bindings'],'submit-model':['model-plan','skin-list'],
 'submit-pool':['admission','batch-plan','storage','deformation-submit','gather','certificate-submit']}
def stats(values):
    values=sorted(values)
    return dict(n=len(values),meanMs=statistics.mean(values),p95Ms=values[math.ceil(len(values)*.95)-1],maxMs=max(values))if values else dict(n=0)
def analyze(raw,seal):
    assert raw['status']=='PASS'and raw['exit']==dict(code=0,signal=None)and not raw.get('forcedCleanup')
    census=raw['runningProcesses']['processes'];assert all(r['status']=='MEASURED'for r in census)
    assert len({(r['pid'],r['birth'])for r in census})==len(census)and raw['retirement']==dict(checked=len(census),alive=[])
    assert raw['measurement']['drawCallbacks']==4200 and len(raw['negativeControls'])==12
    assert seal['status']=='SEALED'and seal['browserTrace']==seal['gpuQueries']=='NOT_ENABLED'
    scalar=seal['scalar'];rows=scalar['rows']
    assert scalar['status']=='CAPTURED'and scalar['frames']==256 and scalar['overflow']==0 and len(rows)<=scalar['capacity']==16384
    assert all(math.isfinite(r[1])for r in rows)and all(a[1]<=b[1]for a,b in zip(rows,rows[1:]))
    by=collections.defaultdict(list)
    for i,r in enumerate(rows):by[r[2]].append((i,r))
    owners=[]
    for identity,events in by.items():
        for kind in ['task','raf']:
            a=[(i,r)for i,r in events if r[0]==kind+'-start'];b=[(i,r)for i,r in events if r[0]==kind+'-end']
            if not a and not b:continue
            assert len(a)==len(b)==1 and a[0][0]<b[0][0]
            queued=[r for i,r in events if r[0]==kind+'-queue'];assert len(queued)<=1
            delay=queued[0][3]if queued else None
            if kind=='task':assert delay in(0,4)
            owners.append(dict(id=identity,kind=kind,delay=delay,start=a[0][0],end=b[0][0],at=a[0][1][1]))
    assert sum(o['kind']=='raf'for o in owners)==256
    samples=[];unpartitioned=[]
    for index,fence in enumerate(rows):
        if fence[0]!='fence-submit'or fence[3]!=0:continue
        os=[o for o in owners if o['start']<index<o['end']];assert len(os)==1
        owner=os[0];inside=[(i,r)for i,r in enumerate(rows)if owner['start']<i<index]
        if not any(r[0]in GROUPS for i,r in inside):
            unpartitioned.append(dict(fence=fence[2],owner=owner['id'],reason='no-new-synchronous-plan-in-owner'));continue
        groups={}
        for kind,names in GROUPS.items():
            ids={r[2]for i,r in inside if r[0]==kind};assert len(ids)==1,(kind,ids)
            events=[(i,r)for i,r in inside if r[0]==kind]
            assert [r[3]for i,r in events]==list(range(len(names)+1)),kind
            groups[kind]=events
        ordered=[(owner['start'],owner['at'],'owner-prefix')]
        for kind,names in GROUPS.items():
            events=groups[kind]
            for j,(i,r)in enumerate(events):ordered.append((i,r[1],kind+'/'+(names[j]if j<len(names)else 'handoff')))
        ordered.append((index,fence[1],'end'))
        assert all(a[0]<b[0]and a[1]<=b[1]for a,b in zip(ordered,ordered[1:]))
        durations={a[2]:b[1]-a[1]for a,b in zip(ordered,ordered[1:])}
        total=fence[1]-owner['at'];assert abs(sum(durations.values())-total)<.000001
        samples.append(dict(fence=fence[2],owner=owner['id'],kind=owner['kind'],delay=owner['delay'],totalMs=total,durations=durations))
    assert samples
    metrics={name:stats(r['durations'][name]for r in samples)for name in samples[0]['durations']}
    return dict(status='EXACT_PRE_FENCE_SYNCHRONOUS_WALL_PARTITION',qualification='NOT_RUN',samples=samples,
        unpartitionedFences=unpartitioned,metrics=metrics,total=stats(r['totalMs']for r in samples),
        ownerCounts=dict(collections.Counter(r['kind']+':'+str(r['delay'])for r in samples)),normalRetirements=len(census),
        interpretation='Samecallback walltime includes synchronousGL/driver waits and possibleGC; notpureCPU. No timingthreshold,performancequalification ornewinputmeasurement. Handoffandprefix retained,allintervals sumtoactualownerstart-to-fence.')
if __name__=='__main__':
    path=Path(sys.argv[1]).resolve();folder=path.parent
    read=lambda p:json.loads(p.read_text(encoding='utf-8-sig'))
    raw=read(folder/'result.json');seal=read(path);report=analyze(raw,seal);controls=[]
    for name in ['missing-stage','duplicate-stage','wrong-stage-order','foreign-stage-owner','missing-owner-end','reversed-clock','overflow','wrong-census']:
        x=copy.deepcopy(raw);p=copy.deepcopy(seal);rows=p['scalar']['rows']
        at=next(i for i,r in enumerate(rows)if r[0]=='submit-pool'and r[3]==3)
        if name=='missing-stage':rows.pop(at)
        if name=='duplicate-stage':rows.insert(at,copy.deepcopy(rows[at]))
        if name=='wrong-stage-order':rows[at][3]=99
        if name=='foreign-stage-owner':rows[at][2]=-1
        if name=='missing-owner-end':rows.remove(next(r for r in rows if r[0]in('task-end','raf-end')and r[2]==report['samples'][0]['owner']))
        if name=='reversed-clock':rows[1][1]=rows[0][1]-1
        if name=='overflow':p['scalar']['overflow']=1
        if name=='wrong-census':x['retirement']['checked']-=1
        try:analyze(x,p)
        except AssertionError:controls.append(name)
        else:raise AssertionError(name)
    report['negativeControls']=controls
    report['hashes']={str(p.resolve()):hashlib.sha256(p.read_bytes()).hexdigest()for p in [path,folder/'result.json',Path(__file__),Path('docs/development/contracts/N08-ANIMATION-SUBMIT-STAGES.json')]}
    out=folder/'animation-submit-stages-analysis.json';out.write_text(json.dumps(report,indent=2)+'\n',encoding='utf-8')
    print(json.dumps({k:v for k,v in report.items()if k not in('samples','hashes')}))
