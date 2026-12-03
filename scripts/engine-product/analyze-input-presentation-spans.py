"""Classify existing host-clock fence and ready spans, without GPU-clock subtraction."""
import bisect,copy,hashlib,json,math,pathlib,statistics,sys
read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
def sha(p):
 with open(p,'rb')as f:return hashlib.file_digest(f,'sha256').hexdigest()
def stats(v):
 a=sorted(v);return dict(samples=len(a),positive=sum(x>0 for x in a),p50=statistics.median(a),p95=a[math.ceil(len(a)*.95)-1],maximum=max(a),total=sum(a))
def union(spans):
 result=[]
 for lo,hi in sorted(spans):
  assert math.isfinite(lo)and math.isfinite(hi)and lo<=hi
  if lo==hi:continue
  if result and lo<=result[-1][1]:result[-1][1]=max(hi,result[-1][1])
  else:result.append([lo,hi])
 return result
def clipped(spans,lo,hi):return union((max(lo,a),min(hi,b))for a,b in spans if b>lo and a<hi)
def length(spans):return sum(b-a for a,b in spans)
def analyze(raw,stages):
 trace=raw['presentationInputTrace'];rows=trace['rows'];assert raw['status']=='PASS'and trace['overflow']==0 and len(raw['inputs'])==len(stages['samples'])==120
 assert all(a[1]<=b[1]for a,b in zip(rows,rows[1:]))
 gpu=trace['gpu'];assert gpu['status']=='MEASURED'and gpu['created']==gpu['deleted']==len(gpu['rows'])and gpu['live']==0 and not gpu['errors']
 animation={x['fenceId']for x in gpu['rows']};assert len(animation)==len(gpu['rows'])
 created={};validation={};completed={};draws=[];active=None
 for r in rows:
  if r[0]==5:assert active is None;active=r[1]
  elif r[0]==6:assert active is not None;draws.append((active,r[1],r[3],r[4]));active=None
  elif r[0]==1:assert r[2]not in created;created[r[2]]=r[1]
  elif r[0]==3:assert r[2]not in validation;validation[r[2]]=r[1]
  elif r[0]==4:assert r[2]not in completed;completed[r[2]]=r[1]
 assert active is None and len(created)==trace['candidates']and animation<=created.keys()
 assert validation.keys()==completed.keys()and completed.keys()<=created.keys()
 main=set(created)-animation
 # In the bound ordinary implementation the only other candidate constructor
 # is a main-frame completion fence, inside a successful RAF draw callback.
 for ident in main:assert any(a<=created[ident]<=b and pending==0 for a,b,tick,pending in draws)
 spans={k:[]for k in ['mainFenceUnobservedReadyMs','animationFenceUnobservedReadyMs','mainFenceValidationMs','animationValidationMs','preparedToRafMs']}
 terminal=[]
 for ident,start in created.items():
  kind='animation'if ident in animation else'main'
  if ident not in validation:terminal.append(dict(fenceId=ident,kind=kind,createdAt=start));continue
  assert start<=validation[ident]<=completed[ident]
  spans[kind+'FenceUnobservedReadyMs'].append((start,validation[ident]))
  spans['animationValidationMs'if kind=='animation'else'mainFenceValidationMs'].append((validation[ident],completed[ident]))
 drawStarts=[a for a,b,t,p in draws]
 for r in rows:
  if r[0]==8 and r[3]==1:
   at=bisect.bisect_left(drawStarts,r[1])
   if at<len(drawStarts):spans['preparedToRafMs'].append((r[1],drawStarts[at]))
 spans={k:union(v)for k,v in spans.items()};samples=[]
 for i,s in enumerate(stages['samples']):
  assert s['index']==i
  ack=raw['inputs'][i]['ack'];stores=[x for x in rows if x[0]==9 and x[4]==ack['inputSequence']];assert len(stores)==1
  store=stores[0];frame=next(x for x in rows if x[0]==10 and x[1]>=store[1]and x[3]>=store[3]);draw=next(x for x in rows if x[0]==6 and x[1]>=frame[1]and x[3]>=store[3]and x[4]==0)
  lo,hi=frame[1],draw[1];assert abs(hi-lo-s['frameToDrawMs'])<1e-6 and draw[3]==s['drawnTick']and store[3]==s['appliedTick']
  local={k:clipped(v,lo,hi)for k,v in spans.items()};covered=length(union(x for v in local.values()for x in v));assert covered<=hi-lo+1e-6
  samples.append(dict(index=i,frameToDrawMs=hi-lo,**{k:length(v)for k,v in local.items()},classifiedSpanUnionMs=covered,unclassifiedMs=max(0,hi-lo-covered),oldDrawsAfterStore=sum(x[0]==6 and x[4]==0 and x[3]<store[3]and lo<=x[1]<=hi for x in rows)))
 return dict(samples=samples,stages={k:stats([s[k]for s in samples])for k in samples[0]if k!='index'},fences=dict(main=len(main),animation=len(animation),terminalWithoutObservedValidation=terminal))
p=pathlib.Path(sys.argv[1]).resolve();stagePath=p.parent/'input-tail-stage-analysis.json';raw=read(p);stages=read(stagePath)
for path,h in stages['hashes'].items():assert sha(path)==h,path
result=analyze(raw,stages);negative=[]
for name,mutate in [('overflow',lambda r:r['presentationInputTrace'].__setitem__('overflow',1)),('foreign-animation-fence',lambda r:r['presentationInputTrace']['gpu']['rows'][0].__setitem__('fenceId',999999)),('duplicate-fence',lambda r:r['presentationInputTrace']['rows'].insert(1,next(x for x in r['presentationInputTrace']['rows']if x[0]==1)))]:
 bad=copy.deepcopy(raw);mutate(bad)
 try:analyze(bad,stages)
 except AssertionError:negative.append(name)
 else:raise AssertionError(name)
record=dict(identity='n08-input-presentation-spans/1',status='ALL120_HOST_SPANS_VALIDATED',raw=str(p),scope='Host-clock intervals from fence submission to first observed validation, not actual GPU execution or idle time. Ready-to-RAF intervals may overlap CPU work. Stage unions avoid double counting; quantiles must not be summed. Unobserved terminal fence validation remains explicit. Main identity additionally checked against successful RAF callback.',negativeControls=negative,**result,hashes={str(q):sha(q)for q in [p,stagePath,pathlib.Path(__file__).resolve()]})
out=p.parent/'input-presentation-spans.json';assert not out.exists();out.write_text(json.dumps(record,indent=2)+'\n',encoding='utf8');print(json.dumps({k:v for k,v in record.items()if k not in ['samples','hashes']}))
