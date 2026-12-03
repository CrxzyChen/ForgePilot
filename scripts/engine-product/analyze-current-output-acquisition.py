"""Validate bounded, disjoint acquisition CPU stages; never call yields GPU time."""
import copy, hashlib, json, math, pathlib, statistics, sys

def read(p): return json.loads(pathlib.Path(p).read_text(encoding='utf8'))
def sha(p): return hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
def stats(xs):
    xs=sorted(xs)
    return dict(samples=len(xs),mean=statistics.mean(xs),p95=xs[math.ceil(.95*len(xs))-1],maximum=xs[-1]) if xs else dict(samples=0)
def finite(x): return isinstance(x,(int,float)) and not isinstance(x,bool) and math.isfinite(x) and x>=0
def validate(raw):
    assert raw['status']=='PASS' and raw['retirement']==dict(checked=13,alive=[])
    assert len(raw['draws']['frames'])==4200 and raw['draws']['failedDraws']==0 and len(raw['negativeControls'])==12
    p=raw['measurement']['profile'];assert (p['preset'],p['objects'],p['warmup'],p['measured'],p['total'])==('mixed',1198,600,3600,4200)
    h=raw['rendererHardware'];assert h['unmaskedRenderer'] and h['attributes']['preserveDrawingBuffer'] and not h['attributes']['desynchronized']
    phase=raw['mainGpuPhases'];assert phase['start']==raw['mainGpuPhaseStart'] and 600<=phase['start']['frames']<4200
    g=phase['retirement'];assert g['created']>0 and g['created']==g['deleted'] and g['pending']==0 and not g['active'] and g['disposed']
    a=phase['acquisition'];assert a['scope']=='LAST128_ACQUISITIONS_CPU_SCOPES_EXCLUDING_GENERATOR_YIELD_WAIT_NOT_FULL_FRAME'
    assert a['begun']==a['evicted']+len(a['rows'])+len(a['active']) and len(a['rows'])==128 and a['failed']==0
    ids=[r['id'] for r in a['rows']];assert ids==sorted(set(ids)) and ids[0]>=1 and ids[-1]<=a['begun']
    assert not a['active']
    allowed={'request_admission','planning','resource_setup','deformation_submit','gather_submit','certificate_submit','certificate_read','fallback_validate','publish_cleanup','reuse_leases','yield_overhead'}
    for r in a['rows']:
        assert r['completed'] is True and isinstance(r['reused'],bool) and isinstance(r['requests'],int) and r['requests']>=0
        assert set(r['phases'])<=allowed and all(finite(v) for v in r['phases'].values())
        assert all(finite(r[k]) for k in ('activeMs','waitMs','elapsedMs'))
        assert abs(sum(r['phases'].values())-r['activeMs'])<.001 and abs(r['elapsedMs']-r['activeMs']-r['waitMs'])<.001
        if r['reused']: assert r['waitMs']==0 and set(r['phases'])=={'request_admission','planning','reuse_leases'}
        else: assert {'request_admission','planning','resource_setup','deformation_submit','gather_submit','certificate_submit','certificate_read','fallback_validate','publish_cleanup'}<=set(r['phases'])
    return a

raw_path=pathlib.Path(sys.argv[1]).resolve();gate_path=pathlib.Path(sys.argv[2]).resolve();raw=read(raw_path);gate=read(gate_path)
assert gate['status']=='PASS' and not gate['failures'] and not gate['skips'] and not gate['changedInputs']
assert len(gate['cases'])==1 and gate['cases'][0]['status']=='PASS' and gate['artifactHashes'][str(raw_path)]==sha(raw_path)
a=validate(raw);negative=[]
for name,edit in [
    ('count-loss',lambda r:r['mainGpuPhases']['acquisition'].__setitem__('begun',0)),
    ('duplicate-id',lambda r:r['mainGpuPhases']['acquisition']['rows'][1].__setitem__('id',r['mainGpuPhases']['acquisition']['rows'][0]['id'])),
    ('negative-phase',lambda r:r['mainGpuPhases']['acquisition']['rows'][0]['phases'].__setitem__('planning',-1)),
    ('hidden-yield-wait',lambda r:r['mainGpuPhases']['acquisition']['rows'][0].__setitem__('elapsedMs',100000)),
    ('unknown-phase',lambda r:r['mainGpuPhases']['acquisition']['rows'][0]['phases'].__setitem__('invented',0)),
    ('short-window',lambda r:r['draws']['frames'].pop()),
    ('query-leak',lambda r:r['mainGpuPhases']['retirement'].__setitem__('pending',1)),
    ('unsafe-presenter',lambda r:r['rendererHardware']['attributes'].__setitem__('desynchronized',True)),
]:
    trial=copy.deepcopy(raw);edit(trial)
    try: validate(trial)
    except AssertionError: negative.append(name)
    else: raise AssertionError(name)
groups={}
for name,reused in [('newOutput',False),('reusedOutput',True)]:
    rows=[r for r in a['rows'] if r['reused']==reused]
    groups[name]=dict(rows=len(rows),emptyRequests=sum(r['requests']==0 for r in rows),requests=stats([r['requests'] for r in rows]),active=stats([r['activeMs'] for r in rows]),wait=stats([r['waitMs'] for r in rows]),phases={k:stats([r['phases'].get(k,0) for r in rows]) for k in sorted({k for r in rows for k in r['phases']})})
contract=pathlib.Path('docs/development/contracts/N08-CURRENT-OUTPUT-ACQUISITION-STAGES.json').resolve()
record=dict(identity='n08-current-output-acquisition-analysis/1',status='DISJOINT_ACQUISITION_STAGES_VALIDATED',qualification='NOT_RUN',counts={k:a[k] for k in ('begun','evicted','failed','active')},groups=groups,fullWindow=raw['measurement'],hardware=raw['rendererHardware'],gpuRetirement=raw['mainGpuPhases']['retirement'],negativeControls=negative,originalClockNegativeControls=raw['negativeControls'],retirement=raw['retirement'],limitations=['Last128completed acquisitions are a terminal sample, not the full4200callback cohort. Earlier completions are explicitly evicted.','Active stage wall time includes JavaScript, driver, GC or preemption inside the scope; it is not a native self CPU or GPU timer.','Yield wait includes queueing and fence progress; it is not exclusively GPU work.','Diagnostic clocks add overhead; no ordinary input or physical flicker qualification.'],hashes={str(p):sha(p) for p in [raw_path,gate_path,contract,pathlib.Path(__file__).resolve(),raw_path.parent/'main-gpu-phases.json']})
out=raw_path.parent/'output-acquisition-analysis.json'
with out.open('x',encoding='utf8') as f: json.dump(record,f,indent=2);f.write('\n')
print(json.dumps(dict(path=str(out),groups=groups,negativeControls=len(negative))))
