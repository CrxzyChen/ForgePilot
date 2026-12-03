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
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
method=read(probe/'method.json');assert method['status']=='BUILT_NOT_RUN'
out=Path(tempfile.mkdtemp(prefix='measurement-',dir=probe));state=out/'result.json'
package=read(root/'artifacts/engine-product/N08/host-services-verification-3mv7x9g4/after/baseline.json')['package']['path']
report=dict(identity='gpu-submit-probe-measurement/1',status='RUNNING',build=str(probe/'method.json'),buildSha256=sha(probe/'method.json'),
    method=dict(path=str(Path(__file__).resolve()),sha256=sha(__file__)),qualification='NOT_RUN_ISOLATED_DIAGNOSTIC',package=package,packageSha256=sha(package))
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
                    env={**os.environ,'N08_GPU_SUBMIT_CPU':'1','N08_GPU_PASS_BREAKDOWN':'1','AI_GAME_PLAYER_RENDER_TIMELINE':'1','N08_EARLY_ACQUIRE':'1' if early else '0'})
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
    for ordinal,(f,g) in enumerate(zip(selected,gpu['samples'])):
        assert f['tick']==g['observation']['tick']
        b=g['breakdown'];points=list(map(int,b['raw']));assert len(points)==5 and all(x<=y for x,y in zip(points,points[1:]))
        assert str(points[0])==g['rawStart'] and str(points[-1])==g['rawEnd']
        keys=['clearMs','meshesMs','overlaysMs','resolveStoreMs'];assert abs(sum(b[k] for k in keys)-g['renderPassMs'])<1e-7
        if ordinal<600:continue
        inside=[r for r in ordered_rows[bisect.bisect_left(row_starts,f['startNs']):bisect.bisect_right(row_starts,f['endNs'])]
                if r['endNs']<=f['endNs']]
        phases={}
        for row in inside:
            phases.setdefault(row['stage'],[]).append(dict(wallMs=(row['endNs']-row['startNs'])/1e6,
                cpuAccountingMs=(row['cpuEnd'][0]-row['cpuStart'][0])/1e4,cycles=row['cpuEnd'][1]-row['cpuStart'][1]))
        formal.append(dict(presentation=ordinal+1,tick=f['tick'],gpuMs=g['renderPassMs'],gpuPhases=b,cpu=phases))
    assert len(formal)==3600
    report['gpu']={k:stats([f['gpuPhases'][k] for f in formal]) for k in keys}
    report['gpu']['totalMs']=stats([f['gpuMs'] for f in formal])
    report['cpu']={}
    for stage in stages:
        found=[s for f in formal for s in f['cpu'].get(stage,[])]
        if found:report['cpu'][stage]={k:stats([s[k] for s in found]) for k in ['wallMs','cpuAccountingMs','cycles']}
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
        'Driver API wall spans include possible descheduling. This does not distinguish blocked from runnable-but-unscheduled time.',
        'GPU markers can perturb overlap. Hardware elapsed intervals include any GPU preemption; ordinary qualification uses the uninstrumented binary.'])
except Exception as error:report.update(status='FAIL',error=str(error))
finally:save();print(json.dumps(dict(path=str(state),status=report['status'],error=report.get('error'),gpu=report.get('gpu'))),flush=True)
if report['status']=='FAIL':sys.exit(1)
