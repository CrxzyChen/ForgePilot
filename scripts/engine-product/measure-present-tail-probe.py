"""Actual isolated GPU intervals and CPU/driver spans; no qualification claims."""
import bisect
import hashlib
import json
import math
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time

root=Path(__file__).resolve().parents[2];probe=Path(sys.argv[1]).resolve()
archived='--archived' in sys.argv[2:]
early='--early-acquire' in sys.argv[2:]
detailed='--main-gpu-only' not in sys.argv[2:]
consume_busy='--consume-busy-slot' in sys.argv[2:]
hold_credit='--hold-render-credit' in sys.argv[2:]
REASONS=['Executive','FreePage','PageIn','PoolAllocation','DelayExecution','Suspended','UserRequest','WrExecutive','WrFreePage','WrPageIn','WrPoolAllocation','WrDelayExecution','WrSuspended','WrUserRequest','WrEventPair','WrQueue','WrLpcReceive','WrLpcReply','WrVirtualMemory','WrPageOut','WrRendezvous','WrKeyedEvent','WrTerminated','WrProcessInSwap','WrCpuRateControl','WrCalloutStack','WrKernel','WrResource','WrPushLock','WrMutex','WrQuantumEnd','WrDispatchInt','WrPreempted','WrYieldExecution','WrFastMutex','WrGuardedMutex','WrRundown','WrAlertByThreadId','WrDeferredPreempt','WrPhysicalFault']
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
method=read(probe/'method.json');assert method['status']=='BUILT_NOT_RUN'
out=Path(tempfile.mkdtemp(prefix='measurement-',dir=probe));state=out/'result.json'
package=read(root/'artifacts/engine-product/N08/host-services-verification-ih1tuq8b/after/baseline.json')['package']['path']
report=dict(identity='present-tail-probe-measurement/1',status='RUNNING',build=str(probe/'method.json'),buildSha256=sha(probe/'method.json'),
    method=dict(path=str(Path(__file__).resolve()),sha256=sha(__file__)),qualification='NOT_RUN_ISOLATED_DIAGNOSTIC',waitReasonReference='https://learn.microsoft.com/en-us/dotnet/api/microsoft.windows.eventtracing.cpu.kernelwaitreason?view=trace-processor-dotnet-1.0',package=package,packageSha256=sha(package))
(out/'method.py').write_bytes(Path(__file__).read_bytes())
def save():state.write_text(json.dumps(report,indent=2)+'\n',encoding='utf8')
def stats(v):
    v=sorted(v);assert v and all(math.isfinite(x) and x>=0 for x in v)
    return dict(count=len(v),sum=sum(v),p50=v[math.ceil(len(v)*.5)-1],p95=v[math.ceil(len(v)*.95)-1],p99=v[math.ceil(len(v)*.99)-1],max=v[-1])
try:
    archive=probe/'source-archive'
    def verify_sources():
        for p,h in method['sourceHashes'].items():assert sha(archive/Path(p).relative_to(root) if archived else p)==h,p
        for p,h in {**method['halSourceHashes'],**method['isolatedHashes']}.items():assert sha(p)==h,p
    verify_sources()
    assert sha(method['executable'])==method['executableSha256']
    archive.mkdir(exist_ok=True)
    for p,h in method['sourceHashes'].items():
        target=archive/Path(p).relative_to(root)
        if not target.exists():
            assert not archived,'MISSING_ARCHIVED_SOURCE'
            target.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(p,target)
        assert sha(target)==h,p
    report['sourceArchive']=str(archive)
    report['sourceValidation']='PRESERVED_ARCHIVE' if archived else 'CURRENT_AND_ARCHIVED'
    report['busySlotMode']='CONSUME_OLD_CONTROL' if consume_busy else 'RETAIN_DUE_SLOT'
    report['controlledCreditHold']=hold_credit
    report['gpuMode']='INSIDE_PASS_AND_ENCODER_MARKERS' if detailed else 'ORIGINAL_MAIN_PASS_ONLY'
    report['acquireOrder']='EARLY_ISOLATED_CONTROL' if early else 'SOURCE_DEFAULT'
    command=[method['executable'],'--package',package,'--native-window-input-trace','--profile-frames','4200'];report['command']=command
    telemetry=['nvidia-smi','--query-gpu=timestamp,name,pstate,clocks.gr,clocks.mem,temperature.gpu,power.draw,utilization.gpu,utilization.memory','--format=csv,noheader,nounits','-lms','500']
    report['telemetryCommand']=telemetry;save();print(json.dumps(dict(out=str(out),status='MEASURING')),flush=True)
    with (out/'gpu.csv').open('xb') as gf,(out/'gpu.stderr').open('xb') as ge:
        monitor=subprocess.Popen(telemetry,cwd=root,stdout=gf,stderr=ge,creationflags=subprocess.CREATE_NO_WINDOW)
        try:
            report['startUnixNs']=str(time.time_ns())
            with (out/'stdout.txt').open('xb') as so,(out/'stderr.txt').open('xb') as se:
                r=subprocess.run(command,cwd=root,stdout=so,stderr=se,timeout=180,creationflags=subprocess.CREATE_NO_WINDOW,
                    env={**os.environ,'N08_GPU_SUBMIT_CPU':'1','N08_CONSUME_BUSY_SLOT':'1' if consume_busy else '0','N08_HOLD_RENDER_CREDIT':'1' if hold_credit else '0','N08_GPU_PASS_BREAKDOWN':'1' if detailed else '0','AI_GAME_PLAYER_RENDER_TIMELINE':'1','N08_EARLY_ACQUIRE':'1' if early else '0'})
            report['exit']=r.returncode;report['endUnixNs']=str(time.time_ns());assert monitor.poll() is None
        finally:
            if monitor.poll() is None:monitor.terminate()
            monitor.wait(timeout=10)
    assert r.returncode==0,'PROBE_FAILED'
    stdout=[json.loads(l) for l in (out/'stdout.txt').read_text(encoding='utf8').splitlines() if l.startswith('{')]
    assert len(stdout)==1 and stdout[0]['ok']
    gpu=stdout[0]['gpuFrameTimings'];assert gpu['status']=='MEASURED' and len(gpu['samples'])==4200 and gpu['omittedSubmissions']==0
    stderr=[json.loads(l) for l in (out/'stderr.txt').read_text(encoding='utf8').splitlines() if l.startswith('{')]
    traces=[d for d in stderr if d.get('kind')=='gpu-submit-thread-counters/1']
    assert traces and all(d['status']=='MEASURED' and d['omitted']==0 for d in traces)
    render=next(d for d in traces if d['name']=='render');rows=render['rows'];stages={}
    dispatch=render['dispatchReads'];assert render['disableResult']==0 and render['enableError'] is None
    assert all(r['error'] is None and r['data'] is not None and r['startNs']<=r['endNs'] for r in dispatch)
    assert all(a['endNs']<=b['startNs'] and a['data'][0]<=b['data'][0] and a['data'][2]<=b['data'][2] for a,b in zip(dispatch,dispatch[1:]))
    timelines=[d for d in stderr if d.get('kind')=='render-publication-timeline/1']
    assert timelines and all(t['status']=='MEASURED' and t['omitted']==0 for t in timelines)
    points=sorted([r for t in timelines for r in t['rows']],key=lambda r:r['startNs'])
    presented=[r for r in points if r['stage']=='render.presented'];admitted=[r for r in points if r['stage']=='window.render-admit']
    presents=[d for d in stderr if d.get('stage')=='present-submitted']
    work=next(d for d in stderr if d.get('stage')=='window-loop-ended')['details']['renderService']
    assert not work['samplesTruncated'];work={r['presentation']:r for r in work['samples'] if r['presentation'] is not None}
    assert len(presents)==len(presented)==4200 and len(work)==4200
    admit_starts=[p['startNs'] for p in admitted]
    def phase(row):
        lo,hi=row['dispatchStart'],row['dispatchEnd'];assert 0<=lo<hi<len(dispatch)
        reasons=0
        for d in dispatch[lo+1:hi+1]:reasons|=d['data'][1]
        return dict(wallMs=(row['endNs']-row['startNs'])/1e6,
            cpuAccountingMs=(row['cpuEnd'][0]-row['cpuStart'][0])/1e4,cycles=row['cpuEnd'][1]-row['cpuStart'][1],
            contextSwitches=dispatch[hi]['data'][0]-dispatch[lo]['data'][0],waitReasonBits=reasons,
            waitReasonIndices=[i for i in range(64) if reasons&(1<<i)],waitReasons=[REASONS[i] if i<len(REASONS) else 'UNKNOWN_'+str(i) for i in range(64) if reasons&(1<<i)],dispatchCycles=dispatch[hi]['data'][2]-dispatch[lo]['data'][2],
            startNs=row['startNs'],endNs=row['endNs'])
    for row in rows:
        assert row['endNs']>=row['startNs'] and row['cpuStart'] is not None and row['cpuEnd'] is not None
        assert all(b>=a for a,b in zip(row['cpuStart'],row['cpuEnd']))
        stages.setdefault(row['stage'],[]).append(row)
    for rs in stages.values():rs.sort(key=lambda r:r['startNs'])
    ordered_rows=sorted(rows,key=lambda r:r['startNs']);row_starts=[r['startNs'] for r in ordered_rows]
    frames=stages['render.frame'];starts=[f['startNs'] for f in frames];selected=[]
    for p in stages['driver.vkQueuePresentKHR']:
        i=bisect.bisect_right(starts,p['startNs'])-1;assert i>=0;f=frames[i]
        assert f['startNs']<=p['startNs']<=p['endNs']<=f['endNs'];selected.append(f)
    assert len(selected)==4200 and len({f['startNs'] for f in selected})==4200
    formal=[]
    assert len(selected)==len(presented)
    for ordinal,(f,g) in enumerate(zip(selected,gpu['samples'])):
        assert f['tick']==g['observation']['tick']==presents[ordinal]['tick']==presented[ordinal]['tick']==work[ordinal+1]['tick']
        assert f['startNs']<=presented[ordinal]['startNs']<=f['endNs']
        assert presents[ordinal]['details']['observation']==g['observation']
        if detailed:
            b=g['breakdown'];points=list(map(int,b['raw']));assert len(points)==5 and all(x<=y for x,y in zip(points,points[1:]))
            assert str(points[0])==g['rawStart'] and str(points[-1])==g['rawEnd']
            assert int(b['encoderStart'])<=points[0] and abs((points[0]-int(b['encoderStart']))*gpu['timestampPeriodNs']/1e6-b['prepassMs'])<1e-7
            keys=['clearMs','meshesMs','overlaysMs','resolveStoreMs'];assert abs(sum(b[k] for k in keys)-g['renderPassMs'])<1e-7
        else:
            assert 'breakdown' not in g
            b=None;keys=[]
        if ordinal<600:continue
        inside=[r for r in ordered_rows[bisect.bisect_left(row_starts,f['startNs']):bisect.bisect_right(row_starts,f['endNs'])]
                if r['endNs']<=f['endNs']]
        phases={}
        for row in inside:
            phases.setdefault(row['stage'],[]).append(phase(row))
        admission=admitted[bisect.bisect_right(admit_starts,f['startNs'])-1]
        assert admission['tick']==f['tick']
        prev=presented[ordinal-1]['startNs'];present=presented[ordinal]['startNs'];admit=admission['startNs'];begin=f['startNs']
        assert prev<=admit<=begin<=present
        intervals=dict(previousPresentToAdmissionMs=(admit-prev)/1e6,admissionToRenderMs=(begin-admit)/1e6,renderToPresentMs=(present-begin)/1e6)
        gap=(present-prev)/1e6;assert abs(sum(intervals.values())-gap)<1e-7
        formal.append(dict(presentation=ordinal+1,tick=f['tick'],gpuMs=g['renderPassMs'],gpuPhases=b,cpu=phases,
            previousGpuMs=gpu['samples'][ordinal-1]['renderPassMs'],gapMs=gap,intervals=intervals,work=work[ordinal+1],
            originalTraceGapMs=(presents[ordinal]['atMicros']-presents[ordinal-1]['atMicros'])/1000,
            admissionNs=admit,presentNs=present))
    assert len(formal)==3600
    report['gpu']={k:stats([f['gpuPhases'][k] for f in formal]) for k in keys}
    if detailed:report['gpu']['prepassMs']=stats([f['gpuPhases']['prepassMs'] for f in formal])
    report['gapMs']=stats([f['gapMs'] for f in formal])
    report['intervals']={k:stats([f['intervals'][k] for f in formal]) for k in formal[0]['intervals']}
    report['presentationTails']=sorted(formal,key=lambda f:f['gapMs'],reverse=True)[:20]
    report['dispatchReadOverheadMs']=stats([(r['endNs']-r['startNs'])/1e6 for r in dispatch])
    report['nativeRenderThreadId']=render['nativeThreadId']
    report['gpu']['totalMs']=stats([f['gpuMs'] for f in formal])
    report['cpu']={}
    for stage in stages:
        found=[s for f in formal for s in f['cpu'].get(stage,[])]
        if found:report['cpu'][stage]={k:stats([s[k] for s in found]) for k in ['wallMs','cpuAccountingMs','cycles','contextSwitches','dispatchCycles']}
    report['gpuTails']=sorted(formal,key=lambda f:f['gpuMs'],reverse=True)[:15]
    report['cpuTails']=sorted(formal,key=lambda f:max(s['wallMs'] for k,v in f['cpu'].items() if k in ['render.acquire','render.submit'] for s in v),reverse=True)[:15]
    (out/'frames.json').write_text(json.dumps(formal,indent=2)+'\n',encoding='utf8')
    report['frames']=dict(path=str(out/'frames.json'),sha256=sha(out/'frames.json'))
    report['trace']=dict(path=str(out/'stderr.txt'),sha256=sha(out/'stderr.txt'))
    report['artifacts']=[dict(path=str(out/n),sha256=sha(out/n)) for n in ['stdout.txt','stderr.txt','gpu.csv','gpu.stderr']]
    assert len((out/'gpu.csv').read_text(encoding='utf8').splitlines())>=100 and not (out/'gpu.stderr').read_bytes()
    verify_sources()
    report.update(status='MEASURED_NOT_QUALIFIED',limitations=[
        'GetThreadTimes is quantized; per-call accounting can exceed wall time. Raw cycles are not converted to milliseconds.',
        'Dispatch reads measure context-switch count and intervening wait-reason bits, not precise ready/blocked durations. Driver spans still include scheduling and interruptions.',
        'GPU prepass includes this encoder before main pass, excludes implicit writes and separate compute submissions. No GPU/CPU calibrated clock or GPU scheduling trace.',
        'GPU markers can perturb overlap. Hardware elapsed intervals include any GPU preemption; ordinary qualification uses the uninstrumented binary.'])
except Exception as error:report.update(status='FAIL',error=str(error))
finally:save();print(json.dumps(dict(path=str(state),status=report['status'],error=report.get('error'),gpu=report.get('gpu'))),flush=True)
if report['status']=='FAIL':sys.exit(1)
