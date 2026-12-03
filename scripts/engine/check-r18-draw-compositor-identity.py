"""Verify exact first-draw identity using retained evidence, without capture."""
import copy
import hashlib
import json
from pathlib import Path
import tempfile
from r18_draw_compositor_identity import associate
ROOT=Path(__file__).resolve().parents[2]
def read(p):return json.loads(Path(p).read_text(encoding='utf-8-sig'))
def sha(p):
    with Path(p).open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def ref(p):return dict(path=str(Path(p).resolve()),sha256=sha(p))
bindings={}
def bind(p,h=None):
    p=Path(p).resolve();a=sha(p);assert h is None or h==a,str(p);bindings[str(p)]=a;return p

mid,sid,did=2**60+1,2**61+1,2**62+1
def e(name,ts,tid=2,dur=None,args=None,ph=None):return dict(name=name,ts=ts,tid=tid,pid=1,args=args or {},ph=ph or ('X' if dur is not None else 'I'),**({} if dur is None else {'dur':dur}))
def m(name,step,ts,tid,dur,**extra):return e(name,ts,tid,dur,dict(main_frame_pipeline=dict(main_frame_id=mid,step=step,**extra)))
def g(step,ts,tid=3,**ids):return e('Graphics.Pipeline',ts,tid,10,dict(chrome_graphics_pipeline=dict(step=step,**ids)))
f=dict(frame_source=7,frame_sequence=9,layer_tree_host_id=1,surface_frame_trace_id=sid,display_trace_id=did,state='STATE_PRESENTED_ALL')
es=[m('ProxyMain::BeginMainFrame','BEGIN_MAIN_FRAME',100,2,200),
    e('BeginMainThreadFrame',110,args=dict(layerTreeId=1,data=dict(frameId=50))),
    m('LayerTreeHostImpl::ActivateSyncTree','ACTIVATE',350,3,30),e('ActivateLayerTree',360,3,args=dict(layerTreeId=1,frameId=50)),
    m('MainFrame.Draw','DRAW',400,3,100,last_begin_frame_id_during_first_draw=dict(source_id=7,sequence_number=9)),
    g('STEP_GENERATE_COMPOSITOR_FRAME',400,surface_frame_trace_id=sid),g('STEP_SUBMIT_COMPOSITOR_FRAME',430,surface_frame_trace_id=sid),
    e('DrawFrame',490,3,args=dict(layerTreeId=1,frameSeqId=9)),g('STEP_SURFACE_AGGREGATION',510,9,display_trace_id=did,aggregated_surface_frame_trace_ids=[sid]),
    e('PipelineReporter',90,3,ph='b',args=dict(frame_reporter=f)),e('PipelineReporter',550,3,ph='e')]
trace=dict(metadata={'product-version':'152.0.7977.65-64-devel'},traceEvents=es)
prior=dict(rendererPid=1,allRendererReporterPairs=[dict(begin=9,end=10,reporter=f,pid=1)],draws=[dict(draw=dict(drawId='draw:1'),status='INCOMPLETE_STRICT_SURFACE_CHAIN',mainBegin=0,mainFrameId=mid,mainChain=dict(ACTIVATE=[2]),links=[dict(mainDraw=4)])])
controls=[]
def check(name,change,expect):
    t,p=copy.deepcopy((trace,prior));change(t,p)
    try:
        r=associate(t,p)
        if isinstance(expect,str):raise AssertionError('Expected '+expect)
        assert expect(r),name
    except ValueError as ex:assert str(ex)==expect,(name,str(ex),expect)
    controls.append(dict(id=name,status='PASS'))
complete=lambda r:r['summary']['withReportedDisplayFeedback']==1
incomplete=lambda r:r['summary']['withReportedDisplayFeedback']==0
check('equal-microsecond-scope-resolved-by-exact-integer-id',lambda t,p:None,complete)
check('duplicate-origin-same-surface-remains-unambiguous',lambda t,p:t['traceEvents'].append(copy.deepcopy(t['traceEvents'][9])),complete)
check('foreign-begin-source-not-nearest-match',lambda t,p:t['traceEvents'][4]['args']['main_frame_pipeline']['last_begin_frame_id_during_first_draw'].update(source_id=8),incomplete)
check('foreign-begin-sequence-not-ordinal-match',lambda t,p:t['traceEvents'][4]['args']['main_frame_pipeline']['last_begin_frame_id_during_first_draw'].update(sequence_number=10),incomplete)
check('float-source-rejected',lambda t,p:t['traceEvents'][4]['args']['main_frame_pipeline']['last_begin_frame_id_during_first_draw'].update(source_id=7.0),'INEXACT_FIRST_DRAW_ID')
check('float-surface-rejected',lambda t,p:t['traceEvents'][5]['args']['chrome_graphics_pipeline'].update(surface_frame_trace_id=float(sid)),'INEXACT_SURFACE_ID')
check('duplicate-draw-frame-rejected',lambda t,p:t['traceEvents'].append(copy.deepcopy(t['traceEvents'][7])),'AMBIGUOUS_DRAW_FRAME_ID')
check('duplicate-generate-rejected',lambda t,p:t['traceEvents'].append(copy.deepcopy(t['traceEvents'][5])),'AMBIGUOUS_SURFACE_STEP')
check('duplicate-submit-rejected',lambda t,p:t['traceEvents'].append(copy.deepcopy(t['traceEvents'][6])),'AMBIGUOUS_SURFACE_STEP')
check('duplicate-main-anchor-rejected',lambda t,p:t['traceEvents'].append(copy.deepcopy(t['traceEvents'][1])),'AMBIGUOUS_MAIN_LAYER_ANCHOR')
check('duplicate-active-anchor-rejected',lambda t,p:t['traceEvents'].append(copy.deepcopy(t['traceEvents'][3])),'AMBIGUOUS_ACTIVE_LAYER_ANCHOR')
check('foreign-layer-not-associated',lambda t,p:t['traceEvents'][3]['args'].update(layerTreeId=2),incomplete)
check('foreign-source-frame-not-associated',lambda t,p:t['traceEvents'][3]['args'].update(frameId=51),incomplete)
check('foreign-main-draw-rejected',lambda t,p:t['traceEvents'][4].update(pid=2),'FOREIGN_MAIN_DRAW')
check('foreign-generate-process-not-associated',lambda t,p:t['traceEvents'][5].update(pid=2),incomplete)
check('foreign-submit-thread-not-associated',lambda t,p:t['traceEvents'][6].update(tid=4),incomplete)
check('non-first-redraw-not-guessed',lambda t,p:t['traceEvents'][4]['args']['main_frame_pipeline'].pop('last_begin_frame_id_during_first_draw'),incomplete)
check('missing-real-aggregation-not-presented',lambda t,p:t['traceEvents'][8]['args']['chrome_graphics_pipeline'].update(aggregated_surface_frame_trace_ids=[]),incomplete)
check('foreign-feedback-display-not-associated',lambda t,p:t['traceEvents'][9]['args']['frame_reporter'].update(display_trace_id=did+1),incomplete)
def conflicting_origin(t,p):
    v=copy.deepcopy(t['traceEvents'][9]);v['args']['frame_reporter']['surface_frame_trace_id']=sid+1;t['traceEvents'].append(v)
check('conflicting-surface-for-one-begin-id-rejected',conflicting_origin,'AMBIGUOUS_BEGIN_FRAME_SURFACE')

previous_path=bind(ROOT/'artifacts/engine-functional/r18-draw-compositor-trace/verified-xnle_o_z/record.json');previous=read(previous_path)
for path,h in previous['bindings'].items():bind(path,h)
trace_path=bind(previous['trace']['path'],previous['trace']['sha256']);prior_path=bind(previous['association']['path'],previous['association']['sha256'])
actual_trace,actual_prior=read(trace_path),read(prior_path);result=associate(actual_trace,actual_prior)
assert result['summary']==dict(draws=365,statuses=dict(EXACT_FIRST_DRAW_SURFACE_IDENTITY=363,INCOMPLETE_IDENTITY_CHAIN=2),withReportedDisplayFeedback=363)
old_rows={r['draw']['drawId']:r for r in actual_prior['draws']};matched=0;resolved=[];remaining=[]
for row in result['draws']:
    old=old_rows[row['drawId']]
    if old['status']=='EXACT_MAIN_FRAME_SURFACE_CHAIN':
        assert row['status']=='EXACT_FIRST_DRAW_SURFACE_IDENTITY';assert len(row['links'])==len(old['links'])
        for left,right in zip(old['links'],row['links']):
            assert left['mainDraw']==right['mainDraw'] and left['generate']==right['generate'] and left['submit']==right['submit'] and left['surfaceFrameTraceId']==right['surfaceFrameTraceId']
            assert {(d['displayTraceId'],d['reportedPresentationUs']) for d in left['displays']}=={(d['displayTraceId'],d['reportedPresentationUs']) for d in right['displays']}
        matched+=1
    elif row['status']=='EXACT_FIRST_DRAW_SURFACE_IDENTITY':resolved.append(row['drawId'])
    else:remaining.append(row)
assert matched==308 and len(resolved)==55 and len(remaining)==2
assert all(all(l['status']=='MISSING_BEGIN_FRAME_ORIGIN' for l in r['links']) for r in remaining)
upstream_path=Path(previous['raw']['path']).parent/'upstream-v2/sources.json';upstream=read(bind(upstream_path))
for r in upstream:bind(r['path'],r['sha256'])
for p in [Path(__file__),Path(__file__).with_name('r18_draw_compositor_identity.py'),ROOT/'docs/testing/R18-DRAW-COMPOSITOR-IDENTITY-v2.json']:bind(p)
out=Path(tempfile.mkdtemp(prefix='identity-',dir=ROOT/'artifacts/engine-functional/r18-draw-compositor-trace'))
result_path=out/'association.json';result_path.write_text(json.dumps(result,indent=2)+'\n');bind(result_path)
record=dict(identity='r18-current-first-draw-identity-review/2',status='PASS_SCOPED_IDENTITY_REPAIR_WITH_TWO_TAIL_GAPS',originalCases=previous['originalCases'],
    previous=ref(previous_path),trace=ref(trace_path),association=ref(result_path),summary=dict(**result['summary'],previousExactChainsIndependentlyMatched=matched,previousGapsResolved=55,controls=len(controls),newCaptures=0),
    controls=controls,resolvedDrawIds=resolved,remaining=remaining,upstream=upstream,
    sourceReview='cc/base/devtools_instrumentation.h records layerTreeId and sourceFrameNumber for main/activation and layerTreeId/sequence for DrawFrame. LayerTreeHost::WillBeginMainFrame supplies its GetId/SourceFrameNumber; LayerTreeImpl::DidBecomeActive supplies host_impl id/source frame. ProxyImpl::DrawInternal binds active-tree trace_id to first-draw CurrentBeginFrameArgs frame_id; generate/submit carry that same CurrentBeginFrameArgs trace_id. Reporter origin source/sequence/trace_id then supplies an exact surface mapping within the anchored layer tree. Prior strict-scope308links independently agree. No timestamp tolerance was changed.',
    limits=['363scheduling/display-feedback chains do not prove individual canvas buffer content or physical visibility.','Two tail draw IDs733and734 have captured draw/surface events but no matching originating PipelineReporter. The original trace was ended without a feedback tail guard; no missing feedback is fabricated.','No new capture, changed product source, fullframe/GPU/input measurement or formal case promotion.'],
    next='Keep the363identity links. Before any future qualification capture, define a fixed post-marker feedback guard; current two missing reporter origins cannot be recovered from absent events. Review actual WebGL resource-transfer semantics/content witness separately; do not invent per-frame pixel gates beyond original obligations.',
    bindings=bindings,qualification='NOT_RUN',formalAdmission=False)
(out/'record.json').write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf-8');print(json.dumps(dict(record=ref(out/'record.json'),summary=record['summary'])))
