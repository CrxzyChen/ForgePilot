"""Bind the first shared-host service slice; do not promote full qualification."""
import hashlib
import json
import math
from pathlib import Path

root=Path(__file__).resolve().parents[2]
base=root/'artifacts/engine-product/N08/host-services-verification-3z4dpc4q'
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
paths={
    'targeted':base/'targeted.json',
    'integration':root/'artifacts/engine-product/N08/native-preview-integration-91gTjV/result.json',
    'input':root/'artifacts/engine-product/N08/native-mixed-input-EjXAQq/capture-d4q_t2n8/result.json',
    'images':root/'artifacts/engine-product/N08/native-path-image-lifecycle-06vb1kow/result.json',
    'hostControl':root/'artifacts/engine-product/N08/host-control-wait-BCsUMu/result.json',
    'commits':base/'after/commit-window/result.json',
    'frames':base/'after/window/result.json',
    'frameData':base/'after/window/stdout.txt',
    'architecture':root/'artifacts/r10-architecture/P68-01/run-mdUE35/result.json',
}
e={k:read(p) for k,p in paths.items() if k!='frameData'}
frames=[json.loads(line) for line in paths['frameData'].read_text(encoding='utf-8').splitlines() if line.startswith('{')]
frames=[r for r in frames if r.get('kind')=='ai-game-player/window-smoke'];assert len(frames)==1
e['frameData']=frames[0]
assert e['architecture']['status']=='PASS' and len(e['architecture']['cases'])==4
assert all(c['status']=='PASS' for c in e['architecture']['cases'])
assert e['targeted']['passed']==58 and len(e['targeted']['ignored'])==4
assert e['integration']['status']=='PASS_INTEGRATION_NOT_PERFORMANCE'
assert len(e['integration']['cases'])==6 and sum(len(c['coverage']) for c in e['integration']['cases'])==32
assert all(c['status']=='PASS' for c in e['integration']['cases'])
assert e['input']['qualification']=='PASS_POSTED_COMPOSED_PIXEL'
assert len(e['input']['repetitions'])==3 and all(r['samples']==120 and r['budget']=='PASS' for r in e['input']['repetitions'])
assert e['images']['status']=='PASS_EXACT_IMAGE_AND_DEVICE_LIFECYCLE'
assert len(e['images']['cases'])==3 and len({c['pngSha256'] for c in e['images']['cases']})==1
assert e['hostControl']['status']=='PASS_ORDINARY_SAVE_WAIT_MEASURED_NOT_PERFORMANCE'
assert not e['hostControl']['forced'] and e['hostControl']['executionWait']['dispatchToReceipt'][1]['count']==1
assert e['commits']['status']=='PASS_COMMIT_ENDPOINT_COLLECTION'
assert len(e['commits']['checks'])==11 and len(e['commits']['measurement']['negativeControls'])==14
assert e['frames']['status']=='PASS_4200_ORDINARY_PRESENTATION_COLLECTION'
assert len(e['frames']['negativeControls'])==6 and len(e['frames']['cliControls'])==5
frame=e['frameData'];cpu=frame['completeFrameTimings']
assert cpu['completedPresentations']==4200 and cpu['pendingCallbacks']==0
values=sorted(row['hostCompletePresentationMs'] for row in cpu['rows'][600:]);assert len(values)==3600
p95=values[math.ceil(len(values)*.95)-1]
assert p95<=16.7
events=[json.loads(line) for line in (base/'after/window/stderr.txt').read_text(encoding='utf-8').splitlines() if line.startswith('{')]
presents=[r for r in events if r.get('stage')=='present-submitted'];assert len(presents)==4200
duplicates=sum(a['tick']==b['tick'] for a,b in zip(presents,presents[1:]))
distinct=sum(a['tick']!=b['tick'] for a,b in zip(presents[599:],presents[600:]))
elapsed=(presents[-1]['atMicros']-presents[599]['atMicros'])/1e6
binding=read(base/'after/build-binding.json')
for path,h in {**binding['sourceHashes'],**binding['protectedHashes']}.items():assert sha(path)==h,path
assert sha(root/'target/release/ai-game-player.exe')==binding['executableSha256']
report=dict(identity='host-services-progress/1',status='HOST_CONTROL_SLICE_VERIFIED_FULL_REFACTOR_OPEN',
    task='N08-07',sourceBinding=str(base/'after/build-binding.json'),
    evidence={k:dict(path=str(p),sha256=sha(p)) for k,p in paths.items()},
    actualTests=dict(targetedDistinctPassed=58,ignored=e['targeted']['ignored'],integrationCases=32,actualDeviceRecreation=True,settledPixelsEqual=True),
    observations=dict(completeCpuFrameP95Ms=p95,completeCpuFrameMeanMs=sum(values)/len(values),completeCpuFrameMaxMs=max(values),
        newStatesPerSecond=distinct/elapsed,duplicateTickPresentations=duplicates,
        commitClock=e['commits']['measurement']['measurement']['fixedWindow'],
        input=e['input']['repetitions'],ordinarySaveDispatchToReceiptMs=e['hostControl']['executionWait']['dispatchToReceipt'][1]['totalMs']),
    qualification=dict(shortPlayerCpuAndPostedPixelBudgets='PASS',ordinaryStudioLifecycle='PASS',
        ordinaryStudioPerformance='NOT_RUN',dedicatedAnimationInput='NOT_RUN',physicalInputToPhoton='NOT_RUN',sustained60Hz='NOT_COMPLETE'),
    remaining=['Separate and measure checkpoint capture/encoding/file I/O; save still blocks the simulation owner.',
        'Complete shared-host responsibility boundary and ordinary Studio performance qualification before accepting N08-07.',
        'N08-08 rendering/resources and N08-09 platform implementation not started.',
        'Old overload/save failure baselines and N08-03 long-duration resource qualification remain open.'],
    retainedFailures=e['targeted']['retainedFailures'])
(base/'progress.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
print(json.dumps(dict(path=str(base/'progress.json'),status=report['status'],observations=report['observations'],qualification=report['qualification'])))
