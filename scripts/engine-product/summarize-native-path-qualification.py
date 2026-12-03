"""Current ordinary-path evidence; preserve failed comparisons and open gates."""
import hashlib
import json
import math
from pathlib import Path

root=Path(__file__).resolve().parents[2]
base=root/'artifacts/engine-product/N08/native-presentation-coalescing-9fz99pk2'
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
paths={
    'presentation':base/'after/window/result.json',
    'frameData':base/'after/window/native-window.json',
    'fixedCommits':base/'after/commit-window/result.json',
    'failedFixedBaseline':base/'before/commit-window/result.json',
    'failedFrameComparator':base/'frame-count-comparison-failure.json',
    'input':root/'artifacts/engine-product/N08/native-mixed-input-ZgtGMq/capture-9o0jaewb/result.json',
    'images':root/'artifacts/engine-product/N08/native-path-image-lifecycle-ouoofson/result.json',
    'integration':root/'artifacts/engine-product/N08/native-preview-integration-OUTjXn/result.json',
    'currentTargeted':root/'artifacts/engine-product/N08/immutable-mesh-checks-geqd7pma/result.json',
    'poseAge':base/'pose-publication-age.json',
    'meshTargeted':root/'artifacts/engine-product/N08/immutable-mesh-targeted-summary.json',
}
e={k:read(p) for k,p in paths.items()}
assert e['presentation']['status']=='PASS_4200_ORDINARY_PRESENTATION_COLLECTION'
assert len(e['presentation']['negativeControls'])==6 and len(e['presentation']['cliControls'])==5
assert e['presentation']['summary']['processRetired']
assert e['fixedCommits']['status']=='PASS_COMMIT_ENDPOINT_COLLECTION'
assert len(e['fixedCommits']['checks'])==11 and len(e['fixedCommits']['measurement']['negativeControls'])==14
assert e['failedFixedBaseline']['status']=='FAIL_COLLECTION_OR_VERIFICATION'
assert e['failedFrameComparator']['status']=='FAILED_COMPARATOR_ASSERTION_RETAINED'
assert e['input']['status']=='MEASURED' and e['input']['qualification']=='PASS_POSTED_COMPOSED_PIXEL'
assert len(e['input']['repetitions'])==3 and all(r['samples']==120 and r['budget']=='PASS' for r in e['input']['repetitions'])
assert e['images']['status']=='PASS_EXACT_IMAGE_AND_DEVICE_LIFECYCLE'
assert len(e['images']['cases'])==3 and len({c['pngSha256'] for c in e['images']['cases']})==1
assert e['integration']['status']=='PASS_INTEGRATION_NOT_PERFORMANCE'
assert len(e['integration']['cases'])==6 and all(c['status']=='PASS' and c['coverage'] for c in e['integration']['cases'])
assert e['currentTargeted']['status']=='PASS_TARGETED_NOT_PERFORMANCE'
assert all(c['failed']==0 and c['passed']>0 for c in e['currentTargeted']['cases'])

ages=e['poseAge']['measurements'];assert len(e['poseAge']['negativeControls'])==5
assert ages['after']['actorFrames']==115200
assert ages['after']['maxPresentedFrameAge']<=ages['before']['maxPresentedFrameAge']
assert ages['after']['maxSourceTickAge']<=ages['before']['maxSourceTickAge']
data=e['frameData'];cpu=data['completeFrameTimings'];controller=data['controllerWindowConstruction']
assert cpu['completedPresentations']==4200 and cpu['pendingCallbacks']==0
assert controller['drawFrames']==4200 and controller['presentation']['outputs']==128 and controller['residentOutputsAfterClose']==0
assert controller['passes']['shadowSubmissions']==128*4200
# Do not replace the failed all-visible comparator with a looser comparison.
assert controller['passes']==e['failedFrameComparator']['actual']
cache=data['nativeMeshParseReuse']
assert cache['reused']>4_000_000 and cache['peakEntries']==1024 and cache['peakBytes']<=2*1024*1024
assert cache['entries']==cache['retainedBytes']==cache['versionBytes']==0
events=[json.loads(line) for line in (base/'after/window/stderr.txt').read_text(encoding='utf-8').splitlines() if line.startswith('{')]
presents=[r for r in events if r.get('stage')=='present-submitted'];assert len(presents)==4200
duplicates=sum(a['tick']==b['tick'] for a,b in zip(presents,presents[1:]));assert duplicates==0
elapsed=(presents[-1]['atMicros']-presents[599]['atMicros'])/1e6
values=sorted(row['hostCompletePresentationMs'] for row in cpu['rows'][600:]);assert len(values)==3600
p95=values[math.ceil(.95*len(values))-1];assert p95<=16.7
binding=read(base/'after/build-binding.json')
for path,h in binding['sourceHashes'].items():assert sha(path)==h,path
binary=root/'target/release/ai-game-player.exe';assert sha(binary)==binding['executableSha256']
# Earlier parser equivalence remains applicable: those exact bodies and the
# entire private cache are unchanged by the later redraw deadline adjustment.
archive=root/'artifacts/engine-product/N08/native-mesh-cache-comparison-hkn6nkus/after/source-archive'
assert sha(root/'crates/player/src/native_mesh_parse_cache.rs')==sha(archive/'crates/player/src/native_mesh_parse_cache.rs')
old=(archive/'crates/player/src/main.rs').read_text(encoding='utf-8');current=(root/'crates/player/src/main.rs').read_text(encoding='utf-8')
for name in ['fn snapshot_mesh_draw(', 'fn snapshot_render_items_parse(']:
    a=old.index(name);b=current.index(name)
    assert old[a:old.index('\nfn ',a+3)]==current[b:current.index('\nfn ',b+3)]

report={
    'identity':'n08-native-path-verification/1',
    'status':'VERIFIED_ORDINARY_PATH_OPEN_PERFORMANCE_QUALIFICATION',
    'ordinaryChanges':['shared native host for Studio and Player','bounded immutable static mesh conversion reuse','running GPU completion redraw coalesced with next Tick; urgent lifecycle cases retained'],
    'sourceAndBinaryUnchangedSinceBuild':True,
    'presentation':{'sampledFrames':3600,'warmupFrames':600,'completeCpuMeanMs':sum(values)/len(values),'completeCpuP95Ms':p95,'completeCpuMaxMs':values[-1],'cpuBudget':'PASS','submittedNewStatesPerSecond':3600/elapsed,'duplicateTicksAcross4200Presentations':duplicates,'cache':cache,'pairedCpuComparison':'FAILED_ORIGINAL_ASSERTION_UNEQUAL_TICK_RANGES; standalone new-window CPU budget only'},
    'posePublicationAge':e['poseAge'],
    'nativeClock':e['fixedCommits']['measurement']['measurement']['fixedWindow'],
    'nativeClockSegments':e['fixedCommits']['measurement']['measurement']['segments'],
    'input':e['input']['repetitions'],
    'lifecycle':{'ordinaryIntegrationCases':sum(len(c['coverage']) for c in e['integration']['cases']),'fixedTickPngBytesEqual':True,'actualGpuRecreation':True,'workerAndOwnedProcessesRetired':True},
    'qualification':{'shortNativeCpuAndPostedPixelBudgets':'PASS','sustained60Hz':'NOT_COMPLETE','physicalInputToPhoton':'NOT_RUN','dedicatedAnimationInputLatency':'NOT_RUN','longDurationMemory':'NOT_RUN'},
    'openFailures':['Prior immutable-only baseline overloaded atTick3305 in fixed4200 run; preserved, not retried away.','Prior save overload and122.267635ms baseline remain unresolved.','Original paired frame-count main-pass assertion failed at later sourceTicks; retained.','Native snapshot persisted-import test remains ignored for its existing missing fixture.'],
    'evidence':{k:{'path':str(p),'sha256':sha(p)} for k,p in paths.items()},
    'binary':{'path':str(binary),'sha256':sha(binary)},
}
destination=base/'verified-path.json';destination.write_text(json.dumps(report,indent=2),encoding='utf-8')
print(json.dumps(dict(path=str(destination),status=report['status'],presentation=report['presentation'],nativeHz=report['nativeClock']['commitsPerSecond'],lifecycle=report['lifecycle'],qualification=report['qualification'])))
