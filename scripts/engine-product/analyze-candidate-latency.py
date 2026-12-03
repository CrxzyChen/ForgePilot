"""Pair actual candidate boundaries and input application on one renderer clock."""
import copy,hashlib,json,math,pathlib,statistics,sys
def sha(p):
 with open(p,'rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def stats(values):
 v=sorted(values)
 return dict(samples=len(v),p50=statistics.median(v),p95=v[math.ceil(len(v)*.95)-1],maximum=v[-1]) if v else dict(samples=0)
def analyze(raw):
 trace=raw['presentationInputTrace'];rows=trace['rows']
 assert raw['status']=='PASS' and len(raw['inputs'])==len(raw['inputRendererTimes'])==120
 assert trace['version']=='n08-presentation-fence-timeline/3' and trace['capacity']==32768
 assert trace['overflow']==0 and len(rows)<=32768 and all(len(r)==5 and all(isinstance(v,(int,float)) and math.isfinite(v) for v in r) for r in rows)
 assert all(a[1]<=b[1] for a,b in zip(rows,rows[1:]))
 gpu={r['fenceId']:r for r in trace['gpu']['rows']};assert len(gpu)==len(trace['gpu']['rows']) and gpu
 active=None;completed=[];boundary=[];canceled=[];seen_start=False;callback=None;created=set();candidate_by_end={}
 for ordinal,r in enumerate(rows):
  kind,at,a,b,c=r
  if kind in (5,7):assert callback is None;callback=kind
  elif kind in (6,8):assert callback=={6:5,8:7}[kind];callback=None
  elif kind==1:
   assert a not in created;created.add(a)
   if a in gpu:
    assert active is not None
    active['gpuFences'].append(a)
  elif kind==16:
   assert active is None and callback in (5,7)
   seen_start=True;active=dict(tick=a,sequence=b,start=at,startRow=ordinal,startedIn='raf' if callback==5 else 'prepare',ready=None,gpuFences=[])
  elif kind==17:
   if active is None:
    assert not seen_start;boundary.append(dict(kind=kind,tick=a,sequence=b,at=at));continue
   assert (active['tick'],active['sequence'])==(a,b) and active['ready'] is None
   active['ready']=at;active['readyRow']=ordinal;active['readyIn']='raf' if callback==5 else 'prepare'
  elif kind==18:
   assert callback==5
   if active is None:
    assert not seen_start;boundary.append(dict(kind=kind,tick=a,sequence=c,at=at));continue
   assert (active['tick'],active['sequence'])==(a,c) and active['ready'] is not None and b>=a
   active.update(published=at,publishedRow=ordinal,latestRequestedTick=b,prepareMs=active['ready']-active['start'],readyToPublicationMs=at-active['ready'],elapsedMs=at-active['start'])
   assert min(active['prepareMs'],active['readyToPublicationMs'])>=0
   completed.append(active);candidate_by_end[ordinal]=active;active=None
  elif kind==19:
   assert active is not None and (active['tick'],active['sequence'])==(a,b)
   active.update(canceled=at,canceledReady=bool(c));canceled.append(active);active=None
 assert set(gpu)<=created and not canceled
 assert completed and len(completed)==sum(r[0]==18 for r in rows)-sum(r['kind']==18 for r in boundary)
 samples=[]
 for index,(sample,t) in enumerate(zip(raw['inputs'],raw['inputRendererTimes'])):
  assert sample['index']==index and sample['ack']['tick']==t['tick']
  stores=[r for r in rows if r[0]==9 and r[4]==sample['ack']['inputSequence']];assert len(stores)==1
  store=stores[0];assert store[1]>=t['started'] and store[3]>t['tick']
  frame=next(r for r in rows if r[0]==10 and r[1]>=store[1] and r[3]>=store[3])
  draw_ordinal=next(i for i,r in enumerate(rows) if r[0]==6 and r[1]>=frame[1] and r[3]>=store[3] and r[4]==0)
  draw=rows[draw_ordinal]
  # Publication must belong to this actual successful RAF; do not infer a start
  # from fence creation or assume a retained-pixel hold performed a transaction.
  prior=draw_ordinal-1
  while prior>=0 and rows[prior][0]!=5:prior-=1
  ends=[i for i in candidate_by_end if prior<i<draw_ordinal];assert len(ends)==1,(index,'publication not observed')
  target=candidate_by_end[ends[0]];assert target['tick']==draw[3] and target['start']>=frame[1]
  old=[c for c in completed if frame[1]<=c['published']<target['start'] and c['tick']<store[3]]
  waits=[r for r in rows if r[0]==15 and frame[1]<=r[1]<=target['start']]
  partition=[target['start']-frame[1],target['prepareMs'],target['readyToPublicationMs'],draw[1]-target['published']]
  assert min(partition)>=0 and abs(sum(partition)-(draw[1]-frame[1]))<.001
  samples.append(dict(index=index,appliedTick=store[3],drawnTick=draw[3],frameAt=frame[1],drawAt=draw[1],candidateStart=target['start'],candidateReady=target['ready'],publicationAt=target['published'],startedIn=target['startedIn'],readyIn=target['readyIn'],animationGpu=bool(target['gpuFences']),gpuFences=target['gpuFences'],upperBoundMs=sample['upperBoundMs'],frameToStartMs=partition[0],startToReadyMs=partition[1],readyToPublicationMs=partition[2],publicationToDrawEndMs=partition[3],frameToDrawMs=draw[1]-frame[1],oldPublications=[dict(tick=c['tick'],start=c['start'],ready=c['ready'],published=c['published'],animationGpu=bool(c['gpuFences']),readyBeforeInputFrame=c['ready']<=frame[1]) for c in old],mainPendingPolls=len(waits)))
 keys=['frameToStartMs','startToReadyMs','readyToPublicationMs','frameToDrawMs']
 groups={}
 for name,choose in [('all',lambda s:True),('animation',lambda s:s['animationGpu']),('no-animation-submission',lambda s:not s['animationGpu']),('old-frame-published',lambda s:bool(s['oldPublications'])),('no-old-frame-published',lambda s:not s['oldPublications'])]:
  selected=[s for s in samples if choose(s)];groups[name]={k:stats([s[k] for s in selected]) for k in keys}
 return dict(completedCandidates=len(completed),candidateStarts=sum(r[0]==16 for r in rows),startedIn={k:sum(c['startedIn']==k for c in completed) for k in ['raf','prepare']},initialBoundary=boundary,trailingCandidate=active,cancellations=canceled,samples=samples,groups=groups,oldPublications=dict(inputs=sum(bool(s['oldPublications']) for s in samples),total=sum(len(s['oldPublications']) for s in samples),withAnimation=sum(c['animationGpu'] for s in samples for c in s['oldPublications']),alreadyReady=sum(c['readyBeforeInputFrame'] for s in samples for c in s['oldPublications'])),slowest=sorted(samples,key=lambda s:s['frameToDrawMs'],reverse=True)[:12])
path=pathlib.Path(sys.argv[1]);raw=json.loads(path.read_text(encoding='utf8'));result=analyze(raw)
parent=path.parent/'input-latency-analysis.json';base=json.loads(parent.read_text(encoding='utf8'));assert base['status']=='COLLECTION_VALIDATED'
for p,h in base['hashes'].items():assert sha(p)==h,p
negative=[]
def remove_kind(r,kind):
 rows=r['presentationInputTrace']['rows'];i=[i for i,x in enumerate(rows) if x[0]==kind][2];rows.pop(i)
def mutate_kind(r,kind,slot):
 row=[x for x in r['presentationInputTrace']['rows'] if x[0]==kind][2];row[slot]+=123456
for name,mutate in [('missing-start',lambda r:remove_kind(r,16)),('missing-ready',lambda r:remove_kind(r,17)),('wrong-ready-sequence',lambda r:mutate_kind(r,17,3)),('wrong-publication-sequence',lambda r:mutate_kind(r,18,4)),('reversed-timestamp',lambda r:mutate_kind(r,17,1)),('overflow',lambda r:r['presentationInputTrace'].__setitem__('overflow',1)),('foreign-gpu-fence',lambda r:r['presentationInputTrace']['gpu']['rows'][0].__setitem__('fenceId',999999)),('wrong-input-sequence',lambda r:r['inputs'][-1]['ack'].__setitem__('inputSequence',999999))]:
 corrupted=copy.deepcopy(raw);mutate(corrupted)
 try:analyze(corrupted)
 except (AssertionError,StopIteration):negative.append(name)
 else:raise AssertionError(name)
contract=pathlib.Path('docs/development/contracts/N08-CANDIDATE-LATENCY.json');spec=json.loads(contract.read_text());hashes={str(p.resolve()):sha(p) for p in [path,parent,contract,pathlib.Path(__file__)]}
for r in spec['sources']:assert sha(r['path'])==r['sha256'];hashes[r['path']]=r['sha256']
record=dict(identity='n08-candidate-latency-analysis/1',status='ALL120_CANDIDATE_BOUNDARIES_PAIRED',raw=str(path.resolve()),inputBudget=base['budget'],inputP95Ms=base['upperBoundMs']['p95'],negativeControls=negative,scope='Actual same-renderer candidate intervals and input application. No pure GPU/CPU/idle attribution, no cross-clock subtraction; instrumentation does not qualify default performance.',**result,hashes=hashes)
out=path.parent/'candidate-latency-analysis.json';assert not out.exists();out.write_bytes((json.dumps(record,indent=2)+'\n').encode());print(json.dumps({k:v for k,v in record.items() if k not in ['samples','hashes','slowest']}))
