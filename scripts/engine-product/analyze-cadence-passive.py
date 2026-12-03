"""Reuse exact fence classification on scalar-only callbacks; no synthetic trace."""
from pathlib import Path
import collections,copy,hashlib,importlib.util,json,math,statistics,sys
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8-sig'))
helper=Path('scripts/engine-product/analyze-cadence-fences.py').resolve()
spec=importlib.util.spec_from_file_location('fence_classifier',helper);module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
def stats(v):
    v=sorted(v);return dict(n=len(v),meanMs=statistics.mean(v),p95Ms=v[math.ceil(len(v)*.95)-1],maxMs=max(v))if v else dict(n=0)
def analyze(raw,seal):
    assert raw['status']=='PASS'and raw['exit']==dict(code=0,signal=None)and not raw.get('forcedCleanup')
    census=raw['runningProcesses']['processes'];assert all(r['status']=='MEASURED'for r in census)
    owners={(r['pid'],r['birth'])for r in census};assert len(owners)==len(census)and raw['retirement']==dict(checked=len(owners),alive=[])
    assert seal['status']=='SEALED'and seal['browserTrace']==seal['gpuQueries']=='NOT_ENABLED'
    s=seal['scalar'];assert s['status']=='CAPTURED'and s['frames']==256 and s['overflow']==0 and len(s['rows'])<=s['capacity']==16384
    rows=s['rows'];assert all(math.isfinite(r[1])for r in rows)and all(a[1]<=b[1]for a,b in zip(rows,rows[1:]))
    by=collections.defaultdict(list)
    for r in rows:by[r[2]].append(r)
    rafs=[];draws=[]
    for id,events in by.items():
        a=[r for r in events if r[0]=='raf-start'];b=[r for r in events if r[0]=='raf-end']
        if a or b:
            assert len(a)==len(b)==1 and a[0][1]<=b[0][1]
            rafs.append(dict(id=id,start=a[0][1],end=b[0][1]))
    rafs.sort(key=lambda r:r['start']);assert len(rafs)==256
    for id,events in by.items():
        a=[r for r in events if r[0]=='draw-begin'];b=[r for r in events if r[0]in ['draw-success','draw-pending','draw-failed']]
        if not a and not b:continue
        assert len(a)==len(b)==1 and b[0][0]!='draw-failed'and a[0][1]<=b[0][1]
        matching=[r for r in rafs if r['start']<=a[0][1]<=b[0][1]<=r['end']];assert len(matching)==1
        draws.append(dict(id=id,start=a[0][1],end=b[0][1],tick=b[0][3],result=b[0][0],reuse=b[0][4],raf=matching[0]['id']))
    draws.sort(key=lambda r:r['start']);assert len(draws)==256 and len({r['raf']for r in draws})==256
    counts=dict(collections.Counter(r['result']for r in draws))
    # Internal structure expected by the shared scalar fence classifier.
    # It does not inspect or fabricate browser spans/clock offsets.
    shape=dict(status='EXACT256RAF_WALL_SPAN_DIAGNOSTIC',rafs=rafs,draws=draws,summary=dict(drawResults=counts))
    fences=module.analyze(shape,seal)
    good=[r for r in draws if r['result']=='draw-success'];gaps=[]
    for a,b in zip(good,good[1:]):
        pending=[d for d in draws if a['start']<d['start']<b['start']and d['result']=='draw-pending']
        gaps.append(dict(ms=b['start']-a['start'],pending=len(pending)))
    long=[r for r in gaps if r['ms']>25]
    return dict(status='PASSIVE256RAF_EXACT_FENCE_CLASSIFICATION_NO_BROWSER_OR_GPU_QUERY',qualification='NOT_RUN',
        windowMs=s['marks'][1]['at']-s['marks'][0]['at'],rafCadence=stats(b['start']-a['start']for a,b in zip(rafs,rafs[1:])),drawResults=counts,
        successfulDrawGaps=stats(r['ms']for r in gaps),longGaps=len(long),longWithPending=sum(r['pending']>0 for r in long),
        fences=fences,normalRetirements=len(owners),scope='Current passive-only hooks, sameworkload; separatewindow frombrowsertrace/GPUqueries, notcontrolledABBA orcausalinterferenceproof.')
if __name__=='__main__':
    folder=Path(sys.argv[1]).resolve().parent;raw=read(folder/'result.json');seal=read(folder/'cadence-passive-result.json');r=analyze(raw,seal);controls=[]
    for name in ['missing-raf-end','duplicate-raf-start','missing-draw-end','reversed-clock','bad-fence-status','bad-fence-role','overflow','retirement-census']:
        p=copy.deepcopy(seal);x=copy.deepcopy(raw);rows=p['scalar']['rows']
        if name=='missing-raf-end':rows.remove(next(v for v in rows if v[0]=='raf-end'))
        if name=='duplicate-raf-start':
            at=next(i for i,v in enumerate(rows)if v[0]=='raf-start');rows.insert(at,copy.deepcopy(rows[at]))
        if name=='missing-draw-end':rows.remove(next(v for v in rows if v[0]=='draw-success'))
        if name=='reversed-clock':rows[1][1]=rows[0][1]-1
        if name=='bad-fence-status':next(v for v in rows if v[0]=='fence-poll-end')[3]=9
        if name=='bad-fence-role':next(v for v in rows if v[0]=='fence-submit')[3]=9
        if name=='overflow':p['scalar']['overflow']=1
        if name=='retirement-census':x['retirement']['checked']-=1
        try:analyze(x,p)
        except AssertionError:controls.append(name)
        else:raise AssertionError(name)
    r['negativeControls']=controls
    paths=[folder/'result.json',folder/'cadence-passive-result.json',helper,Path(__file__).resolve(),Path('docs/development/contracts/N08-CADENCE-PASSIVE.json').resolve()]
    r['hashes']={str(p):hashlib.sha256(p.read_bytes()).hexdigest()for p in paths}
    out=folder/'cadence-passive-analysis.json';out.write_text(json.dumps(r,indent=2)+'\n',encoding='utf-8')
    print(json.dumps({k:({a:b for a,b in v.items()if a!='pending'}if k=='fences'else v)for k,v in r.items()if k!='hashes'}))
