"""Verify all observed cutovers against the committed input and actual draw."""
import copy,hashlib,json,math,pathlib,statistics,sys
def sha(p):
 with open(p,'rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def stats(values):
 v=sorted(values);return dict(samples=len(v),p50=statistics.median(v),p95=v[math.ceil(len(v)*.95)-1],maximum=v[-1]) if v else dict(samples=0)
def analyze(raw,stages):
 rows=raw['presentationInputTrace']['rows'];assert raw['status']=='PASS' and raw['presentationInputTrace']['overflow']==0 and len(raw['inputs'])==len(stages['samples'])==120
 cuts=[r for r in rows if r[0]==13];assert cuts and all(r[2]<r[3] and r[4]==1 for r in cuts)
 covered=[];groups={'withCutover':[],'withoutCutover':[]}
 for sample in stages['samples']:
  i=sample['index'];start=raw['inputRendererTimes'][i]['started'];end=start+sample['inputToDrawMs'];selected=[r for r in cuts if start<=r[1]<=end]
  if selected:
   stores=[r for r in rows if r[0]==9 and r[4]==raw['inputs'][i]['ack']['inputSequence']];assert len(stores)==1;store=stores[0]
   assert len(selected)==1 and all(store[1]<=r[1] and r[2]<store[3]<=r[3]<=sample['drawnTick'] for r in selected)
   covered.extend(selected)
  groups['withCutover' if selected else 'withoutCutover'].append(sample)
 assert len(covered)==len(cuts)
 return dict(cutovers=len(cuts),rows=cuts,allReadyNeverWaitedAnimationGpu=True,allCommittedInputAndWholeLatestDraw=True,groups={name:{key:stats([s[key] for s in samples]) for key in ['upperBoundMs','inputToStoreMs','frameToDrawMs','measuredCallbackMs']} for name,samples in groups.items()})
p=pathlib.Path(sys.argv[1]);raw=json.loads(p.read_text(encoding='utf8'));stage_path=p.parent/'input-tail-stage-analysis.json';stages=json.loads(stage_path.read_text(encoding='utf8'));r=analyze(raw,stages)
negative=[]
for name,mutate in [('ever-waited-gpu',lambda a:a['presentationInputTrace']['rows'][next(i for i,x in enumerate(a['presentationInputTrace']['rows']) if x[0]==13)].__setitem__(4,3)),('backward-tick',lambda a:next(x for x in a['presentationInputTrace']['rows'] if x[0]==13).__setitem__(2,999999)),('no-cutover',lambda a:a['presentationInputTrace'].__setitem__('rows',[x for x in a['presentationInputTrace']['rows'] if x[0]!=13])),('overflow',lambda a:a['presentationInputTrace'].__setitem__('overflow',1))]:
 bad=copy.deepcopy(raw);mutate(bad)
 try:analyze(bad,stages)
 except AssertionError:negative.append(name)
 else:raise AssertionError(name)
record=dict(identity='n08-cpu-ready-cutover-analysis/1',status='ALL_OBSERVED_CUTOVERS_VALIDATED',raw=str(p.resolve()),scope='Conditional groups only: different inputs, not paired counterfactuals. No causal speedup/regression claim from group quantiles. Overall120input budget remains authoritative.',negativeControls=negative,**r,hashes={str(q.resolve()):sha(q) for q in [p,stage_path,pathlib.Path(__file__)]})
out=p.parent/'cpu-ready-cutover-analysis.json';assert not out.exists();out.write_bytes((json.dumps(record,indent=2)+'\n').encode());print(json.dumps({k:v for k,v in record.items() if k not in ['hashes','rows']}))
