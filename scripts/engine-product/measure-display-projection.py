"""Fixed source-bound ABBA diagnostic; elapsed stages are not total CPU or photon latency."""
import hashlib,json,os,subprocess,sys,tempfile,math
from pathlib import Path
root=Path(__file__).resolve().parents[2]
after=Path(sys.argv[1]).resolve()
before=root/'artifacts/engine-product/N08/host-services-verification-au51y6dh/after'
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
out=Path(tempfile.mkdtemp(prefix='display-projection-measurement-',dir=root/'artifacts/engine-product/N08'))
package=read(after/'baseline.json')['package'];assert sha(package['path'])==package['sha256']
assert read(before/'baseline.json')['package']==package
report=dict(identity='display-projection-diagnostic/1',status='RUNNING',cases=[],fixture=package,
    scope='Four serial ordinary native windows, ABBA order,240 presentations each; same package/hardware. Explicit default-off Worker profiling. Warm Tick61..240 is fixed. Stage wall elapsed includes preemption, excludes queue time; stages across owners are not summed as CPU. This diagnostic is not input, stable60Hz or physical-pixel qualification.')
def save():(out/'result.json').write_text(json.dumps(report,indent=2),encoding='utf8')
def summary(values):
    assert values and all(math.isfinite(v) and v>=0 for v in values)
    values=sorted(values)
    return dict(n=len(values),p50=values[math.ceil(.5*len(values))-1],p95=values[math.ceil(.95*len(values))-1],maximum=max(values))
def run(index,label,base):
    binding=read(base/'build-binding.json');assert sha(binding['executable'])==binding['executableSha256']
    directory=out/f'{index}-{label}';directory.mkdir()
    command=[binding['executable'],'--package',package['path'],'--native-window-input-trace','--profile-frames','240']
    print(json.dumps(dict(starting=index,label=label)),flush=True)
    env=dict(os.environ,AI_GAME_PLAYER_WORKER_PROFILE='3600')
    with (directory/'stdout.txt').open('xb') as so,(directory/'stderr.txt').open('xb') as se:
        child=subprocess.run(command,cwd=root,env=env,stdout=so,stderr=se,timeout=90,creationflags=subprocess.CREATE_NO_WINDOW)
    row=dict(label=label,command=command,build=str(base/'build-binding.json'),binarySha256=binding['executableSha256'],exitCode=child.returncode)
    report['cases'].append(row);save();assert child.returncode==0,row
    output=read(directory/'stdout.txt');assert output['ok'] and output['framesPresented']==240
    events=[json.loads(l) for l in (directory/'stderr.txt').read_text(encoding='utf8').splitlines() if l.startswith('{')]
    workers=[r for r in events if r.get('version')=='native-worker-cost-profile/1'];assert len(workers)==1
    worker=workers[0];assert worker['status']=='MEASURED' and worker['omittedTicks']==0 and not worker['pending']
    warm=[r for r in worker['rows'] if 61<=r['tick']<=240];assert len(warm)==180 and all(r['status']=='completed' for r in warm)
    row['worker']={k:summary([r[k] for r in warm]) for k in ['workerTotalMs','stepMs','snapshotMs','controllerMs','outputAdmissionMs']}
    phases=warm[0]['stepPhases'].keys()
    row['phases']={k:summary([r['stepPhases'][k]['ms'] for r in warm]) for k in phases}
    row['conversionUnits']=sum(r['stepPhases']['displayConversion']['units'] for r in warm)
    row['captureUnits']=sum(r['stepPhases'].get('displayCapture',{}).get('units',0) for r in warm)
    prepared=[r for r in events if r.get('version')=='native-display-preparation-cost/1' and 61<=r['tick']<=240]
    row['displayPreparation']={k:summary([r[k] for r in prepared]) for k in ['totalMs','conversionMs','cacheBytes']} if prepared else None
    ended=[r['details'] for r in events if r.get('stage')=='window-loop-ended'];assert len(ended)==1
    host=ended[0]['hostDispatchFinal'];row['preparationOwner']=host['preparation']
    assert host['ended'] and not host['failed'] and host['preparation']['pending']==0
    if label=='after':
        assert len(prepared)==180 and row['conversionUnits']==0 and row['captureUnits']>0
        assert host['preparation']['displayBatches']>=240 and host['preparation']['displaySeeds']==1
    else:assert not prepared and row['conversionUnits']>0
    row['status']='PASS_DIAGNOSTIC';save()
try:
    for i,(label,base) in enumerate([('before',before),('after',after),('after',after),('before',before)]):run(i,label,base)
    binding=read(after/'build-binding.json')
    for path,expected in binding['sourceHashes'].items():assert sha(path)==expected,path
    report.update(status='MEASURED_BOUNDARY_NOT_PERFORMANCE_QUALIFICATION',methodSha256=sha(__file__))
except Exception as error:report.update(status='FAIL',error=str(error))
save();print(json.dumps(dict(out=str(out),status=report['status'],error=report.get('error'))),flush=True)
if report['status']=='FAIL':raise SystemExit(1)
