"""Same admitted mixed package: settled output and actual GPU destruction.

Reuses the assertions of the existing complete-frame lifecycle method, with the
current neutral1153-drawable fixture. This is correctness, not window performance.
"""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

root=Path(__file__).resolve().parents[2]
base=Path(sys.argv[1]).resolve() if len(sys.argv)>1 else root/'artifacts/engine-product/N08/native-presentation-coalescing-9fz99pk2'
assert base.is_relative_to(root/'artifacts/engine-product/N08')
old=root/'artifacts/engine-product/N08/native-mesh-cache-comparison-hkn6nkus/before'
out=Path(tempfile.mkdtemp(prefix='native-path-image-lifecycle-',dir=root/'artifacts/engine-product/N08'))
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
package=Path(read(base/'after/baseline.json')['package']['path'])
before=Path(read(old/'build-binding.json')['executable'])
after=Path(read(base/'after/build-binding.json')['executable'])
assert sha(before)==read(old/'build-binding.json')['executableSha256']
assert sha(after)==read(base/'after/build-binding.json')['executableSha256']
hashes={str(p):sha(p) for p in [before,after,package,Path(__file__).resolve(),root/'scripts/engine/check-r15-player-complete-frame-lifecycle.ts']}
report=dict(status='RUNNING',cases=[],hashes=hashes,scope='Actual Worker/Player surface, fixedTick600,1153drawables,32actors/128outputs. Exact settled PNG and device recreation; not performance or physical display qualification.')
def run(name,binary,profile=False,recovery=False):
    png=out/(name+'.png')
    args=['--native-window-input-trace','--profile-frames','12'] if profile else ['--smoke','12']
    command=[str(binary),'--package',str(package),*args,'--smoke-tick','600','--smoke-capture',str(png)]
    env=dict(os.environ)
    if recovery:env['AIGAME_PLAYER_SMOKE_DEVICE_LOSS_AT_FRAME']='1'
    with (out/(name+'.stdout')).open('xb') as so,(out/(name+'.stderr')).open('xb') as se:
        result=subprocess.run(command,cwd=root,env=env,stdout=so,stderr=se,timeout=120,creationflags=subprocess.CREATE_NO_WINDOW)
    assert result.returncode==0,(name,result.returncode)
    data=read(out/(name+'.stdout'))
    assert data['kind']=='ai-game-player/window-smoke' and data['drawableCount']==1153
    assert data['ticksExecuted']==600 and data['framesPresented']==12
    assert data['deviceRecoveryAttempts']==int(recovery)
    controller=data['controllerWindowConstruction']
    assert controller['residentOutputsAfterClose']==0 and controller['presentation']['outputs']==128
    assert controller['resources']['actualMeshReads']==4 and controller['resources']['actualSourceReads']==1
    assert controller['runtimeWork']['moduleCompilations']==2
    if binary==after:
        cache=data['nativeMeshParseReuse'];assert cache['reused']>0
        assert cache['entries']==cache['retainedBytes']==cache['versionBytes']==0
    if profile:
        p=data['completeFrameTimings'];a=p['unretainedUnsampled']
        assert p['status']=='MEASURED' and p['pendingCallbacks']==p['pendingCpuMs']==0
        assert p['boundaries']['close']==1
        assert sum(row['sampled'] for row in p['rows'])==12
        assert sum(not row['sampled'] for row in p['rows'])==64 and a['presentations']>0
        assert p['completedPresentations']==len(p['rows'])+a['presentations']
        assert p['observedCallbacks']==sum(r['hostCallbacks'] for r in p['rows'])+sum(r['observedCallbacks'] for r in p['discards'])+a['observedCallbacks']
        assert abs(p['completedCpuMs']-sum(r['hostCompletePresentationMs'] for r in p['rows'])-a['observedCpuMs'])<1e-6
        assert abs(p['completedCpuMs']+p['discardedCpuMs']-p['observedCpuMs'])<1e-6
        if recovery:
            assert p['boundaries']['device-lost']==1
            assert {r['deviceGeneration'] for r in p['rows']}=={1,2}
            assert data['staticMeshResources']['deviceGeneration']==2
    else:assert data['completeFrameTimings'] is None
    report['cases'].append(dict(name=name,status='PASS',command=command,png=str(png),pngSha256=sha(png),report=str(out/(name+'.stdout'))))
    return png
try:
    original=run('accepted-before',before)
    candidate=run('candidate',after,True)
    assert original.read_bytes()==candidate.read_bytes(),'CANDIDATE_SETTLED_PIXELS_DIFFER'
    recovered=run('candidate-device-recreated',after,True,True)
    assert original.read_bytes()==recovered.read_bytes(),'RECOVERED_SETTLED_PIXELS_DIFFER'
    for path,h in hashes.items():assert sha(path)==h,path
    report.update(status='PASS_EXACT_IMAGE_AND_DEVICE_LIFECYCLE',actualSettledPngBytesEqual=True,actualDeviceRecreation=True)
except Exception as error:
    report.update(status='FAIL',error=str(error))
finally:
    (out/'result.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
    print(json.dumps(dict(out=str(out),status=report['status'],error=report.get('error'),cases=report['cases'])))
if report['status']=='FAIL':raise SystemExit(1)
