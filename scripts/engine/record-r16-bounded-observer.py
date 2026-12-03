"""Audit bounded observer evidence without promoting memory qualification."""
import hashlib,json,math,re,sys,tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from statistics import median
ROOT=Path(__file__).resolve().parents[2]
BASE=ROOT/'artifacts/engine-functional/r16-bounded-observer-retention'
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8-sig'))
def sha(p):
 with Path(p).open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
hashes={}
def bind(p):
 p=Path(p).resolve();hashes[str(p)]=sha(p);return read(p)
def gate(p,count):
 g=bind(p)
 assert g['status']=='PASS' and len(g['cases'])==count
 assert all(c['status']=='PASS' for c in g['cases'])
 assert not g['failures'] and not g['skips'] and not g['changedInputs']
 for p,h in {**g['hashes'],**g['artifactHashes']}.items():
  p=str(Path(p).resolve());assert p not in hashes or hashes[p]==h,p;hashes[p]=h
 return g
replay=gate(ROOT/'artifacts/engine-functional/R16/bounded-observer-retention-bounded/run-lWJwjz/result.json',1)
controls=gate(ROOT/'artifacts/engine-functional/R16/bounded-observer-controls/run-KML6xk/result.json',4)
work=gate(Path(sys.argv[1]),1)
raw=Path(work['cases'][0]['details']['receipt']).parent
baseline_gate=bind(ROOT/'artifacts/engine-functional/R16/bounded-observer-retention-baseline/run-UtNesr/result.json')
assert baseline_gate['status']=='FAIL' and len(baseline_gate['failures'])==1
for p,h in baseline_gate['artifactHashes'].items():hashes[str(Path(p).resolve())]=h
baseline=bind(BASE/'baseline-i2S0pa/parity.json');candidate=bind(BASE/'bounded-82BNbX/parity.json')
for p in [baseline,candidate]:
 assert p['status']=='PASS' and p['canonicalBytesEqual'] and p['cycles']==99 and p['observations']==199 and p['preservedAssertCalls']==40
 assert {k:p['stats'][k] for k in ['cycles','frames','ticks']}=={'cycles':99,'frames':11880,'ticks':75542}
assert baseline['stats']['retainedCyclePayloads']==99 and baseline['stats']['retainedProcessObservations']==199
assert candidate['stats']['retainedCyclePayloads']==candidate['stats']['retainedProcessObservations']==0
original=ROOT/'artifacts/engine-functional/r16-memory-plateau-workbench/run-mAcJd9'
for name in ['cycles.json','process-observations.json']:
 assert sha(original/name)==sha(BASE/'baseline-i2S0pa/records'/name)==sha(BASE/'bounded-82BNbX/records'/name)
samples=bind(BASE/'bounded-82BNbX/replay-result.json')['samples'];assert len(samples)==99
assert all(s['keeper']['cycles']==i+1 and s['keeper']['retainedCyclePayloads']==s['keeper']['retainedProcessObservations']==0 for i,s in enumerate(samples))
for directory,names in [('bounded-hDPaMp',['helper-before-anchor-fix.ts','probe.mjs','failure.json']),('workbench-kWnxH0',['collector-before-key-fix.mjs','failure.json']),('workbench-lVYVcK',['auditor-before-record-path-fix.py','auditor-path-failure.json','auditor-before-cycle-filter-fix.py','auditor-cycle-filter-failure.json'])]:
 for name in names:
  p=BASE/directory/name;hashes[str(p)]=sha(p)
cycles=bind(raw/'cycles.json');observations=bind(raw/'process-observations.json');audit=bind(raw/'resource-audit.json');method=bind(raw/'method.json');result=bind(raw/'workbench-result.json');process=bind(raw/'process.json')
assert process['exit']==0 and not process['timedOut'] and result['status']=='PASS'
assert len(cycles)==39 and len(observations)==79 and method['preservedAssertCalls']==40
assert method['boundedMethod']=='r16-bounded-observer-workbench/1' and method['warmupCycles']==9 and method['measuredCycles']==30
assert audit['status']=='REVIEW_REQUIRED' and audit['qualification']=='NOT_RUN' and not audit['failures'] and audit['observedResourceAndWorkChecks']=='PASS'
# Independent reconstruction and raw process output linkage; never rewrite raw files.
assert sorted(int(p.stem.split('-')[1]) for p in raw.glob('cycle-*.json') if re.fullmatch(r'cycle-\d+\.json',p.name))==list(range(39))
for i,c in enumerate(cycles):assert c==read(raw/f'cycle-{i}.json') and c['cycle']==i
attempt_files=set()
for i,o in enumerate(observations):
 assert o['observation']==i and 1<=len(o['attempts'])<=3
 for j,a in enumerate(o['attempts']):
  name=f'process-observation-{i}-{j}.json';attempt_files.add(name)
  assert a['attempt']==j and read(raw/name)=={'observation':i,'label':o['label'],'sample':a}
 if i:
  c=cycles[(i-1)//2];before=i%2==1;label=('before' if before else 'after')+'-close-'+str(c['cycle'])
  assert o['label']==label
  assert json.loads(o['attempts'][-1]['stdout'])==c['beforeCloseTree' if before else 'afterCloseTree']
assert attempt_files=={p.name for p in raw.glob('process-observation-*.json')}
assert sum(c['completedFrames'] for c in cycles)==4680 and all(len(c['frames'])==120 for c in cycles)
assert all(c['committedTicks']>=120 for c in cycles)
assert cycles[-1]['audioClosed']['starts']==cycles[-1]['audioClosed']['stops']==1248
peak=max(sum(p['rssBytes'] for p in c[b]['processes']) for c in cycles for b in ['beforeCloseTree','afterCloseTree'])/1048576
assert peak==audit['peak']['sampledRssMiB'] and audit['peak']['verdict']=='NOT_RUN'
trends={}
for dpi in [1,1.5,2]:
 rows=[c for c in cycles[9:] if c['liveTransitionDpi']==dpi];assert len(rows)==10
 for metric,field in [('treeRssMiB','rssBytes'),('treePrivateCommitMiB','privateBytes')]:
  values=[c['afterCloseTree'][field]/1048576 for c in rows]
  growth=median(values[-3:])-median(values[:3])
  slope=median([(values[j]-values[i])/(rows[j]['cycle']-rows[i]['cycle']) for i in range(10) for j in range(i+1,10)])
  report=audit['trends'][f'dpi:{dpi}:{metric}']
  assert math.isclose(growth,report['medianGrowthMiB']) and math.isclose(slope,report['slopeMiBPerReopen'])
  trends[f'dpi:{dpi}:{metric}']={'medianGrowthMiB':growth,'slopeMiBPerReopen':slope}
source=Path(method['source']).read_text(encoding='utf-8');generated=Path(method['candidate']).read_text(encoding='utf-8')
for edit in method['edits']:
 assert source.count(edit['before'])==1;source=source.replace(edit['before'],edit['after'])
assert source==generated and sha(method['candidate'])==method['candidateHash']
prepared=bind(ROOT/method['prepared'])
for p,h in {**prepared['sources'],**prepared['copied'],**prepared['hashes']}.items():hashes[str(Path(p).resolve())]=h
hashes[str(Path(__file__))]=sha(__file__)
def verify(item):p,h=item;assert sha(p)==h,p
with ThreadPoolExecutor(max_workers=4) as pool:list(pool.map(verify,hashes.items()))
summary={'cycles':39,'frames':4680,'ticks':sum(c['committedTicks'] for c in cycles),'processObservations':79,'processAttempts':len(attempt_files),'audioStartStopPairs':1248,'originalAssertions':40,'closeMaxMs':audit['closeMaxMs'],'boundaryRssPeakMiB':peak,'rssAlert':audit['rssAlert']['status'],'sameDpiTrends':trends}
out=Path(tempfile.mkdtemp(prefix='record-',dir=BASE))
record={'identity':'r16-bounded-observer-record/1','status':'BOUNDED_OBSERVER_AND_CURRENT_MIXED_WORK_VERIFIED','summary':summary,'replay':{'baseline':baseline,'candidate':candidate},'workbenchGate':str(Path(sys.argv[1]).resolve()),'raw':str(raw),'hashes':hashes,'productEditedThisStage':False,'qualification':'INCOMPLETE','formalAdmission':False,'scope':'Collector completed-record ownership corrected; actual99 replay bytes and all40 original assertions preserved. Current39 full mixed cycles pass original resource/work checks. One parent and boundary samples do not establish calibrated memory trend, full-run peak, repeatability, GPU association or round acceptance; historical source epoch differs, so no causal product RSS improvement is inferred. Second physical audio endpoint remains DEFERRED_NOT_RUN.'}
(out/'record.json').write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps({'path':str(out/'record.json'),'sha256':sha(out/'record.json'),'bindings':len(hashes),'summary':summary},ensure_ascii=False))
