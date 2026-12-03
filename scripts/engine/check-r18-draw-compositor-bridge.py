"""Exercise association refusal and analyze the single frozen current trace."""
import copy
import hashlib
import json
from pathlib import Path
import tempfile
from r18_draw_compositor_bridge import analyze

ROOT=Path(__file__).resolve().parents[2]
def read(p):return json.loads(Path(p).read_text(encoding='utf-8-sig'))
def sha(p):
    with Path(p).open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def ref(p):return dict(path=str(Path(p).resolve()),sha256=sha(p))
bindings={}
def bind(p,h=None):
    p=Path(p).resolve();a=sha(p);assert h is None or h==a,p;bindings[str(p)]=a;return p

mid,sid,did=2**60+1,2**61+1,2**62+1
def event(name,ts,dur=None,tid=2,args=None,ph=None,pid=1,**kw):
    return dict(name=name,ts=ts,pid=pid,tid=tid,ph=ph or ('X' if dur is not None else 'I'),args=args or {},**({} if dur is None else {'dur':dur}),**kw)
def main(name,step,ts,dur,tid=2):return event(name,ts,dur,tid,dict(main_frame_pipeline=dict(main_frame_id=mid,step=step)))
def graphics(step,ts,dur,tid=3,**ids):return event('Graphics.Pipeline',ts,dur,tid,dict(chrome_graphics_pipeline=dict(step=step,**ids)))
trace=dict(metadata={'product-version':'152.0.7977.65-64-devel'},traceEvents=[
    event('r18-compositor-start',10),event('r18-compositor-end',1000),
    main('ProxyMain::BeginMainFrame','BEGIN_MAIN_FRAME',100,200),
    event('r18-draw-start:draw:1',120),event('r18-draw-end:draw:1',180),
    main('ProxyMain::BeginMainFrame::commit','COMMIT_ON_MAIN',220,2),main('ProxyImpl::Commit','COMMIT_ON_IMPL',230,10,3),
    main('LayerTreeHostImpl::ActivateSyncTree','ACTIVATE',250,5,3),main('MainFrame.Draw','DRAW',400,100,3),
    graphics('STEP_GENERATE_COMPOSITOR_FRAME',401,95,surface_frame_trace_id=sid),
    graphics('STEP_SUBMIT_COMPOSITOR_FRAME',430,20,surface_frame_trace_id=sid),
    graphics('STEP_SURFACE_AGGREGATION',510,5,display_trace_id=did,aggregated_surface_frame_trace_ids=[sid]),
    event('PipelineReporter',90,tid=3,ph='b',id2={'local':'0x1'},args=dict(frame_reporter=dict(surface_frame_trace_id=sid,display_trace_id=did,state='STATE_PRESENTED_ALL'))),
    event('PipelineReporter',550,tid=3,ph='e',id2={'local':'0x1'})])
raw=dict(traceComplete=dict(dataLossOccurred=False),draws=dict(frames=[dict(drawId='draw:1',ordinal=1,tick=1)]))
controls=[]
def check(name,change,expect):
    t,r=copy.deepcopy(trace),copy.deepcopy(raw);change(t,r)
    try:
        result=analyze(t,r)
        if isinstance(expect,str):raise AssertionError('Expected refusal '+expect)
        assert expect(result),name
    except ValueError as e:assert str(e)==expect,(name,str(e),expect)
    controls.append(dict(id=name,status='PASS'))
check('exact-large-integer-chain',lambda t,r:None,lambda v:v['summary']['drawsWithReportedDisplayFeedback']==1 and v['draws'][0]['mainFrameId']==mid)
check('data-loss-refusal',lambda t,r:r['traceComplete'].update(dataLossOccurred=True),'TRACE_DATA_LOSS')
check('version-refusal',lambda t,r:t['metadata'].update({'product-version':'unknown'}),'UNREVIEWED_CHROMIUM_VERSION')
check('float-id-refusal',lambda t,r:t['traceEvents'][2]['args']['main_frame_pipeline'].update(main_frame_id=float(mid)),'INEXACT_MAIN_FRAME_ID')
check('duplicate-mark-refusal',lambda t,r:t['traceEvents'].append(copy.deepcopy(t['traceEvents'][3])),'DUPLICATE_DRAW_MARK')
check('foreign-draw-refusal',lambda t,r:t['traceEvents'][3].update(name='r18-draw-start:foreign'),'FOREIGN_DRAW_MARK')
check('mark-owner-refusal',lambda t,r:t['traceEvents'][3].update(pid=7),'DRAW_MARK_OWNER')
check('reverse-mark-refusal',lambda t,r:t['traceEvents'][3].update(ts=190),'DRAW_MARK_ORDER')
check('ambiguous-main-refusal',lambda t,r:t['traceEvents'].append(copy.deepcopy(t['traceEvents'][2])),'AMBIGUOUS_MAIN_SCOPE')
check('duplicate-commit-refusal',lambda t,r:t['traceEvents'].append(copy.deepcopy(t['traceEvents'][5])),'AMBIGUOUS_MAIN_CHAIN')
check('duplicate-generate-refusal',lambda t,r:t['traceEvents'].append(copy.deepcopy(t['traceEvents'][9])),'GENERATE_SCOPE_AMBIGUOUS')
check('duplicate-submit-refusal',lambda t,r:t['traceEvents'].append(copy.deepcopy(t['traceEvents'][10])),'SUBMIT_SCOPE_AMBIGUOUS')
check('reporter-track-collision',lambda t,r:t['traceEvents'].append(copy.deepcopy(t['traceEvents'][12])),'REPORTER_TRACK_COLLISION')
check('unpaired-reporter-refusal',lambda t,r:t['traceEvents'].pop(),'UNPAIRED_MEASURED_REPORTER')
check('missing-activation-kept',lambda t,r:t['traceEvents'].pop(7),lambda v:v['summary']['statuses']=={'INCOMPLETE_MAIN_CHAIN':1})
check('no-nearest-main-guess',lambda t,r:t['traceEvents'][2].update(ts=101, dur=10),lambda v:v['summary']['statuses']=={'OUTSIDE_BEGIN_MAIN_FRAME':1})
check('equal-microsecond-boundary-kept',lambda t,r:t['traceEvents'][9].update(ts=400),lambda v:v['summary']['statuses']=={'INCOMPLETE_STRICT_SURFACE_CHAIN':1})
check('missing-aggregation-not-presented',lambda t,r:t['traceEvents'].pop(11),lambda v:v['summary']['drawsWithReportedDisplayFeedback']==0)
check('reporter-origin-not-surface-identity',lambda t,r:t['traceEvents'][12]['args']['frame_reporter'].update(surface_frame_trace_id=sid+7),lambda v:v['summary']['drawsWithReportedDisplayFeedback']==1)
check('foreign-display-not-associated',lambda t,r:t['traceEvents'][12]['args']['frame_reporter'].update(display_trace_id=did+7),lambda v:v['summary']['drawsWithReportedDisplayFeedback']==0)

gate_path=bind(ROOT/'artifacts/engine-functional/R18/draw-compositor-trace/run-DmJNSO/result.json');gate=read(gate_path)
assert gate['status']=='PASS' and len(gate['cases'])==1 and gate['failures']==gate['skips']==gate['changedInputs']==[]
for p,h in {**gate['hashes'],**gate['artifactHashes']}.items():bind(p,h)
prepared_path=bind(ROOT/'artifacts/engine-functional/r18-draw-compositor-trace/prepared-8oqDBS/prepared.json');prepared=read(prepared_path)
for p,h in prepared['bindings'].items():bind(p,h)
raw_path=Path(gate['cases'][0]['details']['receipt']);actual=read(raw_path);assert actual['status']=='PASS'
assert actual['retirement']['alive']==[] and actual['exit']==dict(code=0,signal=None)
ledger=actual['ledger']['report'];assert ledger['closed'] and ledger['status']=='COMPLETE' and not ledger['omitted'] and ledger['failure'] is None
assert [r['tick'] for r in ledger['commits']]==list(range(ledger['beforeTick']+1,ledger['afterTick']+1))
assert all(0<=d['tick']<=d['committedThrough']<=ledger['afterTick'] for d in actual['draws']['frames'])
assert actual['draws']['owner']['session']==ledger['session'] and actual['draws']['owner']['revision']==ledger['revision']
trace_path=bind(actual['trace']['path'],actual['trace']['sha256']);data=read(trace_path)
result=analyze(data,actual);assert result['summary']['markedDraws']==365
assert result['summary']['statuses']==dict(EXACT_MAIN_FRAME_SURFACE_CHAIN=308,INCOMPLETE_STRICT_SURFACE_CHAIN=57)
assert result['summary']['drawsWithReportedDisplayFeedback']==308
assert len(result['unmarkedDrawIds'])==605
source_root=raw_path.parent/'upstream';sources=[]
for p in source_root.glob('*.cc'):
    bind(p);sources.append(dict(**ref(p),url='https://raw.githubusercontent.com/chromium/chromium/152.0.7977.65/'+('third_party/blink/renderer/core/html/canvas/' if p.name=='html_canvas_element.cc' else 'cc/metrics/' if p.name=='compositor_frame_reporter.cc' else 'cc/trees/')+p.name))
for p in [Path(__file__),Path(__file__).with_name('r18_draw_compositor_bridge.py')]:bind(p)
out=Path(tempfile.mkdtemp(prefix='verified-',dir=ROOT/'artifacts/engine-functional/r18-draw-compositor-trace'))
rows=out/'association.json';rows.write_text(json.dumps(result,indent=2)+'\n');bind(rows)
record=dict(identity='r18-current-draw-compositor-association/1',status='PASS_SCOPED_ASSOCIATION_PARTIAL_COVERAGE',
    originalCases=['P90-02-C4','P91-02-C1','P92-01-C4'],gate=ref(gate_path),prepared=ref(prepared_path),raw=ref(raw_path),trace=ref(trace_path),association=ref(rows),
    summary=dict(**result['summary'],controls=len(controls),allObservedDraws=970,orderedCommits=744,retiredProcessOwners=actual['retirement']['checked']),controls=controls,
    upstream=sources,sourceReview='ProxyMain::BeginMainFrame brackets the main lifecycle and carries trace_id. ProxyImpl::DrawInternal emits active_tree trace_id in MainFrame.Draw and a nested generate scope using CurrentBeginFrameArgs.trace_id; submission carries that same surface trace. CompositorFrameReporter emits its ORIGINAL BeginFrame surface ID and presentation feedback display ID. These are not necessarily the same surface that the display aggregated. The join therefore requires actual aggregation membership and exact feedback display ID. All forked/origin-surface mismatches remain recorded. Unique same-thread strict function containment is source-supported scheduling association; it is not an independently observed WebGL buffer/content token.',
    limits=['57of365 marked draws lack strict inner microsecond scope association; no tolerance/nearest/order guess used. All57remain incomplete.',
        '308exact scheduling/display-feedback chains do not independently prove actual game-canvas buffer content, OS present or physical visible response. Reported feedback is not scanout.',
        '8second traced interval is below600/3600/3qualification and observation overhead is unqualified. No frame-budget or memory PASS.',
        '605other observed draws occurred outside captured marks; all remain in raw data. Trace draining continued the ordinary runtime and is not part of the marker interval.',
        'Upstream tag matches trace product-version; it is not full Electron binary-source attestation.'],
    preservedAnalysisFailures=['Initial analyzer incorrectly demanded every reporter origin surface occur in its presentation display. Forked/normal reporters require distinct origin and actual-aggregation handling; initial source preserved as bridge-before-fork-handling.py.',
        'Initial strict generate-scope absence was a blanket exception. It is now an explicit incomplete row; no raw timestamp changed or tolerance relaxed.'],
    next='Do not repeat this capture. Resolve strict timestamp-boundary ambiguity from lossless trace timestamps or explicit execution-scope identity, and establish canvas-content to main-frame transfer before claiming drawn Tick at presentation. Keep existing direct compositor IDs and all unresolved rows; GPU admin capture stays deferred.',
    bindings=bindings,qualification='NOT_RUN',formalAdmission=False)
(out/'record.json').write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(record=ref(out/'record.json'),summary=record['summary'])))
