"""Review raw GPU/driver attribution and ordinary acceptance without a 60 Hz claim."""
import bisect
from collections import Counter
import csv
import hashlib
import json
import math
from pathlib import Path
import sys
import traceback

root=Path(__file__).resolve().parents[2]
base,before,after,mixed,ui,tests=map(lambda p:Path(p).resolve(),sys.argv[1:7])
confirmation=list(map(lambda p:Path(p).resolve(),sys.argv[7:9]))
architecture=Path(sys.argv[9]).resolve()
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
evidence=[]
def bound(p):
    evidence.append(dict(path=str(p),sha256=sha(p)));return read(p)
def stats(v):
    v=sorted(v);assert v and all(math.isfinite(x) and x>=0 for x in v)
    return dict(count=len(v),sum=sum(v),p50=v[math.ceil(len(v)*.5)-1],p95=v[math.ceil(len(v)*.95)-1],p99=v[math.ceil(len(v)*.99)-1],max=v[-1])
def gpu_sample(s,period):
    b=s['breakdown'];p=list(map(int,b['raw']))
    assert len(p)==5 and all(x<=y for x,y in zip(p,p[1:]))
    assert str(p[0])==s['rawStart'] and str(p[-1])==s['rawEnd']
    values=[b[k] for k in ['clearMs','meshesMs','overlaysMs','resolveStoreMs']]
    assert all(math.isfinite(x) and x>=0 for x in values)
    assert math.isfinite(period) and period>0
    assert all(abs(value-(end-start)*period/1e6)<1e-7 for value,start,end in zip(values,p,p[1:]))
    assert abs(sum(values)-s['renderPassMs'])<1e-7
def counter_trace(t):
    assert t['status']=='MEASURED' and t['omitted']==0 and t['name']=='render'
    for r in t['rows']:
        assert 0<=r['startNs']<=r['endNs']
        assert r['cpuStart'] is not None and r['cpuEnd'] is not None
        assert len(r['cpuStart'])==len(r['cpuEnd'])==2
        assert all(b>=a>=0 for a,b in zip(r['cpuStart'],r['cpuEnd']))
def reject(fn,value,label):
    try:fn(value)
    except (AssertionError,KeyError,TypeError,ValueError):report['negativeControls'].append(label)
    else:raise AssertionError('INVALID_EVIDENCE_ACCEPTED:'+label)
def measured(path,label):
    d=bound(path);assert d['status']=='MEASURED_NOT_QUALIFIED' and d['exit']==0
    assert sha(d['build'])==d['buildSha256'];b=bound(d['build']);assert b['status']=='BUILT_NOT_RUN'
    assert sha(b['executable'])==b['executableSha256']
    for p,h in b['sourceHashes'].items():assert sha(Path(d['sourceArchive'])/Path(p).relative_to(root))==h,p
    for p,h in {**b['halSourceHashes'],**b['isolatedHashes']}.items():assert sha(p)==h,p
    for a in d['artifacts']:assert sha(a['path'])==a['sha256']
    assert sha(path.parent/'method.py')==d['method']['sha256']
    raw=read(path.parent/'stdout.txt')['gpuFrameTimings'];samples=raw['samples']
    assert raw['status']=='MEASURED' and raw['omittedSubmissions']==0 and len(samples)==4200 and not raw['scopeErrors']
    assert all(s['presentSubmitted'] for s in samples)
    for s in samples:gpu_sample(s,raw['timestampPeriodNs'])
    rawtrace=[json.loads(l) for l in (path.parent/'stderr.txt').read_text(encoding='utf8').splitlines() if l.startswith('{')]
    traces=[t for t in rawtrace if t.get('kind')=='gpu-submit-thread-counters/1' and t['name']=='render'];assert len(traces)==1
    t=traces[0];counter_trace(t)
    rows=sorted(t['rows'],key=lambda r:r['startNs']);starts=[r['startNs'] for r in rows]
    frames=[r for r in rows if r['stage']=='render.frame'];fstarts=[r['startNs'] for r in frames]
    presents=[r for r in rows if r['stage']=='driver.vkQueuePresentKHR'];assert len(presents)==4200
    assert sha(d['frames']['path'])==d['frames']['sha256'];joined=bound(d['frames']['path']);assert len(joined)==3600
    seen=set();formal=[];cpu={}
    for n,(p,s) in enumerate(zip(presents,samples)):
        i=bisect.bisect_right(fstarts,p['startNs'])-1;assert i>=0;f=frames[i]
        assert f['startNs']<=p['startNs']<=p['endNs']<=f['endNs'] and f['tick']==s['observation']['tick']
        assert f['startNs'] not in seen;seen.add(f['startNs'])
        if n<600:continue
        j=joined[n-600];assert j['presentation']==n+1 and j['tick']==f['tick'] and j['gpuMs']==s['renderPassMs'] and j['gpuPhases']==s['breakdown']
        phases={}
        inside=[r for r in rows[bisect.bisect_left(starts,f['startNs']):bisect.bisect_right(starts,f['endNs'])] if r['endNs']<=f['endNs']]
        prepare=[r for r in inside if r['stage']=='render.prepare-command'];acquire=[r for r in inside if r['stage']=='render.acquire']
        assert len(prepare)==len(acquire)==1
        if d['acquireOrder']=='EARLY_ISOLATED_CONTROL':assert acquire[0]['endNs']<=prepare[0]['startNs']
        else:assert prepare[0]['endNs']<=acquire[0]['startNs']
        for r in inside:
            v=dict(wallMs=(r['endNs']-r['startNs'])/1e6,cpuAccountingMs=(r['cpuEnd'][0]-r['cpuStart'][0])/1e4,cycles=r['cpuEnd'][1]-r['cpuStart'][1])
            phases.setdefault(r['stage'],[]).append(v);cpu.setdefault(r['stage'],[]).append(v)
        assert phases==j['cpu'];formal.append(s)
    gpu={k:stats([s['breakdown'][k] for s in formal]) for k in ['clearMs','meshesMs','overlaysMs','resolveStoreMs']}
    gpu['totalMs']=stats([s['renderPassMs'] for s in formal]);assert gpu==d['gpu']
    cpu={k:{field:stats([s[field] for s in values]) for field in ['wallMs','cpuAccountingMs','cycles']} for k,values in cpu.items()}
    assert cpu==d['cpu']
    assert all(k in cpu for k in ['render.prepare-command','hal.acquire-complete','driver.vkWaitForAcquireFence','driver.vkCreateImageView'])
    for mutation in ['reversed','missing-marker','wrong-total','wrong-phase','nonfinite']:
        bad=json.loads(json.dumps(samples[600]))
        if mutation=='reversed':bad['breakdown']['raw'][2]='0'
        if mutation=='missing-marker':bad['breakdown']['raw'].pop()
        if mutation=='wrong-total':bad['renderPassMs']+=1
        if mutation=='wrong-phase':bad['breakdown']['meshesMs']+=0.001;bad['breakdown']['clearMs']-=0.001
        if mutation=='nonfinite':bad['breakdown']['meshesMs']=float('nan')
        reject(lambda s:gpu_sample(s,raw['timestampPeriodNs']),bad,label+':'+mutation)
    for mutation in ['truncated','missing-counter','decreasing-counter']:
        bad=dict(t,rows=[dict(t['rows'][0])])
        if mutation=='truncated':bad['omitted']=1
        if mutation=='missing-counter':bad['rows'][0]['cpuEnd']=None
        if mutation=='decreasing-counter':bad['rows'][0]['cpuEnd']=[-1,-1]
        reject(counter_trace,bad,label+':'+mutation)
    telemetry=list(csv.reader((path.parent/'gpu.csv').read_text(encoding='utf8').splitlines()));assert len(telemetry)>=100
    clocks=Counter((r[2].strip(),r[4].strip()) for r in telemetry)
    return dict(source=str(path),gpu=gpu,cpu=cpu,telemetryWholeRun=[dict(pstate=p,memoryMHz=m,samples=n) for (p,m),n in clocks.items()],
        gpuTails=d['gpuTails'][:5],cpuTails=d['cpuTails'][:5],packageSha256=d['packageSha256'],acquireOrder=d['acquireOrder']),b

report=dict(identity='gpu-submit-attribution-acceptance/1',status='RUNNING',negativeControls=[],evidence=evidence)
try:
    comparisons={};bindings={}
    for label,p in [('before',before),('after',after)]:comparisons[label],bindings[label]=measured(p,label)
    assert comparisons['before']['packageSha256']==comparisons['after']['packageSha256']
    assert bindings['before']['executableSha256']==bindings['after']['executableSha256']
    assert comparisons['before']['acquireOrder']=='EARLY_ISOLATED_CONTROL' and comparisons['after']['acquireOrder']=='SOURCE_DEFAULT'
    assert len(confirmation)==2,'MISSING_FIXED_ABBA_CONFIRMATION'
    for label,p,original in zip(['after-second','before-second'],confirmation,['after','before']):
        comparisons[label],b=measured(p,label)
        assert b['executableSha256']==bindings[original]['executableSha256']
        assert comparisons[label]['packageSha256']==comparisons[original]['packageSha256']
        assert comparisons[label]['acquireOrder']==comparisons[original]['acquireOrder']
    decision=bound(root/'artifacts/engine-product/N08/gpu-submit-diagnosis-6kd451so/attachment-decision.json')
    assert decision['decision']=='REJECTED_REVERTED'
    for run in decision['runs']:assert sha(run['path'])==run['sha256']
    ordinary=bound(base/'render-owner-acceptance.json');assert ordinary['status']=='PASS_ORDINARY_RENDER_OWNER_NOT_FULL_QUALIFICATION'
    guard=bound(architecture);assert guard['status']=='PASS' and len(guard['cases'])==4
    assert all(c['status']=='PASS' for c in guard['cases']) and not guard['failures'] and not guard['skips']
    binding=bound(base/'after/build-binding.json')
    for p,h in binding['sourceHashes'].items():assert sha(p)==h,p
    render_source=(root/'crates/player/src/native_render_service.rs').read_text(encoding='utf8')
    assert 'N08_EARLY_ACQUIRE' not in render_source
    assert render_source.index('scope("render.prepare-command")')<render_source.index('scope("render.acquire")')
    native=bound(base/'after/window/stdout.txt')
    assert all('breakdown' not in s for s in native['gpuFrameTimings']['samples'])
    trace=[json.loads(l) for l in (base/'after/window/stderr.txt').read_text(encoding='utf8').splitlines() if l.startswith('{')]
    assert not any(t.get('kind') in ['gpu-submit-thread-counters/1','render-publication-timeline/1'] for t in trace)
    work=next(t['details']['renderService'] for t in trace if t.get('stage')=='window-loop-ended')
    presents=[t for t in trace if t.get('stage')=='present-submitted'];assert len(presents)==4200
    ordinary_tails=[]
    for row in sorted([r for r in work['samples'] if r['presentation'] is not None and r['presentation']>600],key=lambda r:r['executionMs'],reverse=True)[:10]:
        index=row['presentation']-1;gpu=native['gpuFrameTimings']['samples'][index]
        assert gpu['observation']['tick']==row['tick']==presents[index]['tick']
        ordinary_tails.append(dict(**row,gpuMainPassMs=gpu['renderPassMs'],presentGapMs=(presents[index]['atMicros']-presents[index-1]['atMicros'])/1000,
            attribution='UNASSIGNED_ORDINARY_TRACE_HAS_NO_DRIVER_SPANS'))
    for p,h in bindings['after']['sourceHashes'].items():
        if p in binding['sourceHashes']:assert binding['sourceHashes'][p]==h,p
    test=bound(tests);assert test['status']=='PASS_ACTUAL_GPU_AND_PROBE_TESTS'
    assert not test['failures'] and not test['skips'] and len(test['cases'])==3
    assert any(c['name']=='multisample_resize_capture_and_mixed_pipelines' for c in test['cases'])
    for c in test['cases']:assert c['passed']==1 and c['failed']==c['ignored']==c['exit']==0 and sha(c['log'])==c['sha256']
    for p,h in test['sourceHashes'].items():assert sha(p)==h,p
    for p,h in test['isolatedTestHashes'].items():assert sha(p)==h,p
    patch=test['testOnlyPatch'];assert sha(patch['source'])==patch['sourceSha256'] and sha(patch['path'])==patch['sha256']
    source=Path(patch['source']).read_text(encoding='utf8')
    assert source.count(patch['before'])==1 and source.index(patch['before'])>source.index('#[cfg(test)]')
    assert Path(patch['path']).read_text(encoding='utf8')==source.replace(patch['before'],patch['after'])
    loops={}
    for label,path in [('mixed',mixed),('ui',ui)]:
        d=bound(path);assert d['status']=='MEASURED_NOT_QUALIFIED' and d['exit']==0 and Path(d['build']).resolve()==base/'after/build-binding.json'
        for p,h in d['hashes'].items():assert sha(p)==h,p
        assert sha(d['trace']['path'])==d['trace']['sha256']
        assert all(k in d['stages'] for k in ['ui.layout-install','ui.validation-and-patches','commit.state-install','commit.validation'])
        if label=='ui':assert d['uiJourney']['status']=='PASS' and not d['uiJourney']['failures'] and len(d['uiJourney']['actions'])==20
        loops[label]=dict(callbacks=d['callbacks'],dispatch=d['dispatchLatency'],longCallbacks=d['longCallbacks'])
    baseline=bound(root/'artifacts/engine-product/N08/gpu-submit-diagnosis-6kd451so/baseline.json')
    for item in baseline['references']:assert sha(root/item['path'])==item['sha256']
    clock=bound(root/'artifacts/engine-product/N08/gpu-submit-diagnosis-6kd451so/clock-pair.json');assert clock['status']=='MEASURED_NOT_QUALIFIED'
    assert clock['order']==[r['label'] for r in clock['runs']]==['before','current','current','before']
    clock_work=[]
    for run in clock['runs']:
        assert run['status']=='MEASURED' and run['exit']==0 and run['gpu']['count']==3600
        assert run['packageSha256']==comparisons['before']['packageSha256']
        for artifact in run['artifacts']:assert sha(artifact['path'])==artifact['sha256']
        raw=read(next(a['path'] for a in run['artifacts'] if Path(a['path']).name=='stdout.txt'))
        controller=raw['controllerWindowConstruction'];p=controller['presentation'];w=p['work']
        assert p['outputs']==128 and not p['forcedFullReference'] and w['hotVertexUploads']==0
        assert w['partDeformations']==134400 and w['publications']==1050 and controller['passes']['shadowSubmissions']==537600
        clock_work.append(dict(label=run['label'],passes=controller['passes'],drawFrames=controller['drawFrames'],work=w))
    report.update(status='PASS_MEASURED_GPU_ATTRIBUTION_ORDINARY_NOT_FULL_QUALIFICATION',comparison=comparisons,
        eventLoop=loops,frames=ordinary['frames'],inputs=ordinary['inputs'],render=ordinary['render'],rust=ordinary['rust'],
        ordinaryPlayerTails=ordinary_tails,
        build=str(base/'after/build-binding.json'),executableSha256=binding['executableSha256'],qualification=ordinary['qualification'],
        listening='OWNER_DEFERRED',architecture=str(architecture),
        previousFailureBaseline=baseline,clockComparison=clock,clockWorkload=clock_work,rejectedAttachmentExperiment=decision,
        limitations=['GPU timestamps include GPU preemption and marker perturbation; intervals are not guaranteed uninterrupted execution.',
            'Thread accounting is quantized. Raw cycles are not converted to milliseconds. Driver wall spans include descheduling.',
            'Clock samples describe the whole run and are not per-frame clock normalization or proof of a unique regression cause.',
            'The prior 68.7346 ms tail remains unresolved when not reproduced; no claim to separate kernel driver blocking from OS runnable wait.',
            'Ordinary observations are presentation submissions, not physical scanout. Full matrix and sustained qualification remain pending.'])
except Exception as error:report.update(status='FAIL',error=str(error),traceback=traceback.format_exc())
finally:
    evidence.append(dict(path=str(Path(__file__).resolve()),sha256=sha(__file__)))
    out=base/'gpu-submit-acceptance.json';assert not out.exists();out.write_text(json.dumps(report,indent=2)+'\n',encoding='utf8')
    print(json.dumps(dict(path=str(out),status=report['status'],error=report.get('error'),negativeControls=len(report['negativeControls']))),flush=True)
if report['status']=='FAIL':sys.exit(1)
