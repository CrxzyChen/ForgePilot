"""Compare measured ordinary hosts without equating submit/callback/scanout clocks."""
import copy
import hashlib
import json
import math
from pathlib import Path
import shutil
import sys

root = Path.cwd()
read = lambda p: json.loads(Path(p).read_text(encoding='utf-8-sig'))
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
binding_path = Path(sys.argv[1]).resolve()
binding = read(binding_path)
out = binding_path.parent
player = Path(binding['player'])
studio_path = Path(sys.argv[2]).resolve()
studio = read(studio_path)
presentation = read(player/'window/result.json')
commits = read(player/'commit-window/result.json')
pr = read(player/'window/native-window.json')
coverage = read(player/'coverage/native-window.json')
assert presentation['status']=='PASS_4200_ORDINARY_PRESENTATION_COLLECTION'
assert commits['status']=='PASS_COMMIT_ENDPOINT_COLLECTION' and studio['status']=='PASS'
assert len(presentation['negativeControls'])==6
assert len(commits['measurement']['negativeControls'])==14
assert len(studio['negativeControls'])==12
assert presentation['summary']['processRetired'] and studio['retirement']['alive']==[]
assert read(player/'coverage/result.json')['status']=='PASS'

left,right=coverage['nativeDebugRender'],studio['initial']['renderSnapshot']
assert left['tick']==right['tick']==1
equal_fields=['cameras','lights','drawables','resources']
for key in equal_fields:
    assert left['payload'][key]==right['payload'][key],key
pc,sc=left['payload']['controller'],right['payload']['controller']
assert pc['catalog']==sc['catalog']==binding['playerController']
assert pc['observation']['actors']==sc['observation']['actors']
assert len(pc['observation']['actors'])==32
assert coverage['nativeUi']['document']=='ui:neutral'
assert coverage['nativeUi']['retained'][0]['text']=='Combined 0'
assert studio['runningGeometry']['audio']['liveCursors']==1
assert studio['audioClosed']['liveCursors']==0
assert pr['controllerWindowConstruction']['presentation']['outputs']==128
assert pr['controllerWindowConstruction']['passes']['mainSubmissions']==4200*128
assert pr['controllerWindowConstruction']['passes']['shadowSubmissions']==4200*128
assert pr['controllerWindowConstruction']['residentOutputsAfterClose']==0
assert studio['deliveryCoverage']['animation']['cadence']['residentActors']==32
assert studio['deliveryCoverage']['animation']['controllerCull']['mainConsumers']>0
assert studio['deliveryCoverage']['animation']['controllerCull']['shadowConsumers']>0
assert 'RTX 3060' in studio['deliveryCoverage']['gpu'] and 'RTX 3060' in pr['staticMeshResources']['adapter']

def events(path):
    return [r for line in Path(path).read_text(encoding='utf-8').splitlines()
            if line.startswith('{') and (r:=json.loads(line)).get('stage')=='present-submitted']

def stats(values):
    values=sorted(values)
    assert values and all(math.isfinite(x) and x>=0 for x in values)
    return dict(samples=len(values),mean=sum(values)/len(values),p50=values[math.ceil(len(values)*.5)-1],
                p95=values[math.ceil(len(values)*.95)-1],maximum=values[-1])

def cadence(rows,clock):
    assert len(rows)==4200
    measured=rows[600:4200]
    duration=clock(rows[-1])-clock(rows[599])
    fresh=[r for i,r in enumerate(measured) if r['tick']!=rows[i+599]['tick']]
    return dict(samples=3600,elapsedMs=duration,callbacksPerSecond=3600000/duration,
        distinctStatePublications=len(fresh),newStatesPerSecond=len(fresh)*1000/duration,
        intervalMs=stats([clock(r)-clock(rows[i+599]) for i,r in enumerate(measured)]))

pe=events(player/'window/stderr.txt')
ce=events(player/'commit-window/native4200/stderr.txt')
sd=studio['draws']['frames']
player_metrics=cadence(pe,lambda r:r['atMicros']/1000)
studio_metrics=cadence(sd,lambda r:r['drawStartMs'])

# Fixed authoritative window already specified by the method: avoid comparing
# different simulated durations just because both hosts produced 4200 callbacks.
def common_window(rows,clock):
    assert rows[0]['tick']<=600
    chosen=[r for r in rows if 600<r['tick']<=4200]
    assert chosen
    return dict(firstTick=600,lastTick=4200,observations=len(chosen),
                distinctPublishedTicks=len(set(r['tick'] for r in chosen)),
                ticksWithoutObservedPublication=3600-len(set(r['tick'] for r in chosen)),
                firstObservedTick=chosen[0]['tick'],lastObservedTick=chosen[-1]['tick'],
                observedSpanMs=clock(chosen[-1])-clock(chosen[0]),
                note='Counts within identical simulation interval; clocks are host-local, endpoints are not physical scanout.')

metrics=dict(player=dict(presentation=player_metrics,commit=commits['measurement']['measurement']['fixedWindow'],
    sameTickWindow=common_window(ce,lambda r:r['atMicros']/1000),
    hostCallbackAccumulatedMs=stats([r['hostCompletePresentationMs']for r in pr['completeFrameTimings']['rows'][600:4200]]),
    gpuRenderPassMs=stats([r['renderPassMs']for r in pr['gpuFrameTimings']['samples'][600:4200]])),
    studio=dict(draw=studio_metrics,commit=studio['measurement']['commitWindow'],
    sameTickWindow=common_window(sd,lambda r:r['drawStartMs']),callback=studio['measurement']['drawWindow']))

hashes={}
aliases={}
for p,digest in binding['bindings'].items():
    path=Path(p).resolve()
    assert sha(path)==digest,p
    relative=path.relative_to(root)
    # Freeze mutable code/binary inputs before the next architecture step.
    if relative.parts[0] not in ['artifacts','node_modules','third-party','assets']:
        target=out/'source-baseline'/relative
        target.parent.mkdir(parents=True,exist_ok=True)
        shutil.copyfile(path,target)
        aliases[p]=str(target)
        hashes[str(target)]=digest
    else:
        hashes[p]=digest
for p in [binding_path,studio_path,player/'window/result.json',player/'window/native-window.json',
          player/'window/stderr.txt',player/'commit-window/result.json',player/'commit-window/native4200/stderr.txt',
          player/'coverage/result.json',player/'coverage/native-window.json',player/'coverage/player.png',
          studio_path.parent/'workbench.png',studio_path.parent/'readiness.png',Path(__file__).resolve()]:
    hashes[str(p)]=sha(p)
report=dict(identity='n08-same-load-comparison-result/1',status='PASS_BASELINE_COMPARISON_NOT_PERFORMANCE_QUALIFICATION',
    qualification='NOT_RUN',ordinaryAdopted=False,metrics=metrics,
    coverage=dict(sourceFiles=binding['relativeSourceFiles'],sameTick=1,equalFields=equal_fields,
        drawables=1153,cameras=2,lights=5,resources=6,identicalActorPoses=32,controllerParts=128,
        ui='Same neutral document, visible Combined counter',audio='One original loop, actual device start and normal retirement; hearing deferred',
        playerBackend=pr['staticMeshResources']['adapter'],studioBackend=studio['deliveryCoverage']['gpu'],
        playerPresentMode=pr['staticMeshResources']['presentMode'],
        visualReview='Player tick1 image and Studio final image reviewed; camera/grid/materials/UI present. Images have different animation times and are not pixel-equivalence proof.',
        coldReadiness='Studio early screenshot contained transient NATIVE_CONTROLLER_VIEWPORT_REQUEST_INVALID; ready by final cold sample before timing, retained rather than hidden.'),
    controls=dict(playerPresentation=6,playerClock=14,studio=12),
    decision='Proceed with N08-05: reuse Player native host for Studio ordinary running preview, first external window, preserving editor scene viewport. Native shared simulation can sustain average60 here; Studio publication path loses fresh-state throughput. Native still has80.4016ms commit tail and is not stable60/input-qualified. Preserve N08-06 for measured remaining waits/pose/DTO work after integration.',
    limitations=['One sequential diagnostic block, not repeated qualification or causal separation of every backend cost.',
        'Presentation and callback windows contain different simulated durations; identical600..4200tick counts also reported.',
        'No input latency measured in this zero-input throughput block; physical input and scanout not measured.',
        'Original122.267635ms overload, deferred hearing/heap/device work remain unresolved.'],
    sourceSnapshots=aliases,hashes=hashes)
(out/'result.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps(dict(result=str(out/'result.json'),status=report['status'],metrics=metrics),ensure_ascii=False))
