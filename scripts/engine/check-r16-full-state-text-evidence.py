"""Verify full-value relay experiment without claiming product or RSS acceptance."""
import hashlib,json,statistics,sys,tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
BASE=ROOT/'artifacts/engine-functional/r16-full-state-text'
OUT=Path(tempfile.mkdtemp(prefix='evidence-',dir=BASE));bindings={}
def bind(p,h=None):
 p=ROOT/p
 if globals().get('archived_driver') and p.resolve()==Path(correction['original']) and h==correction['oldHash']:p=archived_driver
 with p.open('rb') as f:v=hashlib.file_digest(f,'sha256').hexdigest()
 assert h is None or h==v,str(p)
 bindings[str(p)]=v;return p
def read(p):return json.loads(bind(p).read_text(encoding='utf8'))
path=sys.argv[1];g=read(path)
assert g['status']=='PASS' and len(g['cases'])==6 and g['failures']==g['skips']==g['changedInputs']==[]
folder=Path(g['cases'][0]['details']['receipt']).parents[1]
correction=read(folder/'label-correction.json');archived_driver=Path(correction['archived'])
old=bind(archived_driver,correction['oldHash']).read_bytes();current=bind(correction['original'],correction['currentHash']).read_bytes()
assert old.replace(correction['before'].encode(),correction['after'].encode())==current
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
assert spec['modes']=={'bridge':'CURRENT_FULL_NATIVE_RELAY','relay':'EXPERIMENTAL_GRAPH_TEXT_AND_JS_RECONSTRUCTION'}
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
bind(Path(__file__))
result={'identity':'r16-full-state-text-evidence/1','status':'PASS','receipt':path,'exactPreloadSpecialization':True,'originalDecoderAndRefresh':True,'parents':6,'warmFullComparisons':768,'measuredCallbacks':23040,'cancelledExtraPublications':768,'arms':arms,'medianEstimatedBytes':medians,'medianAllocationReductionPercent':100*(1-medians['relay']/medians['bridge']),'versions':versions,'hashes':bindings,'labelCorrection':str(folder/'label-correction.json'),'productAdopted':False,'qualification':'NOT_RUN','limits':'Mode bridge is current native full relay; relay is experimental graph-table text and JavaScript graph reconstruction. No product adoption. Full decoded values and same original callback are preserved in this isolated historical stream. No claim for full Workbench RSS, cancel-before-handoff, errors, production backlog/authorization, or binary controller delta.'}
(OUT/'result.json').write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps({'status':result['status'],'output':str(OUT/'result.json'),'medianEstimatedBytes':medians,'reductionPercent':result['medianAllocationReductionPercent']}))
