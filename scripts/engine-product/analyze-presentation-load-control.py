"""Analyze both orders without turning a diagnostic collection PASS into qualification."""
import copy
import hashlib
import json
import math
import pathlib
import statistics
import tempfile

root=pathlib.Path.cwd()
read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
def sha(p):
    with open(p,'rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
prepared=root/'artifacts/engine-product/N08/studio-engine-profile-prepared-Oz3eoW/prepared.json'
sources=[('run-r2Xdr2','GVjIsJ','draw'),('run-iWy9Dk','j5MxEZ','suppress'),
         ('run-AqXlbb','SMUeWa','suppress'),('run-5RhFUE','EhzbaC','draw')]
def validate(raw,rows,timeline,receipt):
    assert raw['status']=='PASS' and raw['qualification']=='NOT_RUN'
    assert raw['exit']==dict(code=0,signal=None) and not raw.get('forcedCleanup')
    assert raw['retirement']==dict(checked=13,alive=[]) and raw['sourcePreserved']
    control=raw['control'];mode=raw['mode'];assert mode in ['draw','suppress']
    assert control['suppress']==(mode=='suppress')
    assert all(isinstance(control[k],int) and 0<=control[k]<=1000000 for k in ['drawn','blocked','prepared','blockedPrepare'])
    if mode=='suppress':
        assert control['drawn']==control['prepared']==0 and control['blocked']>0
        assert raw['canvas']['renderTick']==str(raw['initial']['tick'])
    else:assert control['drawn']>0 and control['blocked']==0
    outcome=raw['runtimeOutcome'];last=outcome['tick'];assert raw['finalRuntime']['tick']==last
    assert raw['finalRuntime']['status']=='paused'
    if outcome['overload']:
        assert outcome['status']=='paused' and outcome['overload']['tick']==last
        assert outcome['overload']['initialDebtNs']>100000000
    else:assert outcome['status']=='running' and last>=64
    ledger=raw['ledger']['report'];clock=ledger['completionClock']
    assert raw['ledger']['finalCount']==1 and ledger['afterTick']==last
    assert ledger['status']==clock['status']=='COMPLETE' and ledger['omitted']==clock['omitted']==0
    assert ledger['failure'] is None and clock['failure'] is None and ledger['closed']
    assert len(ledger['commits'])==len(clock['commits'])==last
    previous=0
    for i,(a,b) in enumerate(zip(ledger['commits'],clock['commits']),1):
        assert a['tick']==b['tick']==i and math.isfinite(a['simulationMs']) and a['simulationMs']>=0
        now=int(b['completedAtNs']);assert previous<=now<=2**64-1;previous=now
    count=min(last,64)
    handlers=[r for r in rows if r['phase']=='compound'];frames=[r for r in rows if r['phase']=='frame']
    assert len(rows)==count*2 and len(handlers)==len(frames)==count
    for i,(h,f) in enumerate(zip(handlers,frames),1):
        for r in [h,f]:assert r['version']=='native-compound-cost-trace/1' and r['tick']==i and r['sequence']==i-1
        assert h['committed_ticks']==1 and not h['gameplay_failed'] and not h['presentation_failed'] and f['cost']['response_ok']
        assert all(math.isfinite(h[k]) and h[k]>=0 for k in ['advance_pose_wall_ms','step_wall_ms','encode_wall_ms','handler_wall_ms'])
        assert all(math.isfinite(f['cost'][k]) and f['cost'][k]>=0 for k in ['frame_prepare_wall_ms','frame_release_wall_ms','pipe_flush_wall_ms'])
    assert receipt['maxBytes']==65536 and receipt['maxRecords']==128 and 0<receipt['bytes']<=65536
    assert timeline['version']=='n08-schedule-timeline/1' and timeline['capacity']==4096
    assert timeline['frozenAtOverload']==bool(outcome['overload']) and timeline['overwritten']==0
    assert len(timeline['rows'])==timeline['seen']<=4096
    for i,r in enumerate(timeline['rows']):
        assert len(r)==6 and r[0]==i and str(r[1]) in timeline['kinds']
        assert all(isinstance(n,(int,float)) and math.isfinite(n) for n in r)
        assert 0<=r[2]<=r[3]
    return handlers,frames

inputs=[];runs=[];paths=[]
for gate_id,capture,mode in sources:
    gate_path=root/f'artifacts/engine-functional/N08/presentation-load-control/{gate_id}/result.json'
    gate=read(gate_path);assert gate['status']=='PASS' and len(gate['cases'])==1
    assert gate['cases'][0]['status']=='PASS' and gate['failures']==gate['skips']==gate['changedInputs']==[]
    folder=prepared.parent/('capture-'+capture);raw_path=folder/'result.json';raw=read(raw_path)
    assert raw['mode']==mode and pathlib.Path(gate['cases'][0]['details']['raw'])==raw_path
    native_path=folder/'native-compound-cost.jsonl'
    rows=[json.loads(s) for s in native_path.read_text(encoding='utf8').splitlines()]
    timeline=read(folder/'schedule-timeline.json');receipt=read(folder/'native-compound-cost-receipt.json')
    assert native_path.stat().st_size==receipt['bytes']
    handlers,frames=validate(raw,rows,timeline,receipt)
    inputs.append((raw,rows,timeline,receipt));paths.extend([gate_path,raw_path,native_path,folder/'schedule-timeline.json',folder/'native-compound-cost-receipt.json'])
    runs.append(dict(gate=str(gate_path),raw=str(raw_path),mode=mode,outcome=raw['runtimeOutcome'],control=raw['control'],
                     nativePairs=len(handlers),stageRows=len(timeline['rows']),retiredOwners=13))
last=min(min(x[0]['runtimeOutcome']['tick'],64) for x in inputs);assert last==19
for run,(raw,rows,timeline,receipt) in zip(runs,inputs):
    h=[r for r in rows if r['phase']=='compound' and 2<=r['tick']<=last];assert len(h)==last-1
    run['nativeMatchedMs']={k:dict(median=statistics.median(r[k] for r in h),minimum=min(r[k] for r in h),maximum=max(r[k] for r in h))
                            for k in ['advance_pose_wall_ms','step_wall_ms','encode_wall_ms','handler_wall_ms']}
    worker={}
    for kind in [10,11,12]:
        samples=[r for r in timeline['rows'] if r[1]==kind and 2<=r[4]<=last]
        assert sorted(r[4] for r in samples)==list(range(2,last+1))
        worker[timeline['kinds'][str(kind)]]=statistics.median(r[3]-r[2] for r in samples)
    run['workerMatchedMedianMs']=worker
    clock=raw['ledger']['report']['completionClock']['commits']
    gaps=[(int(clock[i]['completedAtNs'])-int(clock[i-1]['completedAtNs']))/1e6 for i in range(2,last)]
    run['continuousGapsMs']=dict(intervals=len(gaps),median=statistics.median(gaps),maximum=max(gaps))

negative=[]
mutations=[('mode-conflict',0,lambda x:x[0].update(mode='suppress')),
           ('suppression-drew',1,lambda x:x[0]['control'].update(drawn=1)),
           ('ledger-omission',0,lambda x:x[0]['ledger']['report'].update(omitted=1)),
           ('native-missing-frame',0,lambda x:x[1].pop()),
           ('native-wrong-tick',0,lambda x:x[1][0].update(tick=999)),
           ('stage-overwritten',0,lambda x:x[2].update(overwritten=1)),
           ('native-nonfinite',0,lambda x:x[1][0].update(handler_wall_ms=float('nan')))]
for name,index,mutate in mutations:
    bad=copy.deepcopy(inputs[index]);mutate(bad)
    try:validate(*bad)
    except AssertionError:negative.append(name)
    else:raise AssertionError('negative accepted:'+name)
paths.extend([prepared,__file__,'docs/development/contracts/N08-PRESENTATION-LOAD-CONTROL.json'])
result=dict(identity='n08-presentation-load-control-analysis/1',status='ORDER_CONTROLLED_VARIABILITY_OBSERVED',qualification='NOT_RUN',
            matchedNativeTicks=[2,last],medianDefinition='Arithmetic midpoint of the two central ordered samples for even counts.',runs=runs,negativeControls=negative,
            conclusion='The first draw run overloaded with slow native work, but the reverse-order draw run had native timing comparable to both suppressed runs and reached the target. These observations do not establish viewport work as the unique cause of the native timing gap.',
            limitations=['Four fresh processes, one fixed source-bound build and fixture; only two runs per mode, not randomized statistical qualification.',
              'Target64 uses200ms bounded observation polling; actual final ticks19/77/77/66 are retained. Native trace caps at64 while full ledgers retain all commits.',
              'Suppress deliberately leavesTick1 visible. No600warmup/15second/frame/input acceptance. Diagnostic PASS refers to bounded collection and normal13-owner retirement only.',
              'Same project/seed/runtime flags do not prove all Tick result equality. State hashes are null and no new authoritative deep comparison is claimed.',
              'Native/Worker costs are wall durations and may overlap; no exact CPU, cross-clock subtraction, processor-placement or power-state attribution.'],
            hashes={str(p):sha(p) for p in paths})
out=pathlib.Path(tempfile.mkdtemp(prefix='presentation-load-analysis-',dir=root/'artifacts/engine-product/N08'))/'result.json'
out.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(out),runs=runs,negativeControls=negative),ensure_ascii=True))
