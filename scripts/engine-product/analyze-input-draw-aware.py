"""Compare real page readback observers without subtracting their costs."""
import copy,datetime,hashlib,json,math,pathlib,statistics,tempfile
root=pathlib.Path.cwd();base=root/'artifacts/engine-product/N08'
read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
hashes={}
def bind(p,expected=None):
 p=pathlib.Path(p).resolve()
 with p.open('rb') as f:h=hashlib.file_digest(f,'sha256').hexdigest()
 assert expected is None or h==expected,p
 hashes[str(p)]=h;return p
def stats(values):
 a=sorted(values);return dict(samples=len(a),p50=statistics.median(a),p95=a[math.ceil(len(a)*.95)-1],maximum=a[-1])
def validate(raw):
 assert raw['status']=='PASS' and len(raw['inputs'])==120
 rows=raw['presentationInputTrace']['rows'];assert raw['presentationInputTrace']['overflow']==0
 for sample in raw['inputs']:
  ready=sample['drawWait'];assert ready['version']=='n08-input-draw-wait/1'
  assert ready['targetTick']==sample['ack']['tick']<ready['renderTick'] and ready['pending'] is False
  assert isinstance(ready['notifications'],int) and ready['notifications']>=0
  assert ready['started']<=ready['ended']
  assert sample['startedAt']<=sample['ackedAt']<=sample['drawWaitStartedAt']<=sample['drawWaitEndedAt']<=sample['attempts'][0]['startedAt']<=sample['accepted']['completedAt']
  assert sample['drawWaitEndedAt']-sample['drawWaitStartedAt']+1>=ready['ended']-ready['started']
  assert abs(sample['upperBoundMs']-(sample['accepted']['completedAt']-sample['startedAt']))<1e-8
  draws=[r for r in rows if r[0]==6 and r[3]==ready['renderTick'] and r[4]==0 and r[1]<=ready['ended']]
  assert draws
 return dict(waitRoundTripMs=stats(s['drawWaitEndedAt']-s['drawWaitStartedAt'] for s in raw['inputs']),readinessWaitMs=stats(s['drawWait']['ended']-s['drawWait']['started'] for s in raw['inputs']),notifications=stats(s['drawWait']['notifications'] for s in raw['inputs']))
windows=[];aware=None
for label,folder,gateid in [('draw-aware','capture-EFNqUe','run-G7ATRF'),('original-control','capture-cXRI07','run-2vSfpl')]:
 p=bind(base/'input-capture-page-prepared-UqUqJE'/folder/'result.json');raw=read(p)
 gp=bind(root/'artifacts/engine-functional/N08/input-tail-trace'/gateid/'result.json');g=read(gp)
 assert g['status']=='PASS' and len(g['cases'])==1 and g['failures']==g['skips']==g['changedInputs']==[]
 for mapping in [g['hashes'],g['artifactHashes']]:
  for source,h in mapping.items():bind(source,h)
 analyses=[]
 for name in ['input-latency-analysis','input-tail-stage-analysis','input-gpu-timing-analysis']:
  a=read(bind(p.parent/(name+'.json')))
  for source,h in a['hashes'].items():bind(source,h)
  analyses.append(a)
 latency,stages,gpu=analyses
 assert latency['status']=='COLLECTION_VALIDATED' and latency['budget']=='FAIL' and len(latency['negativeControls'])==5
 assert stages['status']=='ALL120_STAGES_VALIDATED' and len(stages['negativeControls'])==3 and len(gpu['negativeControls'])==10
 animation=gpu['animation'];assert animation['queries']['created']==animation['queries']['deleted'] and animation['queries']['live']==0
 assert raw['retirement']==dict(checked=13,alive=[]) and raw['webglContext']['desynchronized'] is False
 windows.append(dict(label=label,raw=str(p),gate=str(gp),upperBoundMs=latency['upperBoundMs'],budget=latency['budget'],commits=latency['commits'],attempts=latency['attempts'],acceptedObserverMs=latency['acceptedObserverMs'],stages=stages['stages'],animation={k:v for k,v in animation.items() if k!='pairs'},retirement=raw['retirement']))
 if label=='draw-aware':aware=raw;windows[-1]['readiness']=validate(raw)
 else:assert all('drawWait' not in s for s in raw['inputs'])
negative=[]
for name,mutate in [('foreign-target',lambda r:r['inputs'][0]['drawWait'].__setitem__('targetTick',0)),('pending-not-ready',lambda r:r['inputs'][0]['drawWait'].__setitem__('pending',True)),('early-image-request',lambda r:r['inputs'][0]['attempts'][0].__setitem__('startedAt',0)),('wait-cost-omitted',lambda r:r['inputs'][0].__setitem__('upperBoundMs',0)),('invented-draw',lambda r:r['inputs'][0]['drawWait'].__setitem__('renderTick',999999)),('reversed-wait-time',lambda r:r['inputs'][0]['drawWait'].__setitem__('ended',0))]:
 bad=copy.deepcopy(aware);mutate(bad)
 try:validate(bad)
 except AssertionError:negative.append(name)
 else:raise AssertionError('bad observer accepted:'+name)
gp=bind(root/'artifacts/engine-functional/N08/input-draw-readiness/run-vUGPD4/result.json');g=read(gp)
assert g['status']=='PASS' and len(g['cases'])==4 and all(c['status']=='PASS' for c in g['cases']) and g['failures']==g['skips']==g['changedInputs']==[]
for mapping in [g['hashes'],g['artifactHashes']]:
 for source,h in mapping.items():bind(source,h)
contract=bind(root/'docs/development/contracts/N08-INPUT-DRAW-AWARE-CAPTURE.json');spec=read(contract)
for row in spec['sources']:bind(row['path'],row['sha256'])
for p in base.glob('input-draw-aware*.log'):bind(p)
for folder in base.glob('input-draw-aware-adapter-*'):
 for p in folder.iterdir():
  if p.is_file():bind(p)
for name in ['input-draw-readiness-observer.mjs','check-input-draw-readiness.mjs','capture-input-draw-aware.mjs','analyze-input-draw-aware.py']:bind(root/'scripts/engine-product'/name)
previous=bind(base/'input-queue-progress-ezjnubzl/result.json')
out=pathlib.Path(tempfile.mkdtemp(prefix='input-draw-aware-progress-',dir=base))
result=dict(identity='n08-input-draw-aware-progress/1',status='OBSERVER_TRIAL_COMPLETE_NO_LATENCY_BENEFIT_ESTABLISHED',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),previous=str(previous),contract=str(contract),productionUnchanged=spec['sources'],observerLifecycleGate=str(gp),observerCases=g['cases'],windows=windows,negativeControls=negative,
 findings=['One bounded DOM observer delays the first expensive capturePage until a complete newer draw, without using metadata as pixel success. All120 real composited pixels and full command-to-decode elapsed time remain required. Four observer lifecycle cases and six evidence corruption controls pass.',
 'Trial P95138.8363ms versus adjacent original collector120.6484ms; bothFAIL100ms, earlier original142.9505ms retained. No established overall tail benefit. Retain as explicit diagnostic only; original collector remains the default, no production/source/quality/budget change.',
 'Do not infer that all GPU readiness delay was caused by screenshot polling. Existing slow traces contain repeated actual pending main/animation fence polls, not merely missed callbacks. Production batching has materially changed animation work since the historical preparation-overlap trial; any renewed trial must freeze this changed basis and retain old failures.'],
 limitations=['N08-02 stays IMPLEMENTING/allacceptanceNOT_RUN. No default-profile,physicalinput or fullframe qualification.','No quantile addition,cross-clock subtraction,discarded failed pixels or observer-cost subtraction.'],hashes=hashes)
path=out/'result.json';path.write_bytes((json.dumps(result,ensure_ascii=False,indent=2)+'\n').encode());print(json.dumps(dict(result=str(path),hashes=len(hashes),windows=[{k:w[k] for k in ['label','upperBoundMs','attempts']} for w in windows])))
