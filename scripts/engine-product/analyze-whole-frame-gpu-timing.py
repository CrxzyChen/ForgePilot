"""Pair full submitted-frame queries with actual main fences, without clock subtraction."""
import copy,hashlib,json,math,pathlib,statistics,sys
read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
def sha(p):
 with open(p,'rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def stats(values):
 a=sorted(values)
 return dict(samples=len(a),p50=statistics.median(a),p95=a[math.ceil(len(a)*.95)-1],maximum=a[-1]) if a else dict(samples=0)
def validate(trace):
 assert trace['overflow']==0 and len(trace['rows'])<=16384
 rows=trace['rows'];assert all(a[1]<=b[1] for a,b in zip(rows,rows[1:]))
 main=trace['mainGpu'];assert main['scope']=='OPT_IN_ASYNC_SHADOW_MAIN_OVERLAY_COMPOSITE_NOT_BROWSER_OR_SCANOUT'
 assert not main['active'] and main['created']==main['deleted']+main['pending']
 assert main['deleted']==len(main['samples']) and main['samples']
 assert trace['mainGpuRetirement']==dict(created=main['created'],deleted=main['created'],pending=0,active=False,disposed=True)
 animation={r['fenceId'] for r in trace['gpu']['rows']};frames={};fences={};callback=None;presented=[];created=[]
 for kind,at,identity,value,extra in rows:
  if kind in (5,7):
   assert callback is None;callback=kind;presented=[];created=[]
  elif kind in (6,8):
   assert callback=={6:5,8:7}[kind]
   if presented:
    assert kind==6 and extra==0 and len(presented)==1
    f=frames[presented[0]];assert f['tick']==value
    following=[i for i in created if fences[i]['created']>=f['present'] and i not in animation]
    if f['submissions']:
     assert len(following)==1;f['fence']=following[0]
    else:assert not following
   callback=None
  elif kind==1:
   assert identity not in fences;fences[identity]=dict(created=at,polls=[])
   if callback==5:created.append(identity)
  elif kind==2 and identity in fences:
   assert value in (37146,37147,37148);fences[identity]['polls'].append(dict(at=at,status=value,callback=callback))
  elif kind==20:
   assert callback==5 and identity not in frames
   frames[identity]=dict(frame=identity,tick=value,begin=at)
  elif kind==21:
   assert callback==5 and identity in frames;f=frames[identity]
   assert 'end' not in f and f['tick']==value and at>=f['begin'];f['end']=at
  elif kind==22:
   assert callback==5 and identity in frames;f=frames[identity]
   assert 'present' not in f and f['tick']==value and at>=f['end'] and isinstance(extra,int) and extra>=0
   f.update(present=at,submissions=extra);presented.append(identity)
 assert len(frames)==main['created'] and callback is None
 measured=[];holds=[];unmatched=[];seen=set()
 for s in main['samples']:
  assert s['frame'] not in seen;seen.add(s['frame']);f=frames[s['frame']]
  assert s['tick']==f['tick'] and s['submissions']==f['submissions']
  assert isinstance(s['nanoseconds'],(float,int)) and math.isfinite(s['nanoseconds']) and s['nanoseconds']>=0 and s['milliseconds']==s['nanoseconds']/1e6
  if not s['submissions']:
   assert 'fence' not in f;holds.append(s);continue
  assert f['fence'] not in animation;fence=fences[f['fence']];polls=fence['polls']
  row=dict(frame=s['frame'],tick=s['tick'],submissions=s['submissions'],fence=f['fence'],gpuMs=s['milliseconds'],driverBracketWallMs=f['end']-f['begin'],queryEndToFenceCreatedMs=fence['created']-f['end'])
  if not polls or polls[-1]['status']==37147:
   unmatched.append(row);continue
  assert all(p['status']==37147 for p in polls[:-1])
  ready=polls[-1];assert ready['at']>=fence['created']
  row.update(firstObservedReadyMs=ready['at']-fence['created'],readyCallback='draw' if ready['callback']==5 else 'task',polls=len(polls),lastPendingToReadyGapMs=ready['at']-polls[-2]['at'] if len(polls)>1 else None)
  measured.append(row)
 assert measured
 return dict(measured=len(main['samples']),pairedFrames=measured,holds=len(holds),holdGpuMs=stats([s['milliseconds'] for s in holds]),measuredWithoutCompletedFence=unmatched,pendingQueries=main['pending'],retirement=trace['mainGpuRetirement'],summary={k:stats([r[k] for r in measured if r[k] is not None]) for k in ['gpuMs','driverBracketWallMs','queryEndToFenceCreatedMs','firstObservedReadyMs','lastPendingToReadyGapMs']},framesOver100msObserved=sum(r['firstObservedReadyMs']>100 for r in measured))
path=pathlib.Path(sys.argv[1]);raw=read(path);trace=raw['presentationInputTrace']
assert raw['status']=='PASS' and raw['retirement']==dict(checked=13,alive=[])
latency=read(path.parent/'input-latency-analysis.json');stages=read(path.parent/'input-tail-stage-analysis.json');animation=read(path.parent/'input-gpu-timing-analysis.json')
assert stages['status']=='ALL120_STAGES_VALIDATED' and animation['status']=='MEASURED_NOT_QUALIFIED'
for a in [latency,stages,animation]:
 for p,h in a['hashes'].items():assert sha(p)==h,p
result=validate(trace);negative=[]
def event(t,kind):return next(r for r in t['rows'] if r[0]==kind)
for name,mutate in [
 ('overflow',lambda t:t.__setitem__('overflow',1)),
 ('wrong-scope',lambda t:t['mainGpu'].__setitem__('scope','main-only')),
 ('live-query',lambda t:t['mainGpu'].__setitem__('active',True)),
 ('retirement-leak',lambda t:t['mainGpuRetirement'].__setitem__('deleted',0)),
 ('wrong-tick',lambda t:t['mainGpu']['samples'][0].__setitem__('tick',-1)),
 ('wrong-submissions',lambda t:t['mainGpu']['samples'][0].__setitem__('submissions',0)),
 ('negative-query',lambda t:t['mainGpu']['samples'][0].__setitem__('nanoseconds',-1)),
 ('missing-begin',lambda t:t['rows'].remove(event(t,20))),
 ('missing-end',lambda t:t['rows'].remove(event(t,21))),
 ('missing-present',lambda t:t['rows'].remove(event(t,22))),
 ('foreign-frame',lambda t:t['mainGpu']['samples'][0].__setitem__('frame',99999)),
 ('duplicate-frame',lambda t:t['mainGpu']['samples'][1].__setitem__('frame',t['mainGpu']['samples'][0]['frame']))]:
 bad=copy.deepcopy(trace);mutate(bad)
 try:validate(bad)
 except (AssertionError,KeyError):negative.append(name)
 else:raise AssertionError(name)
record=dict(identity='n08-whole-frame-gpu-analysis/1',status='FULL_SUBMISSION_GPU_AND_MAIN_FENCE_PAIRED_NOT_QUALIFIED',raw=str(path),traceRows=len(trace['rows']),inputBudget=latency['budget'],inputP95Ms=latency['upperBoundMs']['p95'],negativeControls=negative,**result,
 limits=['GPU interval covers async clear/shadow/main/selected2d/composite plus GPU command-stream gaps, not deformation, browser compositor or scanout.','Host intervals and GPU durations use different clocks and boundaries; never subtract them or claim a pure queue delay.','Extra diagnostic queries may perturb timing. Results do not qualify ordinary100msinput or fullframe16.7ms.','Main fence pairing requires query present then fence creation inside the same successful draw callback, excluding independently identified animation fences. Holds and incomplete terminal fences remain separate.'],
 hashes={str(p.resolve()):sha(p) for p in [path,path.parent/'input-latency-analysis.json',path.parent/'input-tail-stage-analysis.json',path.parent/'input-gpu-timing-analysis.json',pathlib.Path(__file__),pathlib.Path('docs/development/contracts/N08-WHOLE-FRAME-GPU-TIMING.json')]})
out=path.parent/'whole-frame-gpu-analysis.json';assert not out.exists();out.write_bytes((json.dumps(record,indent=2)+'\n').encode());print(json.dumps({k:v for k,v in record.items() if k not in ['pairedFrames','hashes']}))
