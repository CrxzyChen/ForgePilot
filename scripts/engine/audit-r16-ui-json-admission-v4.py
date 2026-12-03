"""Independent source/outcome/allocation audit; never interprets allocations as RSS."""
import hashlib,json,statistics
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
BASE=ROOT/'artifacts/engine-functional/r16-ui-json-owner/branded-gtlk332g'
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8-sig'))
bindings={}
def sha(p):
 with Path(p).open('rb')as s:return hashlib.file_digest(s,'sha256').hexdigest()
def bound(p):
 p=Path(p).resolve();bindings[str(p)]=sha(p);return read(p)
adoption=bound(BASE/'adoption.json');spec=bound(BASE/'contract.json')
aliases={str(Path(p).resolve()):str(Path(q).resolve()) for p,q in bound(BASE/'historical-source-aliases.json').items()}
for row in adoption['changes']:
 assert sha(row['path'])==sha(row['afterSnapshot'])==row['afterSha256']
 assert sha(row['beforeSnapshot'])==row['beforeSha256']
 aliases[str(Path(row['path']).resolve())]=row['beforeSnapshot']
 for p in [row['path'],row['afterSnapshot'],row['beforeSnapshot'],row['candidate']]:bindings[str(Path(p).resolve())]=sha(p)
def check_binding(p,h):
 actual=Path(p).resolve()
 # Explicit exact old-source epoch alias only, never a filename/hash bypass.
 if actual.exists() and sha(actual)==h:chosen=actual
 else:
  chosen=Path(aliases[str(actual)]);assert sha(chosen)==h,(p,h)
 bindings[str(chosen)]=h
def gate(p,status='PASS'):
 g=bound(ROOT/p);assert g['status']==status and not g['changedInputs'] and not g['skips']
 for name,h in {**g['hashes'],**g['artifactHashes']}.items():check_binding(name,h)
 if status=='PASS':assert not g['failures'] and all(c['status']=='PASS'for c in g['cases'])
 return g
cost=gate('artifacts/engine-functional/R16/ui-json-owner/run-jrsd15/result.json')
assert len(cost['cases'])==7
sem=cost['cases'][0]['details'];assert sem['comparisons']==600 and sem['getterCalls']==0 and sem['strictHostile']==5
arms=[]
for c in cost['cases'][1:]:
 r=bound(c['details']['receipt']);p=bound(c['details']['profile'])['profile'];assert r['status']=='PASS'and r['publications']==18000
 assert r['sampling']==dict(samplingInterval=4096,stackDepth=32,includeObjectsCollectedByMajorGC=True,includeObjectsCollectedByMinorGC=True)
 stack=[p['head']];nodes={};tree=0
 while stack:
  n=stack.pop();assert n['id']not in nodes;nodes[n['id']]=n;tree+=n['selfSize'];stack.extend(n.get('children',[]))
 assert all(s['nodeId']in nodes and s['size']>0 for s in p['samples'])
 arms.append(dict(mode=r['mode'],pid=r['pid'],sampleBytes=sum(s['size']for s in p['samples']),treeBytes=tree,elapsedMs=r['elapsedMs']))
assert len({r['pid']for r in arms})==6 and [r['mode']for r in arms]==spec['cost']['order']
median=lambda key,mode:statistics.median(r[key]for r in arms if r['mode']==mode)
before=median('sampleBytes','baseline');after=median('sampleBytes','candidate');reduction=(1-after/before)*100
assert reduction>=spec['cost']['materialReductionPercent']
native=gate('artifacts/engine-functional/R16/ui-json-brand-native/run-xg4oN6/result.json');assert [c['details']['originalCaseCount']for c in native['cases']]==[4,5]
for c in native['cases']:gate(Path(c['details']['receipt']).relative_to(ROOT))
strict=gate('artifacts/engine-functional/R16/ui-validation-allocation/run-LtQGsj/result.json');assert len(strict['cases'])==4
override=gate('artifacts/engine-functional/R16/ui-json-brand-native/run-T1bV1y/result.json');assert override['cases'][0]['details']['originalCaseCount']==3
gate(Path(override['cases'][0]['details']['receipt']).relative_to(ROOT))
postPaths=['artifacts/engine-functional/R16/ui-host-v2/run-P5QzJj/result.json','artifacts/engine-functional/R16/ui-validation-allocation/run-pNogrS/result.json','artifacts/engine-functional/R16/ui-json-override/run-AVk4TD/result.json','artifacts/engine-functional/R16/ui-publication-v2/run-GYjxv5/result.json']
post=[gate(p)for p in postPaths];assert [len(g['cases'])for g in post]==[5,4,3,4]
for g in post:
 for row in adoption['changes']:
  path=Path(row['path']).relative_to(ROOT)
  # Exact imported files are included where each original runner declares them.
  for p,h in g['hashes'].items():
   if Path(p).resolve()==Path(row['path']).resolve():assert h==row['afterSha256']
# Product adoption differs only by removed unused private probe/name/comment edits.
v=Path(spec['candidate']).read_text(encoding='utf8');assert v.endswith(spec['append']);v=v[:-len(spec['append'])].replace('privateParsedUiValues','parsedNativeUiValues').replace('privateClaimParsedUiReply','claimParsedNativeUiReplyV2').replace('Trusted native client decoder only; never applied to a caller override.','Native client decoder only; never applied to a caller override.')
assert v==Path(spec['source']).read_text(encoding='utf8')
h=Path(spec['hostCandidate']).read_text(encoding='utf8').replace('privateClaimParsedUiReply','claimParsedNativeUiReplyV2').replace('privateOriginalUiRequest','originalUiRequest').replace('privateOriginalUiDecode','originalUiDecode')
h=h.replace('const originalUiRequest =','// eslint-disable-next-line typescript/unbound-method -- Compare function identity; never invoke detached.\nconst originalUiRequest =').replace('const originalUiDecode =','// eslint-disable-next-line typescript/unbound-method -- Compare function identity; never invoke detached.\nconst originalUiDecode =')
assert h==Path(spec['hostSource']).read_text(encoding='utf8')
w=BASE/'workbench-5po_5vqc';wg=gate('artifacts/engine-functional/R16/ui-json-workbench/run-WaEVsY/result.json');assert len(wg['cases'])==2
wc=bound(w/'contract.json');loads=bound(w/'candidate-loads.json');assert len({r['path']for r in loads})==2
for p,h in bound(w/'input-bindings.json').items():check_binding(p,h)
targets={str(Path(spec['source']).resolve()).lower():Path(spec['candidate']).read_text(encoding='utf8'),str(Path(spec['hostSource']).resolve()).lower():Path(spec['hostCandidate']).read_text(encoding='utf8')}
mapped=0
for p in (w/'app/dist/electron/main').glob('*.map'):
 m=bound(p)
 for s,c in zip(m['sources'],m['sourcesContent']):
  key=str((p.parent/s).resolve()).lower()
  if key in targets:assert c==targets[key];mapped+=1
assert mapped==2
cycles=bound(w/'cycles.json');observations=bound(w/'process-observations.json');assert len(cycles)==3 and len(observations)==7
for i,r in enumerate(cycles):
 assert r['cycle']==i and r['completedFrames']==len(r['frames'])==120
 assert len({f['captureSha256']for f in r['frames']})==120 and r['committedTicks']>=120
 assert r['audioReady']['resourceRequests']==(i+1)*4 and r['audioReady']['wavHashes']==(i+1)*8 and r['audioReady']['decodes']==4
 assert r['audioClosed']['starts']==r['audioClosed']['stops']==(i+1)*32 and not r['audioClosed']['contexts']and r['audioClosed']['liveCursors']==0
 beforeIds={(p['pid'],p['birthFileTime100ns'])for p in r['beforeCloseTree']['processes']if p['name'].lower()in ['game-runtime.exe','ui-runtime-v2.exe']}
 afterIds={(p['pid'],p['birthFileTime100ns'])for p in r['afterCloseTree']['processes']};assert beforeIds and beforeIds.isdisjoint(afterIds)
from PIL import Image
for dpi in ['1','1.5','2']:
 a=w/f'capture-pair-{dpi}-cdp.png';b=w/f'capture-pair-{dpi}-electron.png';bindings[str(a)]=sha(a);bindings[str(b)]=sha(b)
 with Image.open(a)as x,Image.open(b)as y:assert x.size==y.size and x.convert('RGB').tobytes()==y.convert('RGB').tobytes()
for p in ['artifacts/engine-functional/R16/ui-json-owner/run-o0iZJm/result.json','artifacts/engine-functional/R16/ui-json-brand-native/run-bQZm5l/result.json']:gate(p,'FAIL')
control=gate('artifacts/engine-functional/R16/ui-json-workbench/run-mPxhQ0/result.json')
controlAudit=bound(BASE/'workbench-y41sovg7/candidate-build-source-audit.json');assert controlAudit['status']=='CANDIDATE_BUILD_ADMISSION_FAIL'and all(not r['candidateExact']for r in controlAudit['rows'])
for n in ['typecheck-initial.json','typecheck-final.json','typecheck-with-workbench.json','lint-initial-summary.json','native-build-failure.json','type-only-correction.json','display-failure.json']:
 bound(BASE/n)
bound(BASE.parent/'prepared-2d1bx4u3/semantic-fixture-correction.json')
assert read(BASE/'typecheck-with-workbench.json')['status']=='PASS'
bindings[str(Path(__file__).resolve())]=sha(__file__)
result=dict(identity='r16-native-ui-json-admission-evidence-audit/1',status='PASS_PRODUCT_SOURCE_ADOPTED_FUNCTIONAL_AND_MICRO_ALLOCATION_ONLY',cases=[dict(id=n,status='PASS')for n in ['exact-source-candidate-adoption-and-strict-caller-boundary','six-independent-cost-processes-and-complete-semantic-oracles','original-private-host-publication-validation-and-override-bodies','adopted-current-product-sixteen-original-and-override-cases','actual-candidate-main-build-three-complete-Workbench-cycles','original-failures-and-misloaded-control-retained']],arms=arms,baselineMedianSampleBytes=before,candidateMedianSampleBytes=after,sampledAllocationReductionPercent=reduction,baselineMedianTreeBytes=median('treeBytes','baseline'),candidateMedianTreeBytes=median('treeBytes','candidate'),postAdoptionCaseCount=16,privateNativeOriginalAndSupplementalCases=16,workbenchCycles=3,distinctFrames=360,committedTicks=sum(r['committedTicks']for r in cycles),audioPairs=96,processBoundaries=7,staticExactPixelPairs=3,candidateModulesInRealMainBuild=2,productChanged=True,productCorrectionAdopted=True,currentProductOriginalIgnoredExecutions=0,StudioMemoryLeakRootCause='UNRESOLVED',wholeStudioAllocationReduction='NOT_MEASURED',longRssQualification='NOT_RUN',fullR16Qualification='NOT_RUN',formalAdmission=False,qualification='NOT_RUN',aliases=aliases,hashes=bindings,limits='Cumulative sampled allocations include collected objects and profiling can induce GC; not retained objects/RSS. Three Workbench cycles are functional regression only, not30cycles/three repeats/peak/steady16MiB proof. Control build first failed to load candidates; its green functional gate is excluded from candidate proof. No original oracle/budget/failure label or selected Rust ledger changed.')
(BASE/'audit-result-final.json').write_text(json.dumps(result,indent=2)+'\n',encoding='utf8')
print(json.dumps({k:result[k]for k in ['status','baselineMedianSampleBytes','candidateMedianSampleBytes','sampledAllocationReductionPercent','postAdoptionCaseCount','workbenchCycles','committedTicks','StudioMemoryLeakRootCause']}))
