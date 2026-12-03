"""Disjoint trace-backed attribution; message residual is not deserialization."""
import collections,hashlib,json,pathlib,sys,bisect
folder=pathlib.Path(sys.argv[1]).resolve();read=lambda p:json.loads(p.read_text(encoding='utf8'));sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
a=read(folder/'fence-callback-analysis.json');t=read(folder/'gpu-service-trace.json');cpu=read(folder/'cache-task.cpuprofile');prior=read(folder/'cache-task-cpu-analysis.json')
for p,h in prior['hashes'].items():assert sha(pathlib.Path(p))==h

def union(rows):
 out=[]
 for lo,hi in sorted(rows):
  assert hi>=lo
  if hi==lo:continue
  if out and lo<=out[-1][1]:out[-1][1]=max(hi,out[-1][1])
  else:out.append([lo,hi])
 return out
waits=union([(s['cacheTaskEnd']-s['cacheWaitMs']*1000,s['cacheTaskEnd']) for s in a['segments']])
def intersect(xs,ys):
 out=[];i=j=0
 while i<len(xs) and j<len(ys):
  lo=max(xs[i][0],ys[j][0]);hi=min(xs[i][1],ys[j][1])
  if lo<hi:out.append([lo,hi])
  if xs[i][1]<ys[j][1]:i+=1
  else:j+=1
 return out
nodes={n['id']:n for n in cpu['nodes']};cursor=cpu['startTime'];high=cursor;program=[]
for sample,delta in zip(cpu['samples'],cpu['timeDeltas']):
 nxt=cursor+delta
 if nxt>=cursor and cursor>=high and nodes[sample]['callFrame']['functionName']=='(program)':program.append([cursor,nxt])
 high=max(high,nxt);cursor=nxt
program=intersect(union(program),waits);assert abs(sum(y-x for x,y in program)/1000-280.63199945068357)<.001
es=[e for e in t['traceEvents'] if e.get('pid')==a['renderer']['pid'] and e.get('tid')==a['renderer']['tid'] and e.get('ph')=='X' and e.get('dur',0)>0]

def category(e):
 n=e['name']
 if n in ['MinorGC','MajorGC'] or n.startswith('V8.GC') or (n=='ThreadControllerImpl::RunTask' and any(x in e.get('args',{}).get('src_file','') for x in ['cppgc','v8/src/heap/'])):return 0,'gc'
 if any(s in n.lower() for s in ['deserialize','deserializ']):return 1,'explicit-deserialization'
 if n in ['ImplementationBase::WaitForCmd','CommandBufferHelper::Finish','CommandBufferProxyImpl::WaitForGetOffset']:return 2,'gpu-command-synchronous-wait'
 if n.startswith(('GLES2','WebGL','CommandBuffer','RasterImplementation')):return 3,'gpu-client-other'
 if n in ['Layerize','Layout','Paint','PrePaint','UpdateLayoutTree','HitTest']:return 4,'browser-layout-paint'
 if n=='FunctionCall':return 5,'inside-js-callback-unresolved-native'
 if n in ['Receive mojo message','Receive mojo reply']:return 6,'mojo-dispatch-residual-not-deserialization'
 if n=='SimpleWatcher::OnHandleReady':return 7,'handle-watcher-residual'
 if n=='ThreadControllerImpl::RunTask':return 9,'browser-task-residual'
 return 8,'other-traced-native'

def partition(windows):
 edges=[];events={}
 for i,e in enumerate(es):
  events[i]=e
  for lo,hi in intersect([[e['ts'],e['ts']+e['dur']]],windows):edges.append((lo,1,i));edges.append((hi,-1,i))
 for i,(lo,hi) in enumerate(windows):edges.append((lo,1,-i-1));edges.append((hi,-1,-i-1))
 active=set();inside=set();counts=collections.defaultdict(float);details=collections.defaultdict(float);last=None
 for at,mode,i in sorted(edges):
  if last is not None and at>last and inside:
   if active:
    chosen=min(active,key=lambda i:(category(events[i])[0],events[i]['dur'],-events[i]['ts']));e=events[chosen];label=category(e)[1]
    info=e.get('args',{});name=e['name']
    if name=='Receive mojo message':name+=':'+info.get('chrome_mojo_event_info',{}).get('mojo_interface_tag','unknown')
    if name=='FunctionCall':name+=':'+json.dumps({k:v for k,v in info.get('data',{}).items() if k in ['functionName','url','lineNumber','columnNumber']},sort_keys=True)
    if name=='ThreadControllerImpl::RunTask':name+=':'+json.dumps(info,sort_keys=True)
   else:label=name='untraced'
   counts[label]+=(at-last)/1000;details[(label,name)]+=(at-last)/1000
  target=inside if i<0 else active
  if mode==1:target.add(i)
  else:target.remove(i)
  last=at
 total=sum(hi-lo for lo,hi in windows)/1000;assert abs(sum(counts.values())-total)<.00001
 return dict(totalMs=total,exclusiveMs=dict(counts),details=[dict(category=k[0],event=k[1],ms=v) for k,v in sorted(details.items(),key=lambda x:-x[1])])
raw=[]
for name in ['MinorGC','MajorGC','ImplementationBase::WaitForCmd','GLES2::GetGLError','GLES2Implementation::GetBooleanv','Receive mojo message']:
 selected=[e for e in es if e['name']==name];raw.append(dict(name=name,count=len(selected),wallMs=sum(e['dur'] for e in selected)/1000,threadCpuMs=sum(e.get('tdur',0) for e in selected)/1000,cacheOverlapMs=sum(hi-lo for lo,hi in intersect(union([[e['ts'],e['ts']+e['dur']] for e in selected]),waits))/1000))
negative=[]
assert union([[0,5],[2,4],[5,6]])==[[0,6]];negative.append('nested-events-unioned-not-added')
assert intersect([[0,4],[8,10]],[[2,9]])==[[2,4],[8,9]];negative.append('disjoint-window-clipping')
for name,expected in [('Receive mojo message','mojo-dispatch-residual-not-deserialization'),('FunctionCall','inside-js-callback-unresolved-native'),('MinorGC','gc'),('ImplementationBase::WaitForCmd','gpu-command-synchronous-wait')]:assert category(dict(name=name))[1]==expected;negative.append(name)
try:union([[2,1]])
except AssertionError:pass
else:raise AssertionError('Reversed-window negative control')
result=dict(identity='n08-native-cache-work/1',status='DISJOINT_TRACE_OVERLAP_ATTRIBUTED',qualification='NOT_RUN',renderer=a['renderer'],windowMs=a['windowMs'],cacheWait=partition(waits),programSamples=partition(program),rawNestedEventsNotAdditive=raw,explicitDeserializationEvents=sum(category(e)[1]=='explicit-deserialization' for e in es),algorithmChecks=negative,negativeControls=['reversed-window-rejected'],limitations=['Sample overlap is not exact CPU instruction attribution; sampling brackets and exclusions inherited unchanged.','Mojo dispatch includes work other than decoding; without explicit deserialize spans it is only a residual upper bound.','GPU command synchronous wait is renderer client wall time, not GPU execution or specific driver duration. tdur is recorded thread CPU, not a prorated cache-window CPU estimate.','Category priority makes exclusive wall-time partition; detail names describe enclosing trace scope, not inferred cause.'],hashes={str(p):sha(p) for p in [folder/'fence-callback-analysis.json',folder/'gpu-service-trace.json',folder/'cache-task.cpuprofile',folder/'cache-task-cpu-analysis.json',pathlib.Path(__file__).resolve()]})
out=folder/'native-cache-work-analysis.json';assert not out.exists();out.write_text(json.dumps(result,indent=2)+'\n',encoding='utf8');print(json.dumps(dict(path=str(out),cacheWait=result['cacheWait']['exclusiveMs'],program=result['programSamples']['exclusiveMs'],events=raw)))
