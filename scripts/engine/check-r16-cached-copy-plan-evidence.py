"""Verify full-value relay experiment without claiming product or RSS acceptance."""
import hashlib,json,statistics,sys,tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
BASE=ROOT/'artifacts/engine-functional/r16-cached-copy-plan-evidence'
BASE.mkdir(parents=True,exist_ok=True)
OUT=Path(tempfile.mkdtemp(prefix='evidence-',dir=BASE));bindings={}
def bind(p,h=None):
 p=ROOT/p
 with p.open('rb') as f:v=hashlib.file_digest(f,'sha256').hexdigest()
 assert h is None or h==v,str(p)
 bindings[str(p)]=v;return p
def read(p):return json.loads(bind(p).read_text(encoding='utf8'))
path=sys.argv[1];g=read(path)
assert g['identity'] in ['r16-cached-copy-plan-diagnostic/1','r16-safe-cached-copy-plan-diagnostic/1']
assert g['status']=='PASS' and len(g['cases'])==6 and g['failures']==g['skips']==g['changedInputs']==[]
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
assert spec['modes']=={'bridge':'CURRENT_FULL_NATIVE_RELAY','relay':'EXPERIMENTAL_PAYLOAD_REUSE_AND_CACHED_COPY_PLAN'}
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
helper=bind('scripts/engine/r16-cached-copy-plan.ts').read_text(encoding='utf8').replace('export function','function',1)
assert helper in relay
if g['identity']=='r16-safe-cached-copy-plan-diagnostic/1':
 safe=bind('scripts/engine/r16-safe-copy-transport.ts').read_text(encoding='utf8')
 sender,receiver=safe.split('export function createSafePayloadReceiver',1)
 sender=sender[sender.index('/** Experiment-only.'):].replace('export function','function',1)
 assert sender in relay and 'function createSafePayloadReceiver'+receiver in relay
paired=[b['estimatedBytes']<a['estimatedBytes'] for a,b in zip(arms['bridge'],arms['relay'])]
signal=all(paired) and medians['relay']<=medians['bridge']*0.8
bind(Path(__file__))
result={'identity':'r16-cached-copy-plan-evidence/1','status':'PASS','receipt':path,'exactPreloadSpecialization':True,'originalDecoderAndRefresh':True,'parents':6,'warmFullComparisons':768,'measuredCallbacks':23040,'cancelledExtraPublications':768,'arms':arms,'medianEstimatedBytes':medians,'medianAllocationReductionPercent':100*(1-medians['relay']/medians['bridge']),'versions':versions,'predeclaredDiagnosticSignal':signal,'candidateLowerInAllPairs':all(paired),'checkedBindings':len(bindings),'hashes':bindings,'productAdopted':False,'qualification':'NOT_RUN','limits':'Current fullnative relay versus experiment-only cached plain graph copy plan on a historical128packet stream. All original value/order/cancellation and raw profile checks retained. Allocation is not RSS or product qualification; safe variant lifecycle and Workbench results are separate receipts.'}
(OUT/'result.json').write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps({'status':result['status'],'output':str(OUT/'result.json'),'medianEstimatedBytes':medians,'reductionPercent':result['medianAllocationReductionPercent']}))
