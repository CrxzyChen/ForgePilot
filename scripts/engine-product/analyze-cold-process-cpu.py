"""Report cumulative process CPU with explicit frozen-tree and time-boundary limits."""
import hashlib
import json
import math
import pathlib

folder=pathlib.Path('artifacts/engine-product/N08/studio-engine-profile-prepared-LkoGMW/capture-RbyAOz').resolve()
gate_path=pathlib.Path('artifacts/engine-functional/N08/cold-process-cpu/run-w96gPd/result.json').resolve()
read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
def sha(p):
    with open(p,'rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
gate,raw,cpu,request=read(gate_path),read(folder/'result.json'),read(folder/'process-cpu.json'),read(folder/'cpu-request.json')
assert gate['status']==raw['status']=='FAIL' and len(gate['failures'])==len(gate['cases'])==1
assert gate['skips']==gate['changedInputs']==[]
assert raw['warmupRuntime']==dict(tick=15,status='paused')
assert raw['cpuSamplerExit']==raw['cleanupExit']==dict(code=0,signal=None)
assert not raw.get('cpuSamplerFailure') and not raw.get('forcedCleanup')
identities={r['pid']:r['birth'] for r in request['processes']}
def validate(c):
    assert c['version']=='n08-owned-process-cpu/1' and c['status']=='COMPLETE' and c['errors']==[]
    assert c['maxSamples']==4000 and c['maxDurationMs']==45000 and c['requestedIntervalMs']==10
    assert {h['pid']:h['birth'] for h in c['headers']}==identities
    assert len(c['headers'])==len(identities) and 1<len(c['rows'])<=4000
    previous=None
    for i,row in enumerate(c['rows']):
        assert row['ordinal']==i and int(row['endNs'])>=int(row['startNs'])>=0
        values={r[0]:r[1:] for r in row['values']}
        assert len(values)==len(row['values'])==len(identities) and set(values)==set(identities)
        assert all(len(v)==2 and all(isinstance(n,(int,float)) and math.isfinite(n) and n>=0 for n in v) for v in values.values())
        if previous:
            assert int(row['startNs'])>=int(previous['endNs'])
            old={r[0]:r[1:] for r in previous['values']}
            assert all(all(a>=b for a,b in zip(values[pid],old[pid])) for pid in values)
        previous=row
validate(cpu)
controls=dict(foreign_birth=lambda c:c['headers'][0].update(birth=0),missing_pid=lambda c:c['rows'][0]['values'].pop(),
              negative_cpu=lambda c:c['rows'][0]['values'][0].__setitem__(1,-1),nonfinite=lambda c:c['rows'][0]['values'][0].__setitem__(1,float('nan')),
              reversed_clock=lambda c:c['rows'][0].update(endNs='0'),backward_cpu=lambda c:c['rows'][-1]['values'][1].__setitem__(1,0))
for mutate in controls.values():
    bad=json.loads(json.dumps(cpu));mutate(bad)
    try:validate(bad)
    except AssertionError:pass
    else:raise AssertionError('negative accepted')
first,last=cpu['rows'][0],cpu['rows'][-1]
before={r[0]:r[1:] for r in first['values']};after={r[0]:r[1:] for r in last['values']}
processes=[dict(**h,userMs=(after[h['pid']][0]-before[h['pid']][0])*1000,systemMs=(after[h['pid']][1]-before[h['pid']][1])*1000,
                cpuMs=(sum(after[h['pid']])-sum(before[h['pid']]))*1000) for h in cpu['headers']]
native=raw['cpuProcesses']['nativeIdentities'];assert len(native)==1 and '--host-schedule' not in native[0]['args']
assert identities[native[0]['pid']]==native[0]['birth']
native_cpu=next(r for r in processes if r['pid']==native[0]['pid'])
lines=[json.loads(s) for s in (folder/'native-compound-cost.jsonl').read_text().splitlines()]
handlers=[r for r in lines if r['phase']=='compound'];frames=[r for r in lines if r['phase']=='frame']
assert len(lines)==30 and len(handlers)==len(frames)==15
for i,(h,f) in enumerate(zip(handlers,frames),1):
    for r in [h,f]:assert r['version']=='native-compound-cost-trace/1' and r['tick']==i and r['sequence']==i-1
    assert h['committed_ticks']==1 and not h['gameplay_failed'] and not h['presentation_failed'] and f['cost']['response_ok']
    assert all(math.isfinite(h[k]) and h[k]>=0 for k in ['advance_pose_wall_ms','step_wall_ms','encode_wall_ms','handler_wall_ms'])
totals={k:sum(h[k] for h in handlers[1:]) for k in ['advance_pose_wall_ms','step_wall_ms','encode_wall_ms','handler_wall_ms']}
hashes={}
for p,h in {**gate['hashes'],**gate['artifactHashes']}.items():assert sha(p)==h,p;hashes[p]=h
for p in [__file__,gate_path,folder/'result.json',folder/'process-cpu.json',folder/'cpu-request.json',folder/'cpu-ready.json',folder/'cpu-stop.json',folder/'native-compound-cost.jsonl','docs/development/contracts/N08-COLD-PROCESS-CPU.json']:
    hashes[str(p)]=sha(p)
result=dict(identity='n08-cold-process-cpu-analysis/1',status='BOUNDED_PROCESS_CPU_MEASURED_NOT_QUALIFIED',qualification='NOT_RUN',samples=len(cpu['rows']),frozenProcessCount=len(processes),
    wallMs=(int(last['endNs'])-int(first['startNs']))/1e6,maxReadBracketMs=max((int(r['endNs'])-int(r['startNs']))/1e6 for r in cpu['rows']),processes=processes,
    native=dict(identity=native[0],cpu=native_cpu,traceTicks=[2,15],nativeWallTotals=totals),overload=raw['failedRuntime']['hostScheduleOverload'],negativeControls=list(controls),hashes=hashes,
    limitations=['Frozen11process tree was captured before continuous resume. Later-created scheduler/other processes are not included; summed CPU is not total application CPU.',
      'Process CPU is OS-quantized and process-wide, with observed15.625ms increments. Read brackets differ across processes. Paused start/end margins and observer cost remain included.',
      '140.625ms native process CPU and165.693ms native handler wall have different boundaries; their difference is not an exact scheduler-wait measure. This does not establish unique CPU frequency, cache or scheduler causes.',
      'Electron processes are identified by PID/name only here; no renderer/GPU CPU attribution is claimed without role metadata.',
      'Native trace contains15pairs, below64cap;14continuous handler totals excludeTick1. Window fails atTick15; neither600warmup nor15second qualification succeeded.'])
output=folder/'process-cpu-analysis.json'
with output.open('x',encoding='utf8') as f:json.dump(result,f,ensure_ascii=False,indent=2)
print(json.dumps({k:v for k,v in result.items() if k in ['status','samples','frozenProcessCount','wallMs','maxReadBracketMs','native','overload','negativeControls']},ensure_ascii=True))
