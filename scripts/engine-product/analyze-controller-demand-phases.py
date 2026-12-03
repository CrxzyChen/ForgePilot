"""Conserve coarse pre-submission intervals and preserve original queue checks."""
import copy
import hashlib
import json
import math
import pathlib
import shutil
import subprocess
import sys
import tempfile

root=pathlib.Path.cwd();path=pathlib.Path(sys.argv[1]).resolve()
read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
raw=read(path);contract=root/'docs/development/contracts/N08-CONTROLLER-DEMAND-PHASES.json';spec=read(contract)
def sha(p):
    with pathlib.Path(p).open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def stats(v):
    v=sorted(v);return dict(samples=len(v),mean=sum(v)/len(v),p50=v[math.ceil(len(v)*.5)-1],p95=v[math.ceil(len(v)*.95)-1],maximum=v[-1]) if v else None
def analyze(r):
    trace=r['presentationInputTrace'];ev=trace['rows']
    assert r['status']=='PASS' and trace['overflow']==0 and 0<len(ev)<=32768
    assert all(len(e)==5 and all(isinstance(x,(int,float)) and math.isfinite(x) for x in e) and 1<=e[0]<=37 for e in ev)
    assert all(a[1]<=b[1] for a,b in zip(ev,ev[1:]))
    active=None;records=[];incomplete=[];seen=set()
    for i,e in enumerate(ev):
        k,t,ident,tick,_=e
        if k==11:
            assert active is None
            active=dict(tick=tick,start=t,markers=[],fences=0)
        elif 22<=k<=37:
            if active is None:
                assert not seen
                incomplete.append(dict(reason='initial-marker-without-start',event=e))
            else:active['markers'].append(e)
        elif k==1 and tick==0:
            assert ident not in seen;seen.add(ident)
            if active is None:
                incomplete.append(dict(reason='initial-fence-without-start',event=e));continue
            active['fences']+=1
            if active['fences']>1:
                incomplete.append(dict(reason='subsequent-fence-no-new-preparation',event=e));continue
            markers=[e for e in active['markers'] if e[0]<=33]
            assert [v[0] for v in markers]==list(range(22,34))
            times=[active['start']]+[v[1] for v in markers]+[t]
            assert all(a<=b for a,b in zip(times,times[1:]))
            phases=dict(zip(spec['stageNames'],[b-a for a,b in zip(times,times[1:])]))
            assert len(phases)==13 and abs(sum(phases.values())-(t-active['start']))<.00001
            nested=[e for e in active['markers'] if e[0] in (24,34,35,36,37,25)]
            assert [e[0] for e in nested]==[24,34,35,36,37,25]
            demand=dict(zip(spec['demandStageNames'],[b[1]-a[1] for a,b in zip(nested,nested[1:])]))
            assert all(v>=0 for v in demand.values()) and abs(sum(demand.values())-phases['controller-demand-palette-bounds'])<.00001
            records.append(dict(fence=ident,tick=active['tick'],start=active['start'],submitted=t,totalMs=t-active['start'],phases=phases,demand=demand))
        elif k==14:
            if active is not None:
                assert active['tick']==tick
                active=None
    assert records
    if active is not None:incomplete.append(dict(reason='terminal-candidate',tick=active['tick'],fences=active['fences']))
    return records,incomplete

records,incomplete=analyze(raw);negative=[]
first=records[0]
def marker(r,k):return next(e for e in r['presentationInputTrace']['rows'] if e[0]==k and first['start']<=e[1]<=first['submitted'])
for name,mutate in (
    ('missing-demand-phase',lambda r:r['presentationInputTrace']['rows'].remove(marker(r,35))),
    ('wrong-demand-phase',lambda r:marker(r,35).__setitem__(0,34)),
    ('missing-phase',lambda r:r['presentationInputTrace']['rows'].remove(marker(r,27))),
    ('wrong-phase-order',lambda r:marker(r,27).__setitem__(0,28)),
    ('unknown-phase',lambda r:marker(r,27).__setitem__(0,38)),
    ('reversed-clock',lambda r:marker(r,27).__setitem__(1,-1)),
    ('nonfinite-clock',lambda r:marker(r,27).__setitem__(1,float('nan'))),
    ('overflow',lambda r:r['presentationInputTrace'].__setitem__('overflow',1)),
):
    bad=copy.deepcopy(raw);mutate(bad)
    try:analyze(bad)
    except AssertionError:negative.append(name)
    else:raise AssertionError(name)

projection_dir=pathlib.Path(tempfile.mkdtemp(prefix='presubmit-original-projection-',dir=path.parent))
projected=copy.deepcopy(raw);projected['presentationInputTrace']['rows']=[e for e in raw['presentationInputTrace']['rows'] if e[0]<=21]
projected['diagnosticTraceProjection']=dict(source=str(path),sha256=sha(path),removedKinds=list(range(22,38)))
projection=projection_dir/'result.json';projection.write_text(json.dumps(projected)+'\n',encoding='utf8')
shutil.copyfile(path.parent/'ledger.json',projection_dir/'ledger.json')
for name,args in (
    ('queue',['node','scripts/engine-product/controller-demand-phases.mjs','analyze',str(projection)]),
    ('input',['python','-X','utf8','scripts/engine-product/validate-current-queue-input.py',str(projection)]),
    ('alignment',['python','-X','utf8','scripts/engine-product/analyze-controller-raf-alignment.py',str(projection)]),
):
    run=subprocess.run(args,capture_output=True,text=True,encoding='utf8',timeout=90)
    (projection_dir/(name+'-process.json')).write_text(json.dumps(dict(args=args,exit=run.returncode,stdout=run.stdout,stderr=run.stderr))+'\n',encoding='utf8')
    assert run.returncode==0,(name,run.stderr)
queue=read(projection_dir/'current-presentation-queue-analysis.json');inp=read(projection_dir/'current-queue-input-validation.json');alignment=read(projection_dir/'controller-raf-alignment.json')
assert len(queue['negativeControls'])==6 and len(queue['queueNegativeControls'])==8 and len(inp['negativeControls'])==5 and len(alignment['negativeControls'])==6
matched={r['id']:r for r in alignment['records']};assert len(matched)==len(records)
for r in records:
    a=matched[r['fence']];assert a['candidateTick']==r['tick'] and abs(a['candidateToSubmitMs']-r['totalMs'])<.00001
    r.update(callback=a['callback'],requestedDelayMs=a['requestedDelayMs'],statusAtNextRaf=a['statusAtNextRaf'])
groups={}
for key in ['all']+sorted({str((r['callback'],r['requestedDelayMs'])) for r in records}):
    rows=records if key=='all' else [r for r in records if str((r['callback'],r['requestedDelayMs']))==key]
    groups[key]=dict(totalMs=stats([r['totalMs'] for r in rows]),phases={name:stats([r['phases'][name] for r in rows]) for name in spec['stageNames']},demand={name:stats([r['demand'][name] for r in rows]) for name in spec['demandStageNames']})
hashes={}
for p in [path,contract,pathlib.Path(__file__).resolve(),path.parent.parent/'prepared.json',*projection_dir.iterdir()]:
    if not p.is_file():continue
    hashes[str(p)]=sha(p)
    if p.suffix=='.json':
        r=read(p)
        for key in ('hashes','sourceHashes','artifactHashes','projectHashes'):
            for file,h in r.get(key,{}).items():
                assert sha(file)==h,file;hashes[str(pathlib.Path(file).resolve())]=h
result=dict(identity='n08-controller-demand-phases-analysis/1',status='COARSE_SUBMISSION_PHASES_CONSERVED',qualification='NOT_RUN',rows=len(raw['presentationInputTrace']['rows']),candidates=len(records),groups=groups,records=records,incomplete=incomplete,
    negativeControls=negative,originalControls=dict(input=5,causal=6,schedules=8,alignment=6),input=inp['upperBoundMs'],inputBudget=inp['budget'],projection=str(projection),
    limitations=['Coarse phase walls include native API waiting, GC, preemption and observer overhead. They are not CPU self time or exact GPU execution. Per-phase P95 values cannot be added.',
      'Only initial controller submissions with all12markers are measured; missing initial/trailing or subsequent-fence boundaries remain explicit. Ordinary budgets are not qualified by an instrumented build.'],hashes=hashes)
out=path.parent/'controller-demand-phases-analysis.json'
with out.open('x',encoding='utf8') as f:json.dump(result,f,indent=2);f.write('\n')
print(json.dumps({k:v for k,v in result.items() if k not in ('records','hashes')}))
