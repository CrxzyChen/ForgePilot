"""Verify full-value relay experiment without claiming product or RSS acceptance."""
import hashlib,json,statistics,sys,tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
BASE=ROOT/'artifacts/engine-functional/r16-page-publication-observer'
OUT=Path(tempfile.mkdtemp(prefix='evidence-',dir=BASE));bindings={}
def bind(p,h=None):
 p=ROOT/p
 with p.open('rb') as f:v=hashlib.file_digest(f,'sha256').hexdigest()
 assert h is None or h==v,str(p)
 bindings[str(p)]=v;return p
def read(p):return json.loads(bind(p).read_text(encoding='utf8'))
path=sys.argv[1];g=read(path)
assert g['status']=='PASS' and len(g['cases'])==6 and g['failures']==g['skips']==g['changedInputs']==[]
folder=Path(g['cases'][0]['details']['receipt']).parents[1]
for p,h in (g['hashes']|g['artifactHashes']).items():bind(p,h)
folder=Path(g['cases'][0]['details']['receipt']).parents[1]
spec=read(folder/'specialization.json');original=bind(spec['original'],spec['originalSha256']).read_bytes().decode('utf8')
assert spec['productChange']==False
assert (folder/'bridge-preload.ts').read_bytes().decode('utf8')==original+spec['completion']
assert (folder/'relay-preload.ts').read_bytes().decode('utf8')==original+spec['completion']
relay=bind(spec['relayPath'],spec['relaySha256']).read_bytes().decode('utf8')
assert (folder/'relay-original.ts').read_bytes().decode('utf8')==relay
for edit in spec['edits']:
 assert relay.count(edit['before'])==1
 relay=relay.replace(edit['before'],edit['after'],1)
assert relay==bind(spec['candidate']).read_bytes().decode('utf8')
assert spec['modes']=={'bridge':'CURRENT_FULL_NATIVE_RELAY','relay':'EXISTING_PAGE_FULL_PUBLICATION_DECODER'}
assert spec['edits']==[]
obs=read(folder/'observer-specialization.json')
original_observer=bind(obs['original'],obs['sha256']).read_bytes().decode('utf8')
assert original_observer.count(obs['observerBefore'])==1
assert original_observer.replace(obs['observerBefore'],obs['observerAfter'],1)==bind(folder/'observer-source.ts').read_bytes().decode('utf8')
assert obs['productChange']==False
parents=set();arms={'bridge':[],'relay':[]};versions=None
for i,c in enumerate(g['cases']):
 d=c['details'];r=read(d['receipt']);p=read(Path(d['receipt']).parent/'process.json')
 assert r['status']=='PASS' and p['exit']==0 and p['pid']==r['parent']['pid']
 identity=(r['parent']['pid'],r['parent']['creationTime']);assert identity not in parents;parents.add(identity)
 versions=versions or r['versions'];assert versions==r['versions']
 assert r['mode']==['bridge','relay','relay','bridge','bridge','relay'][i]
 assert r['refreshes']==1 and r['warmDeepValueComparisons']==128 and r['messages']==3840 and r['batches']==30 and r['maximumOutstandingPackets']==128
 assert [a['batch'] for a in r['acknowledgments']]==list(range(1,31)) and all(a['count']==128 for a in r['acknowledgments'])
 assert r['cancelCount']==3968 and r['cancelledExtraPackets']==128 and r['relayCallbackIdentity']==(r['mode']=='relay')
 assert r['packetCoverage']=={'running':124,'maximumTick':124,'maximumAudioVoices':32,'renderKinds':{'replace':5,'reuse':123}}
 profile=read(d['profile'])['profile'];nodes={}
 def visit(n):
  assert n['id'] not in nodes and n['selfSize']>=0;nodes[n['id']]=n
  for child in n['children']:visit(child)
 visit(profile['head'])
 assert len(nodes)==r['nodes'] and sum(n['selfSize'] for n in nodes.values())==r['estimatedBytes']
 assert r['samples']==len(profile['samples'])==len({s['ordinal'] for s in profile['samples']})>0
 assert all(s['nodeId'] in nodes and s['size']>0 for s in profile['samples'])
 arms[r['mode']].append({k:r[k] for k in ['estimatedBytes','measuredMs','parent','samples','beforeHeap','afterHeap']})
medians={mode:statistics.median(a['estimatedBytes'] for a in rows) for mode,rows in arms.items()}
# Current actual controller source closure and eight explicit assertions.
controller_path='artifacts/engine-functional/R16/page-publication-observer-controller/run-CJOw1t/result.json'
cg=read(controller_path)
assert cg['status']=='PASS' and len(cg['cases'])==2 and cg['failures']==cg['skips']==cg['changedInputs']==[]
for p,h in (cg['hashes']|cg['artifactHashes']).items():bind(p,h)
cr=read(cg['cases'][1]['details']['receipt'])
assert cr['status']=='PASS' and len(cr['cases'])==8 and all(c['status']=='PASS' for c in cr['cases'])
assert cr['cases']==cg['cases'][1]['details']['cases'] and cr['refreshes']==13 and cr['final']['listeners']==0
controller_audit={'receipt':controller_path,'cases':cr['cases'],'refreshes':cr['refreshes'],'final':cr['final'],'scope':'Source-bound actual Electron assertions; no independent replay or mutable legacy equivalence claimed.'}
# Same-build current lifecycle, retaining original failure and original workload.
lifecycle_path=sys.argv[2];lg=read(lifecycle_path)
assert len(lg['cases'])==2 and lg['cases'][0]['status']=='PASS' and lg['skips']==lg['changedInputs']==[]
for p,h in (lg['hashes']|lg['artifactHashes']).items():bind(p,h)
lf=Path(lg['cases'][0]['details']['receipt']).parent
sp=read(lf/'specialization.json');assert sp['productChange']==False
original=bind(sp['original'],sp['originalSha256']).read_bytes().decode('utf8')
candidate=bind(sp['candidate'],sp['candidateSha256']).read_bytes().decode('utf8')
for before,after in [('installBefore','installAfter'),('importBefore','importAfter'),('oldPaths','newPaths'),('oldSubscription','newSubscription')]:
 assert candidate.count(sp[after])==1
 candidate=candidate.replace(sp[after],sp[before],1)
assert candidate==original
assert read(lf/'syntax.json')['exit']==0
basegate=read(sp['baseline']);assert basegate['status']=='FAIL'
for p,h in (basegate['hashes']|basegate['artifactHashes']).items():bind(p,h)
cycles=read(lf/'cycles.json');assert len(cycles)==30
warm=cycles[0]['afterCloseTree'];growth=[];ticks=0
identity=lambda p:(p['pid'],p['birthFileTime100ns'])
for i,c in enumerate(cycles):
 assert c['cycle']==i and c['completedFrames']==len(c['frames'])==120 and c['committedTicks']>=120
 assert len({f['captureSha256'] for f in c['frames']})==120
 assert c['lastTick']-c['firstTick']==c['committedTicks'];ticks+=c['committedTicks']
 assert c['audioReady']['liveCursors']==32 and c['audioClosed']['liveCursors']==0 and c['audioClosed']['contexts']==[]
 assert c['audioClosed']['starts']==c['audioClosed']['stops']==32*(i+1)
 assert c['retiredObserver']=={'width':0,'height':0}
 t=c['afterCloseTree'];assert t['status']=='MEASURED' and (t['rootPid'],t['rootBirth'])==(warm['rootPid'],warm['rootBirth'])
 assert t['rssBytes']==sum(p['rssBytes'] for p in t['processes']) and all(p['status']=='MEASURED' for p in t['processes'])
 assert all(identity(p) not in {identity(q) for q in t['processes']} for p in c['beforeCloseTree']['processes'] if p['name'].lower() in ['game-runtime.exe','ui-runtime-v2.exe'])
 growth.append((t['rssBytes']-warm['rssBytes'])/1048576)
rss_ok=all(v<=32 for v in growth);time_ok=all(c['closeMs']<=2000 for c in cycles)
assert (lg['cases'][1]['status']=='PASS')==(rss_ok and time_ok)
lifecycle_audit={'receipt':lifecycle_path,'status':lg['status'],'cycles':30,'frames':3600,'committedTicks':ticks,'audioPairs':960,'peakGrowthMiB':max(growth),'finalGrowthMiB':growth[-1],'peakCycleIndex':growth.index(max(growth)),'overBudgetCycles':sum(v>32 for v in growth),'maximumCloseMs':max(c['closeMs'] for c in cycles),'rssPassed':rss_ok,'closePassed':time_ok,'originalProbeAssertionsPreserved':True,'originalFailureRetained':sp['baseline'],'growthMiB':growth}
warm_processes={identity(p):p for p in warm['processes']}
for c in cycles:
 assert set(warm_processes)=={identity(p) for p in c['afterCloseTree']['processes']}
 for p in c['afterCloseTree']['processes']:
  metrics=[m for m in c['afterClose'] if m['pid']==p['pid']];assert len(metrics)==1
  assert abs((int(p['birthFileTime100ns'])-116444736000000000)/10000-metrics[0]['creationTime'])<0.01
role_samples={}
for name,index in [('peak',growth.index(max(growth))),('final',29)]:
 c=cycles[index];rows=[]
 for p in c['afterCloseTree']['processes']:
  w=warm_processes[identity(p)];m=next(m for m in c['afterClose'] if m['pid']==p['pid'])
  rows.append({'role':m['type']+(':'+m['serviceName'] if m.get('serviceName') else ''),'pid':p['pid'],'birth':p['birthFileTime100ns'],'rssGrowthMiB':(p['rssBytes']-w['rssBytes'])/1048576,'privateGrowthMiB':(p['privateBytes']-w['privateBytes'])/1048576})
 assert sum(r['rssGrowthMiB'] for r in rows)==growth[index]
 role_samples[name]={'cycleIndex':index,'roles':rows}
lifecycle_audit['roleAttribution']=role_samples
lifecycle_audit['roleLimits']='Sampled process RSS changes, not atomic allocation/leak attribution. Same PID/birth set and Electron creation times verified at all30boundaries.'
bind(Path(__file__))
result={'identity':'r16-page-publication-observer-evidence/1','status':'PASS','receipt':path,'exactPreloadSpecialization':True,'originalDecoderAndRefresh':True,'parents':6,'warmFullComparisons':768,'measuredCallbacks':23040,'cancelledExtraPublications':768,'arms':arms,'medianEstimatedBytes':medians,'medianAllocationReductionPercent':100*(1-medians['relay']/medians['bridge']),'versions':versions,'hashes':bindings,'productAdopted':False,'qualification':'NOT_RUN','limits':'Existing complete page decoder removes full-state relay for private readonly observation. Does not preserve independent mutable legacy callback payloads; no product API change. Historical stream allocation estimate is not current Workbench RSS qualification.'}
result['controller']=controller_audit
result['lifecycle']=lifecycle_audit
(OUT/'result.json').write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps({'status':result['status'],'output':str(OUT/'result.json'),'medianEstimatedBytes':medians,'reductionPercent':result['medianAllocationReductionPercent']}))
