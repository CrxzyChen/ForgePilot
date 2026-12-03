"""Resolve demand and output phases on complete, identity-bound fresh candidates."""
from pathlib import Path
import collections,json,hashlib,math,statistics,sys,copy
path=Path(sys.argv[1]).resolve()
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
raw=read(path);probe=read(path.parent/'preparation-work.json');assert raw['preparationWork']==probe
def stats(v):
    v=sorted(v);assert v
    return dict(samples=len(v),mean=statistics.mean(v),p95=v[math.ceil(.95*len(v))-1],maximum=v[-1])
def analyze(r):
    assert r['status']=='PASS'and r['exit']==dict(code=0,signal=None)and not r.get('forcedCleanup')
    assert r['retirement']==dict(checked=13,alive=[])and len(r['negativeControls'])==12
    assert r['preparationStart']['frames']>=600
    p=r['preparationWork'];assert p['status']=='CAPTURED'and p['frames']==256 and p['overflow']==0
    rows=p['rows'];assert rows and len(rows)<=16384
    assert all(math.isfinite(row[1])for row in rows)and all(a[1]<=b[1]for a,b in zip(rows,rows[1:]))
    grouped=collections.defaultdict(list)
    for i,row in enumerate(rows):grouped[row[2]].append((i,row))
    owners=[]
    for identity,events in grouped.items():
        for kind in ['raf','task']:
            a=[(i,x)for i,x in events if x[0]==kind+'-start'];b=[(i,x)for i,x in events if x[0]==kind+'-end']
            if not a and not b:continue
            assert len(a)==len(b)==1 and a[0][0]<b[0][0]
            owners.append((a[0][0],b[0][0],identity,kind))
    assert sum(o[3]=='raf'for o in owners)==256
    samples=[]
    demand_names=['demand-enter','demand-admission','demand-palette','demand-bounds','demand-visibility']
    pool_names=['output-start','pool-enter','pool-admission','pool-budget','pool-setup','pool-deformation','pool-gather','pool-certificate']
    for i,row in enumerate(rows):
        if row[0]!='fence-submit'or row[3]!=0:continue
        matches=[o for o in owners if o[0]<i<o[1]];assert len(matches)==1
        a,b,owner,kind=matches[0]
        def select(names):
            selected=[]
            for name in names:
                hits=[(j,x)for j,x in enumerate(rows)if a<j<i and x[0]==name]
                assert len(hits)==1,(name,len(hits),owner)
                selected.append(hits[0])
            assert [j for j,x in selected]==sorted(j for j,x in selected)
            return [x for j,x in selected]
        demand=select(demand_names);pool=select(pool_names)
        assert len({x[2]for x in demand})==1 and len({x[2]for x in pool[1:]})==1
        demand_costs={name:right[1]-left[1]for name,left,right in zip(['admission','palette','bounds','visibility'],demand,demand[1:])}
        pool_costs={name:right[1]-left[1]for name,left,right in zip(
            ['wrapper','admission','budget','setup','deformation','gather','certificate','fence'],pool,pool[1:]+[row])}
        assert all(v>=0 for v in [*demand_costs.values(),*pool_costs.values()])
        assert abs(sum(pool_costs.values())-(row[1]-pool[0][1]))<1e-6
        samples.append(dict(owner=owner,kind=kind,fence=row[2],demandId=demand[0][2],poolId=pool[1][2],
                            demand=demand_costs,output=pool_costs))
    assert samples and len(samples)==sum(x[0]=='fence-submit'and x[3]==0 for x in rows)
    return dict(samples=samples,
                demand={k:stats([s['demand'][k]for s in samples])for k in samples[0]['demand']},
                output={k:stats([s['output'][k]for s in samples])for k in samples[0]['output']})
summary=analyze(raw);negative=[]
def duplicate(r):
    rows=r['preparationWork']['rows'];i=next(i for i,x in enumerate(rows)if x[0]=='pool-admission'and x[2]==summary['samples'][0]['poolId'])
    rows.insert(i,copy.deepcopy(rows[i]))
for name,edit in [
    ('overflow',lambda r:r['preparationWork'].__setitem__('overflow',1)),
    ('missing-certificate',lambda r:r['preparationWork']['rows'].remove(next(x for x in r['preparationWork']['rows']if x[0]=='pool-certificate'))),
    ('duplicate-pool-admission',duplicate),
    ('foreign-demand',lambda r:next(x for x in r['preparationWork']['rows']if x[0]=='demand-bounds'and x[2]==summary['samples'][0]['demandId']).__setitem__(2,-1)),
    ('foreign-pool',lambda r:next(x for x in r['preparationWork']['rows']if x[0]=='pool-deformation').__setitem__(2,-1)),
    ('nonfinite-clock',lambda r:r['preparationWork']['rows'][0].__setitem__(1,float('nan'))),
    ('unretired-process',lambda r:r['retirement']['alive'].append(1)),
]:
    broken=copy.deepcopy(raw);edit(broken)
    try:analyze(broken)
    except AssertionError:negative.append(name)
    else:raise AssertionError(name)
out=path.parent/'preparation-details-analysis.json'
result=dict(identity='n08-preparation-details-analysis/1',status='FRESH_OUTPUT_AND_DEMAND_PHASES_VERIFIED',qualification='NOT_RUN',
    summary=summary,negativeControls=negative,originalNegativeControls=raw['negativeControls'],
    limitations=['One instrumented window; phase walltime includes scheduling/driver costs, not isolated CPU or GPU execution.',
                 'Fresh certificate-eligible output candidates only; held transactions and certificate fallback are not represented by these phase means.',
                 'Prior window host-overload failure remains. This pass does not complete sustained/full-frame/input qualification.'],
    hashes={str(p):sha(p)for p in [path,path.parent/'preparation-work.json',Path(__file__).resolve()]})
with out.open('x',encoding='utf-8')as f:json.dump(result,f,indent=2)
print(json.dumps(dict(path=str(out),samples=len(summary['samples']),demand=summary['demand'],output=summary['output'],negativeControls=negative)))
