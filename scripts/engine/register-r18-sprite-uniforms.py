"""Register bounded uniform work and affected actual windows, not qualification."""
import hashlib
import json
from pathlib import Path
import shutil
import sys
import tempfile

ROOT=Path(__file__).resolve().parents[2]
def read(p):return json.loads(Path(p).read_text(encoding='utf-8-sig'))
def sha(p):return hashlib.sha256(Path(p).read_bytes()).hexdigest()
def ref(p):return dict(path=str(Path(p).resolve()),sha256=sha(p))

source=ROOT/'studio/electron/renderer/webgl2d-sprites.ts'
base=ROOT/'artifacts/engine-functional/r18-sprite-uniforms'
before_path=base/'baseline-SA96Lp/frozen.json';after_path=base/'candidate-G3U3n3/result.json'
before=read(before_path);after=read(after_path)
assert before['status']=='VERIFIED_BASELINE' and after['status']=='VERIFIED_PIXEL_PARITY_AND_PROGRAM_LOCATION_WORK'
assert sha(source)==after['sourceCurrent']['sha256']
assert sha(before['source']['snapshot'])==before['source']['sha256']
assert sha(before['oracle']['path'])==before['oracle']['sha256']
bindings={}
for p,h in after['bindings'].items():assert sha(p)==h,p;bindings[p]=h
gpu_gate_path=ROOT/'artifacts/engine-functional/R18/sprite-uniform-lifetime/run-5ersHi/result.json'
gate=read(gpu_gate_path)
assert gate['status']=='PASS' and len(gate['cases'])==3 and all(c['status']=='PASS'for c in gate['cases'])
assert not gate['skips'] and not gate['failures'] and not gate['changedInputs']
for p,h in {**gate['hashes'],**gate['artifactHashes']}.items():assert sha(p)==h,p;bindings[p]=h
gpu=read(after['raw']['path']);assert sha(after['raw']['path'])==after['raw']['sha256']
assert len(gpu['original']['rows'])==len(gpu['candidate']['rows'])==16
cold={'cold','rebuild','context-restored','null-location','final'}
for a,b in zip(gpu['original']['rows'],gpu['candidate']['rows']):
    for field in ['label','pixelHash','uniformHash','uniformWrites','draws','work','drawableCount']:assert a[field]==b[field],(a['label'],field)
    assert a['drawableCount']==1152
    assert a['queries']==6*a['drawableCount']+(5 if a['label'].startswith('mixed-')else 6)
    assert b['queries']==(12 if b['label']in cold else 0)
assert len(gpu['candidate']['errors'])==6 and gpu['original']['errors']==gpu['candidate']['errors']
assert gpu['original']['normalRelease'] and gpu['candidate']['normalRelease']
checks_path=base/'candidate-G3U3n3/targeted-checks.json';checks=read(checks_path)
assert checks['sha256']==sha(source) and len(checks['checks'])==2 and all(c['exitCode']==0 and not c['diagnostics']for c in checks['checks'])
previous_path=ROOT/'artifacts/engine-functional/r18-current-studio-candidate/verified-dc79qw_j/record.json'
assert sha(previous_path)=='acb94f0aea59905f96ffa0d5075496de4836b186f170fa66c4b194c3b2268d41'
drift={Path(p).resolve()for p,h in read(previous_path)['bindings'].items()if sha(p)!=h}
assert drift=={source},drift
windows=[]
for preset,prepared_path,observations_path,window_gate_path in [
    ('mixed',ROOT/'artifacts/engine-functional/r18-studio-phases/prepared-RlYhoM/prepared.json',ROOT/'artifacts/engine-functional/r18-studio-phases/preflight-xxWsxH/observations.json',ROOT/'artifacts/engine-functional/R18/P91-02-studio-phase-diagnostic/run-EXrlmf/result.json'),
    ('2d',*(Path(p).resolve()for p in sys.argv[1:4]))]:
    prepared=read(prepared_path);observations=read(observations_path);g=read(window_gate_path)
    phase_path=prepared_path.parent/'review.json';renderer_path=prepared_path.parent/'renderer-review.json';phase=read(phase_path);renderer=read(renderer_path)
    assert g['status']=='PASS' and len(g['cases'])==1 and g['cases'][0]['status']=='PASS'
    assert not g['skips'] and not g['failures'] and not g['changedInputs']
    for group in [prepared['bindings'],g['hashes'],g['artifactHashes'],phase['bindings'],renderer['bindings']]:
        for p,h in group.items():assert sha(p)==h,p;bindings[str(Path(p).resolve())]=h
    normalized_bindings={Path(p).resolve():h for p,h in prepared['bindings'].items()}
    assert normalized_bindings[source]==sha(source)
    assert len(observations['rows'])==1;r=observations['rows'][0]
    assert r['preset']==preset and r['status']=='PASS' and r['sourcePreserved']
    assert len(r['events'])==5 and all(e['status']=='PASS'for e in r['events'])
    assert r['applicationExit']=={'code':0,'signal':None}
    assert r['allObservedRetirement']['alive']==r['nativeRetirement']['alive']==[]
    assert phase['functionalRecoveryEvents']==renderer['recoveries']==5
    assert phase['qualification']==renderer['qualification']=='NOT_RUN'
    windows.append(dict(preset=preset,prepared=ref(prepared_path),observations=ref(observations_path),gate=ref(window_gate_path),phase=ref(phase_path),renderer=ref(renderer_path),endImage=r['endImage'],retiredOwners=r['allObservedRetirement']['checked'],advanceTotal=phase['phases']['advanceTotal']))
for f,h in {'lib/roadmap.ts':'328db984ecd387281d00a7bc67c1ac61ab249c22df2dbbc2f111f1be552aad9e','docs/design/ENGINE-FUNCTIONAL-PLAN.json':'e0c5b07fae2c5dbe08a896b5996303077847919bf235e5fc299e107152cac8bd','docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json':'17235509eff96614c912684c8725bfc89ac75b45ba06132bd52a8b8ae0fe4669','docs/testing/R16-MEMORY-ACCEPTANCE-AMENDMENT.json':'36808b6572cf7e908f9880e329fa0ce9cbd4cff53028d4b78e333b5c4f662b65'}.items():assert sha(ROOT/f)==h;bindings[str(ROOT/f)]=h
out=Path(tempfile.mkdtemp(prefix='verified-',dir=base));shutil.copyfile(source,out/'webgl2d-sprites.ts')
record={'identity':'r18-sprite-uniform-registration/1','status':'VERIFIED_PIXELS_WORK_AND_AFFECTED_WINDOWS','qualification':'NOT_RUN','formalAdmission':False,'formalProgress':'33/48','originalCasesCompleted':[],
 'source':ref(source),'sourceSnapshot':ref(out/'webgl2d-sprites.ts'),'baseline':ref(before_path),'candidate':ref(after_path),'gpuGate':ref(gpu_gate_path),'targetedChecks':ref(checks_path),'previousCurrentCandidate':ref(previous_path),
 'gpu':{'completePixelPairs':16,'addressedUniformWriteTracePairs':16,'negativeControls':6,'drawables':1152,'beforeQueriesPerOrdinaryFrame':6918,'afterColdOrRebuildQueries':12,'afterWarmQueries':0,'contextLossAndRestore':True,'mixedOverlay':True,'nullableLocationsPreserved':True},
 'ownership':'Exactly11 sprite locations plus1 output location per existing canvas/context State. No relinking occurs. Disposal deletes programs and removes State; context rebuild admits new programs/locations. No global strong cache or public protocol addition.',
 'windows':windows,'windowRecoveries':10,'normalWindowExits':2,'retiredOwners':sum(w['retiredOwners']for w in windows),
 'preservedObserverFailure':ref(base/'baseline-mRgJty/failure.json'),'observerCorrection':'Initial restore was requested in the context-lost event microtask. Corrected by issuing restore on a subsequent100ms timer task; same real loss/restoration assertion retained. Baseline rerun passed before product edit.',
 'bindings':bindings,'limits':['Work reduction and rendering correctness verified; no full frame,input,memory or statistical latency qualification.','2D and mixed are affected by this one renderer change and have current window recovery. Previous3D window and original duration/14case evidence retain their recorded revisions.','Studio client area is1280x720; it does not establish a1280x720 game viewport.']}
path=out/'record.json';path.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
entry={**ref(path),'status':record['status'],'qualification':'NOT_RUN','formalAdmission':False,'scope':'One renderer source;16GPU pixel/write pairs,6negative controls,10actual-window recoveries; current native pair unchanged.','work':record['gpu']}
qpath=ROOT/'docs/testing/ENGINE-DELIVERY-QUEUE-v1.json';q=read(qpath);q['currentSpriteUniformLifetimeFix']=entry
next_action='Return to earliest executable R16 acceptance gap: independent bounded-memory engineering method. Inspect v2 memory amendment and existing ownership/peak/3calibration-pair evidence; derive explicit retained-owner capacity/lifetime obligations and justify any trend method independently before validation. Do not fit tolerances to failed active samples, rerun unchanged RSS/duration matrices, or resume deferred GPU/audio devices. Renderer uniform lifetime fix is complete in its affected scope; full3D performance remains unqualified.'
for item in q['queue']:
    if item['id']=='bounded-memory-qualification':item['priority']=0;item['firstAction']=next_action
    elif item['id']=='original-case-closure':item['priority']=1;item['firstAction']='Functional20/24 remains scoped; resume whole-round reconciliation after shared numeric/memory method gaps are addressed. '+next_action
    elif item['id']=='r18-integrated-journey-and-qualification':item['priority']=2;item['firstAction']=next_action
q['queue'].sort(key=lambda x:x['priority'])
q['deliveryClosure']['executionPriority'][1]['current']='Sprite uniform-location reuse implemented:6918queries/ordinary1152-drawable frame becomes12on cold/rebuild and0warm. Exact pixels/writes/rejections and2d/mixed window recovery passed. Full rendering/latency qualification remains open.'
q['deliveryClosure']['nextExecutable']=next_action
qpath.write_text(json.dumps(q,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
spath=ROOT/'docs/testing/R18-INDEPENDENT-CONSTRUCTION-STATUS.json';s=read(spath);s['currentSpriteUniformLifetimeFix']=entry;s['currentSourceApplicabilityDelta']['spriteUniformLocations']={'evidence':ref(path),'source':ref(source),'affectedWindows':['2d','mixed'],'wholeCurrentDeliveryMatrixReassembled':False,'newFormalAcceptance':False}
s['currentOriginalCriteriaSummary']['sourceApplicability']='14 criteria retain recorded revisions. Latest one-file sprite uniform lifetime change has full pixel/write parity and affected2d/mixed window recovery. The preceding three-preset native candidate review remains explicit history; no whole numerical or duration qualification is implied.'
spath.write_text(json.dumps(s,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps({'record':ref(path),'gpuPixelPairs':16,'windowRecoveries':10,'retiredOwners':record['retiredOwners'],'formalProgress':'33/48'}))
