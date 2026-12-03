"""Exact browser frame feedback joins; no inferred GPU or physical scanout times."""
import collections,copy,hashlib,json,math,pathlib,statistics,sys
read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
sha=lambda p:hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
folder=pathlib.Path(sys.argv[1]).resolve();raw=read(folder/'result.json');clock=read(folder/'fence-callback-analysis.json');trace=read(folder/'gpu-service-trace.json')
assert raw['status']=='PASS' and raw['retirement']==dict(checked=13,alive=[])
def stats(xs):
 xs=sorted(xs)
 return dict(samples=len(xs),mean=statistics.mean(xs),p50=statistics.median(xs),p95=xs[math.ceil(.95*len(xs))-1],maximum=xs[-1]) if xs else dict(samples=0)
def analyze(trace,raw,clock):
 es=[e for e in trace['traceEvents'] if (e.get('pid'),e.get('tid'))==(clock['renderer']['pid'],clock['renderer']['tid'])]
 lo=next(e['ts'] for e in es if e['name']=='n08-service-start');hi=next(e['ts'] for e in es if e['name']=='n08-service-end');assert lo<hi
 spans={};boundaries=[]
 for name in ['AnimationFrame','AnimationFrame::Render']:
  stack=[];rows=[]
  for e in sorted([e for e in es if e['name']==name and e['ph'] in ['b','e']],key=lambda e:e['ts']):
   if e['ph']=='b':
    assert not stack,('overlapping same-name browser track',name)
    stack.append(e)
   elif not stack:boundaries.append(dict(kind='unmatched-end',name=name,ts=e['ts']))
   else:
    first=stack.pop();assert first['id2']==e['id2'] and first['ts']<=e['ts'];rows.append(dict(begin=first,end=e))
  boundaries.extend(dict(kind='unmatched-start',name=name,ts=e['ts']) for e in stack);spans[name]=rows
 frames=spans['AnimationFrame'];ids=[f['begin']['args']['id'] for f in frames];assert len(ids)==len(set(ids))
 feedback={}
 for e in es:
  if e['name']=='AnimationFrame::Presentation':
   ident=e['args']['id'];assert ident not in feedback;feedback[ident]=e
 publications=[dict(index=i,tick=e[3],ts=e[1]*1000+clock['clock']['offsetUs']) for i,e in enumerate(raw['presentationInputTrace']['rows']) if e[0]==14 and lo<=e[1]*1000+clock['clock']['offsetUs']<=hi]
 result=[];missing=[];excluded=[];used=set()
 for f in frames:
  begin,end=f['begin'],f['end'];ident=begin['args']['id'];present=feedback.get(ident)
  if not present:missing.append(dict(id=ident,begin=begin['ts'],end=end['ts']));continue
  assert begin['id2']==present['id2']
  beforeId=begin['args']['animation_frame_timing_info']['begin_frame_id'];afterId=present['args']['begin_frame_id']
  assert beforeId['source_id']==afterId['source_id'] and afterId['sequence_number']>=beforeId['sequence_number']
  assert begin['ts']<=end['ts']<=present['ts']
  if begin['ts']<lo or present['ts']>hi:excluded.append(dict(id=ident,reason='boundary'));continue
  render=[r for r in spans['AnimationFrame::Render'] if begin['ts']<=r['begin']['ts']<=r['end']['ts']<=end['ts']];assert len(render)==1,len(render)
  render=render[0];rb,re=render['begin']['ts'],render['end']['ts']
  # Clock alignment has <=2us spread. Actual submission must be fully inside a render span.
  submitted=[p for p in publications if rb<=p['ts']<=re]
  assert not any(p['index'] in used for p in submitted);used.update(p['index'] for p in submitted)
  result.append(dict(id=ident,renderBeginFrameId=beforeId,presentBeginFrameId=afterId,beginFrameAdvance=afterId['sequence_number']-beforeId['sequence_number'],begin=begin['ts'],renderStart=rb,renderEnd=re,present=present['ts'],preRenderMs=(rb-begin['ts'])/1000,renderMs=(re-rb)/1000,renderEndToFeedbackMs=(present['ts']-re)/1000,beginToFeedbackMs=(present['ts']-begin['ts'])/1000,appPublications=submitted))
 assert result and all(b['present']>=a['present'] for a,b in zip(result,result[1:]))
 keys=['preRenderMs','renderMs','renderEndToFeedbackMs','beginToFeedbackMs']
 return dict(beginFrameAdvances=dict(collections.Counter(f['beginFrameAdvance'] for f in result)),windowMs=(hi-lo)/1000,frames=result,summary={k:stats([f[k] for f in result]) for k in keys},feedbackCadenceMs=stats([(b['present']-a['present'])/1000 for a,b in zip(result,result[1:])]),framesWithGamePublication=sum(bool(f['appPublications']) for f in result),framesWithoutGamePublication=sum(not f['appPublications'] for f in result),unassociatedPublications=[p for p in publications if p['index'] not in used],missingFeedback=missing,boundaryFrames=excluded,unmatchedSpans=boundaries)
result=analyze(trace,raw,clock);negative=[]
def event(t,name,phase=None):return next(e for e in t['traceEvents'] if e['name']==name and (phase is None or e['ph']==phase))
for name,mutate in [
 ('duplicate-feedback',lambda t:t['traceEvents'].append(copy.deepcopy(event(t,'AnimationFrame::Presentation')))),
 ('wrong-frame-identity',lambda t:event(t,'AnimationFrame::Presentation')['args']['begin_frame_id'].__setitem__('sequence_number',-1)),
 ('feedback-before-render',lambda t:event(t,'AnimationFrame::Presentation').__setitem__('ts',0)),
 ('wrong-track',lambda t:event(t,'AnimationFrame::Presentation').__setitem__('id2',{'local':'other'})),
 ('duplicate-frame-id',lambda t:next(e for e in t['traceEvents'] if e['name']=='AnimationFrame' and e['ph']=='b' and e is not event(t,'AnimationFrame','b'))['args'].__setitem__('id',event(t,'AnimationFrame','b')['args']['id'])),
]:
 t=copy.deepcopy(trace);mutate(t)
 try:analyze(t,raw,clock)
 except AssertionError:negative.append(name)
 else:raise AssertionError(name)
# Missing feedback is retained explicitly, not invented or accepted as zero delay.
t=copy.deepcopy(trace);target=result['frames'][0]['id'];t['traceEvents']=[e for e in t['traceEvents'] if not(e['name']=='AnimationFrame::Presentation' and e['args']['id']==target)];missing=analyze(t,raw,clock);assert len(missing['frames'])==len(result['frames'])-1 and any(f['id']==target for f in missing['missingFeedback'])
record=dict(identity='n08-browser-frame-feedback/1',status='EXACT_BROWSER_FRAME_FEEDBACK_JOINED_NOT_QUALIFIED',qualification='NOT_RUN',**result,negativeControls=negative,missingFeedbackControl=True,limitations=['First8input diagnostic with instrumentation; cannot qualify3600frames orallpresets.','Presentation feedback is browser-reported, not physicalscanout orphotons. Officialmain source is interpretive reference, not exactinstalledsource verification.','App kind14 containment proves GLsubmission occurred in browserRender span; it doesnot prove that particular gameTick was visible in compositor output. Frameswithoutgamepublication may present repeated gamepixels orStudio UIchanges.','Begin-to-feedback is pipeline latency; do not equate it withCPUcost,GPUelapsed orfeedbackcadence. Noindependentquantiles added.','Missingfeedback,boundaryframes andunassociatedappsubmissions remainexplicit.'],hashes={str(p):sha(p) for p in [folder/'result.json',folder/'fence-callback-analysis.json',folder/'gpu-service-trace.json',pathlib.Path(__file__).resolve(),pathlib.Path('docs/development/contracts/N08-STABLE-CADENCE-PRESENTATION.json').resolve()]})
p=folder/'browser-frame-feedback-analysis.json';assert not p.exists();p.write_text(json.dumps(record,indent=2)+'\n',encoding='utf8');print(json.dumps({k:v for k,v in record.items() if k not in ['frames','hashes','limitations']}))
