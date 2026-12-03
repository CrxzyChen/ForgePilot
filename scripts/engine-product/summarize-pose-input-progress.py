"""Native and real Studio IK geometry evidence, with unchanged held-state controls."""
import hashlib
import json
from pathlib import Path

root=Path(__file__).resolve().parents[2];n08=root/'artifacts/engine-product/N08'
native=n08/'native-pose-input-qoIk8l';studio=n08/'studio-pose-input-vn6DpD'
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
binding_path=n08/'host-services-verification-2k39l4lc/after/build-binding.json';binding=read(binding_path)
for path,h in binding['sourceHashes'].items():assert sha(path)==h,path
assert sha(root/'target/release/ai-game-player.exe')==binding['executableSha256']
for base in [native,studio]:
    for path,h in read(base/'prepared.json')['hashes'].items():assert sha(path)==h,path
report=dict(identity='native-studio-pose-input-progress/1',status='RUNNING',sourceBinding=str(binding_path),
            native=[],studio=[],totalSamples=0,failures=[],skips=[],
            scope='Actual posted input -> semantic deformation targetX -> IK/retarget/skinning -> composed geometry.32actors/128outputs retained. Following-camera companion is separately bound and is not the original full-frame workload.',
            remaining=dict(ordinaryStudioFullCpuGpuPresentation='NOT_RUN',sustained60Hz='NOT_COMPLETE',physicalInputToPhoton='NOT_RUN'),
            retainedFailures=[
                'native-pose-input-0YDqUG/calibration-0da6srtu: geometry captured; root drift left no fixed distinguishing landmark, no latency qualification.',
                'native-pose-input-m2gAF0/calibration-yz3arvor: direct actor transform write correctly rejected SDK_ENGINE_WRITE_DENIED; observer eventually timed out, raw diagnostic retained. Switched to ordinary camera-follow, no engine permission weakened.',
                'native-pose-input-qoIk8l/pose-input-od39uxkc:20serializedGetPixel reads yielded31observations, below required100; no latency measured. Batched DIB observer retains all thresholds.',
                'native-pose-input-qoIk8l/pose-input-07obw95v: observer local variable shadowed DIB pointer; corrected before collecting qualified runs.',
                'native-pose-input-qoIk8l/pose-input-5bf_x6l5: preliminary pass before explicit GdiFlush. Archived collector preserved; not counted in final3repetitions.'])

def verify_pixels(path):
    r=read(path);assert r['status']=='MEASURED' and r['qualification']=='PASS_IK_POSE_INPUT'
    assert not r['failures'] and not r['skips'] and not r.get('forced') and not r.get('closeError')
    assert len(r['samples'])==120 and r['actualSourceTicks']>=720
    assert r['inputP95Ms']<=100 and r['inputP95Ms']==sorted(s['elapsedMs'] for s in r['samples'])[113]
    assert len(r['holds'])==2
    for i,h in enumerate(r['holds']):
        assert h['value']==i and h['observations']>=100 and h['correct']/h['observations']>=.9 and not h['opposite']
    for path,h in r['methodHashes'].items():assert sha(path)==h,path
    assert all(s['value']==s['pose']['state'] for s in r['samples'])
    report['totalSamples']+=120
    return r

for name in ['5_hfiz3w','za3jnroh','g8nptshh']:
    path=native/('pose-input-'+name)/'result.json';r=verify_pixels(path)
    c=r['construction'];assert c['residentOutputsAfterClose']==0
    assert c['presentation']['cadence']['lastFrameActors']==32 and c['presentation']['outputs']==128
    report['native'].append(dict(path=str(path),sha256=sha(path),p95Ms=r['inputP95Ms'],maxMs=r['inputMaxMs'],closeMs=r['closeMs'],holds=r['holds']))
for name in ['FCASSl','S1bI1i','fTGvny']:
    path=studio/('capture-'+name)/'result.json';r=read(path)
    assert r['status']=='PASS_ORDINARY_STUDIO_POSE_INPUT' and r['qualification']=='PASS_POSTED_COMPOSED_PIXEL'
    assert sha(r['harness']['path'])==r['harness']['sha256']
    assert sha(r['prepared'])==r['preparedSha256']
    assert r['beforeInput']['tick']>=720 and not r['beforeInput']['overloadObserved']
    assert r['retirement']['alive']==[] and not r.get('forcedCleanup') and r['exit']==dict(code=0,signal=None)
    assert r['stopped']['processRetired'] and not r['stopped']['forced'] and not r['stopped']['error']
    assert all(r['stopped']['terminal'][k] for k in ['workerReleased','audioReleased','rendererReleased','windowReleased'])
    assert sha(r['input']['path'])==r['input']['sha256'];pixels=verify_pixels(Path(r['input']['path']))
    report['studio'].append(dict(path=str(path),sha256=sha(path),p95Ms=pixels['inputP95Ms'],maxMs=pixels['inputMaxMs'],closeMs=pixels['closeMs'],holds=pixels['holds']))
assert report['totalSamples']==720
report['status']='PASS_NATIVE_AND_STUDIO_IK_GEOMETRY_INPUT'
out=native/'pose-input-progress.json';out.write_text(json.dumps(report,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(path=str(out),status=report['status'],nativeP95Ms=[r['p95Ms'] for r in report['native']],studioP95Ms=[r['p95Ms'] for r in report['studio']],samples=report['totalSamples'])))
