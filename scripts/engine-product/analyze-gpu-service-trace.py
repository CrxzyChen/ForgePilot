"""Bind Chromium flow IDs and explicit renderer marks; never infer a GPU clock."""
import copy,hashlib,json,math,pathlib,statistics,sys
read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
def sha(p):
 with open(p,'rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def stats(values):
 a=sorted(values);return dict(samples=len(a),p50=statistics.median(a),p95=a[math.ceil(len(a)*.95)-1],maximum=a[-1]) if a else None
def one(rows):
 assert len(rows)==1,('unique binding',len(rows));return rows[0]
def analyze(raw,trace,seal):
 assert raw['status']=='PASS' and len(raw['inputs'])==120
 scalar=raw['presentationInputTrace'];rows=scalar['rows']
 assert scalar['version']=='n08-presentation-fence-timeline/3' and scalar['capacity']==32768 and scalar['overflow']==0
 assert seal['status']=='SEALED' and not seal['dataLossOccurred'] and seal['bytes']<=33554432
 events=trace['traceEvents'];assert isinstance(events,list) and events
 marks=[e for e in events if e.get('cat')=='blink.user_timing' and e.get('name','').startswith('n08-')]
 names=[e['name'] for e in marks];assert len(names)==len(set(names))==len(seal['markers']['names'])<=4096
 assert set(names)==set(seal['markers']['names'])
 first=one([e for e in marks if e['name']=='n08-service-start']);last=one([e for e in marks if e['name']=='n08-service-end'])
 renderer=(first['pid'],first['tid']);assert all((e['pid'],e['tid'])==renderer for e in marks)
 assert one([e for e in events if e.get('name')=='thread_name' and (e['pid'],e['tid'])==renderer])['args']['name']=='CrRendererMain'
 assert one([e for e in events if e.get('name')=='process_name' and e['pid']==renderer[0]])['args']['name']=='Renderer'
 assert first['ts']<last['ts'];offsets=[];mapped={};input_marks={}
 for e in marks:
  data=e['args']['data'];detail=json.loads(data['detail']);start=data['startTime']
  assert all(math.isfinite(v) for v in [e['ts'],start])
  offsets.append(e['ts']-start*1000)
  name=e['name']
  if name.startswith('n08-fence-row:'):
   index=int(name.split(':')[1]);assert seal['markers']['firstRow']<=index<=seal['markers']['lastRow']
   row=rows[index];assert detail==dict(row=index,kind=row[0],fence=row[2],value=row[3])
   assert row[0] in [1,2,3,4] and row[2]>0 and abs(start-row[1])<1e-5
   mapped[index]=e
  elif name.startswith('n08-input-start:'):
   seq=int(name.split(':')[1]);assert detail==dict(inputSequence=seq) and 1<=seq<=20
   sample=raw['inputs'][seq-1];t=raw['inputRendererTimes'][seq-1]
   assert sample['ack']['inputSequence']==seq and abs(start-t['started'])<1e-5
   input_marks[seq]=e
 assert sorted(input_marks)==list(range(1,21)) and seal['markers']['inputs']==20
 expected={i for i,r in enumerate(rows) if seal['markers']['firstRow']<=i<=seal['markers']['lastRow'] and r[0] in [1,2,3,4] and r[2]>0}
 assert set(mapped)==expected
 # Chrome encodes supplied performance.mark startTime in its trace clock. This
 # mapping is checked on every explicit mark, not guessed from time origins.
 assert max(offsets)-min(offsets)<=2,('mark mapping variation us',max(offsets)-min(offsets))
 offset=statistics.median(offsets);lo,hi=first['ts'],last['ts']
 def key(e):
  if 'id2' in e:
   ids=e['id2'];assert len(ids)==1
   return (e['cat'],e['name'],next(iter(ids)),str(next(iter(ids.values()))),e['pid'] if 'local' in ids else 0)
  assert 'id' in e
  return (e['cat'],e['name'],'id',str(e['id']),0)
 flow_names=['GpuChannel::Flush','Scheduler::ScheduleTask','CommandBuffer::Flush']
 flows={};unmatched=[]
 for name in flow_names:
  selected=[e for e in events if e.get('name')==name and e.get('ph') in ['s','f']]
  starts={};ends={}
  for e in selected:
   target=starts if e['ph']=='s' else ends;k=key(e);assert k not in target;target[k]=e
  paired=[]
  for k in set(starts)|set(ends):
   a,b=starts.get(k),ends.get(k)
   if a is None or b is None:
    e=a or b;assert e['ts']<lo or e['ts']>hi,('unpaired interior flow',name,k)
    unmatched.append(dict(name=name,kind=e['ph'],at=e['ts'],id=str(k)));continue
   assert a['ts']<=b['ts']
   if lo<=a['ts']<=b['ts']<=hi:paired.append(dict(id=str(k),start=a['ts'],end=b['ts'],startPid=a['pid'],endPid=b['pid'],ms=(b['ts']-a['ts'])/1000))
  assert paired
  flows[name]=dict(count=len(paired),elapsedMs=stats(p['ms'] for p in paired),crossProcess=sum(p['startPid']!=p['endPid'] for p in paired),slowest=sorted(paired,key=lambda p:p['ms'],reverse=True)[:5])
 span_names=['ImplementationBase::WaitForCmd','CommandBufferProxyImpl::WaitForGetOffset','CommandBufferStub::OnAsyncFlush','Scheduler::RunTask']
 spans={};blocking=[]
 for name in span_names:
  selected=[e for e in events if e.get('ph')=='X' and e.get('name')==name and lo<=e['ts'] and e['ts']+e['dur']<=hi]
  assert selected and all(math.isfinite(e['dur']) and e['dur']>=0 for e in selected)
  spans[name]=dict(count=len(selected),wallMs=stats(e['dur']/1000 for e in selected),threadTimeExceedsWall=sum(e.get('tdur',0)>e['dur'] for e in selected))
  if name=='ImplementationBase::WaitForCmd':blocking=[e for e in selected if (e['pid'],e['tid'])==renderer]
 assert blocking
 blocking.sort(key=lambda e:e['ts']);assert all(a['ts']+a['dur']<=b['ts'] for a,b in zip(blocking,blocking[1:]))
 per_input=[]
 for seq,e in sorted(input_marks.items()):
  sample=raw['inputs'][seq-1];store=one([r for r in rows if r[0]==9 and r[4]==seq])
  draw=next(r for r in rows if r[0]==6 and r[1]>=store[1] and r[3]>=store[3] and r[4]==0)
  end=draw[1]*1000+offset;assert e['ts']<=end<=hi+2
  overlap=sum(max(0,min(end,x['ts']+x['dur'])-max(e['ts'],x['ts'])) for x in blocking)/1000
  total=(end-e['ts'])/1000;assert 0<=overlap<=total
  per_input.append(dict(inputSequence=seq,rendererInputToDrawMs=total,rendererCommandWaitWithinMs=overlap,commandWaitCalls=sum(x['ts']<end and x['ts']+x['dur']>e['ts'] for x in blocking),upperBoundMs=sample['upperBoundMs']))
 # Async service spans reuse local IDs: pair each ordered begin/end occurrence.
 service=[e for e in events if 'disabled-by-default-gpu.service' in e.get('cat','').split(',') and e.get('ph') in ['b','e']]
 active={};service_spans=[];service_boundary=[]
 for e in sorted(service,key=lambda x:x['ts']):
  k=key(e)
  if e['ph']=='b':assert k not in active;active[k]=e
  else:
   a=active.pop(k,None)
   if a is None:assert e['ts']<lo;service_boundary.append(e);continue
   assert e['ts']>=a['ts']
   if lo<=a['ts']<=e['ts']<=hi:service_spans.append(dict(name=a['name'],start=a['ts'],end=e['ts'],ms=(e['ts']-a['ts'])/1000))
 service_boundary.extend(active.values());assert all(e['ts']>hi for e in active.values())
 assert service_spans
 contexts={name:dict(count=len(rs),wallMs=stats(r['ms'] for r in rs)) for name in sorted({r['name'] for r in service_spans}) if (rs:=[r for r in service_spans if r['name']==name])}
 return dict(events=len(events),marks=len(marks),fenceMarks=len(mapped),renderer=dict(pid=renderer[0],tid=renderer[1]),windowMs=(hi-lo)/1000,
  markMapping=dict(method='Explicit Chrome performance.mark startTime on every marker',offsetUs=offset,maximumSpreadUs=max(offsets)-min(offsets)),flows=flows,unmatchedBoundaryFlows=unmatched,
  spans=spans,serviceContexts=contexts,serviceBoundaryEvents=service_boundary,inputs=per_input,rendererCommandWaitWithinInputMs=stats(s['rendererCommandWaitWithinMs'] for s in per_input),
  contextAttribution='No explicit mapping from WebGL service context names or command-buffer offsets to application fence IDs. These spans cannot prove a particular fence waited in a particular queue.')

path=pathlib.Path(sys.argv[1]).resolve();raw=read(path);trace_path=path.parent/'gpu-service-trace.json';trace=read(trace_path);seal=read(path.parent/'gpu-service-result.json')
result=analyze(raw,trace,seal);negative=[]
def marker(t,prefix):return next(e for e in t['traceEvents'] if e.get('name','').startswith(prefix))
def flow_end(t):
 lo=marker(t,'n08-service-start')['ts'];hi=marker(t,'n08-service-end')['ts']
 return next(e for e in t['traceEvents'] if e.get('name')=='GpuChannel::Flush' and e.get('ph')=='f' and lo+10000<e['ts']<hi-10000)
for name,mutate in [
 ('missing-marker',lambda r,t,s:t['traceEvents'].remove(marker(t,'n08-fence-row:'))),
 ('duplicate-marker',lambda r,t,s:t['traceEvents'].append(copy.deepcopy(marker(t,'n08-input-start:')))),
 ('foreign-marker-row',lambda r,t,s:marker(t,'n08-fence-row:')['args']['data'].__setitem__('detail','{"row":999999,"kind":2,"fence":1,"value":0}')),
 ('wrong-input-time',lambda r,t,s:marker(t,'n08-input-start:')['args']['data'].__setitem__('startTime',0)),
 ('wrong-trace-clock',lambda r,t,s:marker(t,'n08-fence-row:').__setitem__('ts',0)),
 ('reported-data-loss',lambda r,t,s:s.__setitem__('dataLossOccurred',True)),
 ('scalar-overflow',lambda r,t,s:r['presentationInputTrace'].__setitem__('overflow',1)),
 ('wrong-renderer-thread',lambda r,t,s:marker(t,'n08-input-start:').__setitem__('tid',0)),
 ('missing-interior-flow-end',lambda r,t,s:t['traceEvents'].remove(flow_end(t))),
 ('duplicate-flow-end',lambda r,t,s:t['traceEvents'].append(copy.deepcopy(flow_end(t)))),
 ('reversed-flow-time',lambda r,t,s:flow_end(t).__setitem__('ts',0)),
]:
 bad_raw,bad_trace,bad_seal=copy.deepcopy(raw),copy.deepcopy(trace),copy.deepcopy(seal);mutate(bad_raw,bad_trace,bad_seal)
 try:analyze(bad_raw,bad_trace,bad_seal)
 except AssertionError:negative.append(name)
 else:raise AssertionError(name)
hashes={str(p):sha(p) for p in [path,trace_path,path.parent/'gpu-service-config.json',path.parent/'gpu-service-result.json',pathlib.Path(__file__).resolve(),pathlib.Path('docs/development/contracts/N08-GPU-SERVICE-TRACE.json').resolve()]}
for name in ['input-latency-analysis','input-tail-stage-analysis','input-gpu-timing-analysis','candidate-latency-analysis']:
 p=path.parent/(name+'.json');a=read(p);hashes[str(p)]=sha(p)
 for source,h in a['hashes'].items():assert sha(source)==h;hashes[source]=h
record=dict(identity='n08-gpu-service-analysis/1',status='BOUNDED_SERVICE_FLOWS_AND_RENDERER_MARKS_VALIDATED',qualification='NOT_RUN',raw=str(path),negativeControls=negative,**result,
 limitations=['First20input diagnostic only, with instrumentation overhead. Original120input budget outcome remains separate.',
 'Flow elapsed and service X/b-e spans are Chrome wall intervals, not hardwareGPUelapsed. ThreadCPUtime anomalies are counted and never used for subtraction.',
 'Nested command waits and service/task spans are not added. Explicitmarkmapping links Chrome timestamps to scalar events; it is not physicalscanout calibration.',
 'GPU timerresult availability does not imply WebGL fence completion. No per-fence decoder/query identity is exposed by this collection.'],hashes=hashes)
out=path.parent/'gpu-service-analysis.json'
with out.open('x',encoding='utf8') as f:json.dump(record,f,ensure_ascii=False,indent=2)
print(json.dumps({k:record[k] for k in ['status','events','marks','windowMs','markMapping','flows','spans','rendererCommandWaitWithinInputMs','contextAttribution','negativeControls']}))
