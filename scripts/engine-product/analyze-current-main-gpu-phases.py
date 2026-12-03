"""Keep main-pass GPU, CPU phases, callback cadence and native commits distinct."""
import copy, hashlib, json, math, pathlib, statistics, sys

def read(p): return json.loads(pathlib.Path(p).read_text(encoding='utf8'))
def sha(p):
    with pathlib.Path(p).open('rb') as f: return hashlib.file_digest(f,'sha256').hexdigest()
def stats(values):
    a=sorted(values)
    return dict(samples=len(a),mean=statistics.mean(a),p50=statistics.median(a),p95=a[math.ceil(.95*len(a))-1],maximum=a[-1]) if a else dict(samples=0)
def finite(n): return isinstance(n,(float,int)) and not isinstance(n,bool) and math.isfinite(n)
def validate(raw):
    assert raw['status']=='PASS' and raw['retirement']==dict(checked=13,alive=[])
    assert len(raw['draws']['frames'])==4200 and raw['draws']['failedDraws']==0
    assert len(raw['negativeControls'])==12
    profile=raw['measurement']['profile'];assert (profile['preset'],profile['objects'],profile['warmup'],profile['measured'],profile['total'])==('mixed',1198,600,3600,4200)
    hardware=raw['rendererHardware'];assert hardware['attributes']['preserveDrawingBuffer'] and not hardware['attributes']['desynchronized']
    assert hardware['unmaskedRenderer'] and hardware['backing']==[1280,720] and hardware['dpi']==1
    p=raw['mainGpuPhases'];assert p['start']==raw['mainGpuPhaseStart'] and 600<=p['start']['frames']<4200 and p['stop']['at']>=p['start']['at']
    gpu=p['gpu'];retired=p['retirement'];assert not gpu['active'] and gpu['created']==gpu['deleted']+gpu['pending']
    assert retired==dict(created=gpu['created'],deleted=gpu['created'],pending=0,active=False,disposed=True)
    assert 0<len(gpu['samples'])<=4096 and len(gpu['samples'])==gpu['deleted']
    previous_tick=-1
    for i,row in enumerate(gpu['samples']):
        assert row['frame']==i+1 and isinstance(row['tick'],int) and row['tick']>=previous_tick
        assert isinstance(row['submissions'],int) and row['submissions']>=0
        assert finite(row['nanoseconds']) and row['nanoseconds']>=0 and row['milliseconds']==row['nanoseconds']/1e6
        previous_tick=row['tick']
    cpu=p['cpu'];assert 0<len(cpu)<=128
    for row in cpu:
        assert isinstance(row['tick'],int) and row['tick']>=0 and finite(row['elapsedMs']) and row['elapsedMs']>=0
        for group in ('phases','subcosts','work'): assert all(finite(v) and v>=0 for v in row[group].values())
        assert abs(sum(row['phases'].values())-row['elapsedMs'])<.001
    return p

raw_path=pathlib.Path(sys.argv[1]).resolve();gate_path=pathlib.Path(sys.argv[2]).resolve();raw=read(raw_path);gate=read(gate_path)
assert gate['status']=='PASS' and not gate['failures'] and not gate['skips'] and not gate['changedInputs']
assert len(gate['cases'])==1 and gate['cases'][0]['status']=='PASS'
assert gate['artifactHashes'][str(raw_path)]==sha(raw_path)
p=validate(raw);negative=[]
mutations=[
 ('negative-gpu',lambda x:x['mainGpuPhases']['gpu']['samples'][0].__setitem__('nanoseconds',-1)),
 ('wrong-gpu-unit',lambda x:x['mainGpuPhases']['gpu']['samples'][0].__setitem__('milliseconds',12345)),
 ('duplicate-query-frame',lambda x:x['mainGpuPhases']['gpu']['samples'][1].__setitem__('frame',1)),
 ('query-leak',lambda x:x['mainGpuPhases']['retirement'].__setitem__('deleted',0)),
 ('wrong-phase-conservation',lambda x:x['mainGpuPhases']['cpu'][0].__setitem__('elapsedMs',99999)),
 ('short-full-window',lambda x:x['draws']['frames'].pop()),
 ('wrong-start-cohort',lambda x:x['mainGpuPhases']['start'].__setitem__('frames',0)),
 ('false-retirement',lambda x:x['retirement'].__setitem__('alive',[1])),
]
for name,edit in mutations:
    x=copy.deepcopy(raw);edit(x)
    try: validate(x)
    except AssertionError: negative.append(name)
    else: raise AssertionError(name)
cpu=[r for r in p['cpu'] if not r['work'].get('retained_picture')]
groups={group:{k:stats([r[group].get(k,0) for r in cpu]) for k in set(k for r in cpu for k in r[group])} for group in ('phases','subcosts')}
frames=raw['draws']['frames'][600:];last_tick=frames[-1]['tick']
record=dict(identity='n08-current-main-gpu-phases-analysis/1',status='DISTINCT_GPU_CPU_CALLBACK_SCOPES_VALIDATED',qualification='NOT_RUN',
    hardware=raw['rendererHardware'],fullWindow=raw['measurement'],successfulCallbackRate=(len(frames)-1)*1000/(frames[-1]['drawStartMs']-frames[0]['drawStartMs']),
    phaseWindow=dict(start=p['start'],stop=p['stop'],scope='Started after warmup by original2second collector poll; continues through pause acknowledgement, beyond the capped4200callback sample window.'),
    mainGpu=stats([r['milliseconds'] for r in p['gpu']['samples']]),mainGpuWithSubmissions=stats([r['milliseconds'] for r in p['gpu']['samples'] if r['submissions']]),
    samplesAfterLastCallbackTick=sum(r['tick']>last_tick for r in p['gpu']['samples']),gpuRetirement=p['retirement'],cpu=dict(rows=len(p['cpu']),ordinary=len(cpu),elapsed=stats([r['elapsedMs'] for r in cpu]),**groups),
    negativeControls=negative,originalClockNegativeControls=raw['negativeControls'],retirement=raw['retirement'],
    limitations=['GPU query covers main3D commands only, excluding deformation/certificate, shadows, overlay/composition and browser/scanout; it is GPU elapsed range, not utilization or complete frame.',
    'CPU terminal128frames are a different cohort from all GPU samples and the4200callback window. Async waits are paused; subcosts overlap phases and must not be summed.',
    'Opt-in queries and phase clocks add overhead. This is not another unprofiled latency run or full N08 qualification. Physical whole-window flicker is not independently measured.',
    'Phase observer is polled after warmup and stopped after pause acknowledgement. Samples beyond the capped callback window remain included and explicitly counted; no favorable trimming.'],
    hashes={str(q):sha(q) for q in [raw_path,gate_path,raw_path.parent/'main-gpu-phases.json',pathlib.Path(__file__).resolve(),pathlib.Path('docs/development/contracts/N08-CURRENT-MAIN-GPU-PHASES.json').resolve()]})
out=raw_path.parent/'main-gpu-phases-analysis.json';assert not out.exists();out.write_text(json.dumps(record,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(path=str(out),mainGpu=record['mainGpuWithSubmissions'],cpu=record['cpu']['elapsed'],callbackRate=record['successfulCallbackRate'],overshoot=record['samplesAfterLastCallbackTick'],negativeControls=len(negative))))
