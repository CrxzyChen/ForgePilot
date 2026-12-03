"""Validate passive task records against every original callback span."""
import copy,hashlib,json,math,pathlib,statistics,sys
read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
def sha(p):
 with open(p,'rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def stats(v):
 a=sorted(v);return dict(samples=len(a),p50=statistics.median(a),p95=a[math.ceil(len(a)*.95)-1],maximum=a[-1]) if a else dict(samples=0)
def validate(trace):
 q=trace['callbackQueue'];assert q['version']=='n08-callback-queue/1' and q['capacity']==4096 and q['overflow']==0 and len(q['rows'])<=4096
 assert q['startedAt']<=q['endedAt'];seen=set();completed=[];cancelled=[];pending=[]
 for r in q['rows']:
  assert isinstance(r['id'],int) and r['id'] not in seen;seen.add(r['id'])
  assert r['kind'] in ['frame','task'] and r['delay'] in ([0] if r['kind']=='frame' else [0,4])
  assert all(math.isfinite(r[k]) for k in ['queuedAt','startedAt','endedAt','cancelledAt'] if k in r)
  assert r['queuedAt']<=q['endedAt'] and (r['queuedAt']>=q['startedAt'] or r.get('startBoundary'))
  if 'cancelledAt'in r:
   assert 'startedAt' not in r and 'endedAt' not in r and r['queuedAt']<=r['cancelledAt']<=q['endedAt'];cancelled.append(r)
  elif 'endedAt'in r:
   assert r['queuedAt']<=r['startedAt']<=r['endedAt']<=q['endedAt'];completed.append(r)
  else:pending.append(r)
 spans={'frame':[],'task':[]};active=None
 for row in trace['rows']:
  if row[0] in (5,7):assert active is None;active=row
  elif row[0] in (6,8):
   assert active and active[0]=={6:5,8:7}[row[0]];spans['frame' if row[0]==6 else 'task'].append((active,row));active=None
 assert active is None
 for kind in ['frame','task']:
  jobs=sorted([r for r in completed if r['kind']==kind],key=lambda r:r['startedAt'])
  assert len(jobs)==len(spans[kind])
  for job,(start,end) in zip(jobs,spans[kind]):assert job['startedAt']<=start[1]<=end[1]<=job['endedAt']
 summary={}
 for kind,delay in [('frame',0),('task',0),('task',4)]:
  rows=[r for r in completed if r['kind']==kind and r['delay']==delay]
  summary[kind+str(delay)]=dict(waitMs=stats([r['startedAt']-r['queuedAt'] for r in rows]),callbackMs=stats([r['endedAt']-r['startedAt'] for r in rows]),requestedDelayMs=delay)
 return dict(jobs=len(q['rows']),completed=len(completed),cancelled=len(cancelled),pendingAtStop=pending,startBoundary=[r for r in q['rows'] if r.get('startBoundary')],summary=summary)
path=pathlib.Path(sys.argv[1]);raw=read(path);assert raw['status']=='PASS' and raw['retirement']==dict(checked=13,alive=[])
stagepath=path.parent/'input-tail-stage-analysis.json';stage=read(stagepath);assert stage['status']=='ALL120_STAGES_VALIDATED'
for p,h in stage['hashes'].items():assert sha(p)==h
trace=raw['presentationInputTrace'];result=validate(trace);negative=[]
for name,mutate in [('overflow',lambda t:t['callbackQueue'].__setitem__('overflow',1)),('duplicate-id',lambda t:t['callbackQueue']['rows'][1].__setitem__('id',t['callbackQueue']['rows'][0]['id'])),('wrong-delay',lambda t:t['callbackQueue']['rows'][0].__setitem__('delay',9)),('reversed-execution',lambda t:t['callbackQueue']['rows'][0].__setitem__('endedAt',-1)),('missing-job',lambda t:t['callbackQueue']['rows'].pop(0)),('false-cancel',lambda t:t['callbackQueue']['rows'][0].__setitem__('cancelledAt',t['callbackQueue']['rows'][0]['queuedAt'])),('missing-boundary',lambda t:t['callbackQueue']['rows'][0].pop('startBoundary'))]:
 bad=copy.deepcopy(trace);mutate(bad)
 try:validate(bad)
 except (AssertionError,KeyError):negative.append(name)
 else:raise AssertionError(name)
record=dict(identity='n08-callback-queue-analysis/1',status='ALL_CALLBACK_EXECUTIONS_PAIRED_NOT_QUALIFICATION',raw=str(path),negativeControls=negative,**result,limits=['RAF queue time includes normal vsync wait; timer queue includes requested delay. Neither establishes OS scheduling delay or timer clamp cause.','Initial queued-before-start and pending-at-stop jobs remain explicit.','Same renderer clock, passive instrumentation only. No fullGPU query added; original animation observer remains.'],hashes={str(p.resolve()):sha(p) for p in [path,stagepath,pathlib.Path(__file__),pathlib.Path('docs/development/contracts/N08-CALLBACK-QUEUE-TIMING.json')]})
out=path.parent/'callback-queue-analysis.json';assert not out.exists();out.write_bytes((json.dumps(record,indent=2)+'\n').encode());print(json.dumps({k:v for k,v in record.items() if k!='hashes'}))
