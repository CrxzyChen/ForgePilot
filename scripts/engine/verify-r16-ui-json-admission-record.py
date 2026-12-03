"""Verify adopted source pointers and preserved original/formal acceptance facts."""
import ast,copy,hashlib,json
from pathlib import Path
HERE=Path(__file__).resolve().parent;ROOT=HERE.parents[4]
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'));cache={}
def sha(p):
 p=str(Path(p).resolve())
 if p not in cache:
  with Path(p).open('rb')as s:cache[p]=hashlib.file_digest(s,'sha256').hexdigest()
 return cache[p]
r=read(HERE/'record.json');port=r['port'];original=r['unchangedOriginalLedgerPort']
for p,h in r['protectedHashes'].items():assert sha(ROOT/p)==h,p
for p,h in r['beforeDocumentHashes'].items():assert sha(HERE/Path(p).name)==h,p
for p in r['documents'][:2]:
 before,after=read(HERE/Path(p).name),read(ROOT/p)
 assert after['currentOriginalRustIgnoredExecutions']==after['currentR16ClosingAssembly']['originalRustIgnoredExecutionSupplement']==original
 assert after.pop('currentNativeUiJsonAdmission')==after['currentR16ClosingAssembly'].pop('nativeUiJsonAdmission')==port
 assert before==after,p
p=r['documents'][2];before,after=read(HERE/Path(p).name),read(ROOT/p);old=next(c for c in before['cases']if c['id']=='P86-02-C2');new=next(c for c in after['cases']if c['id']=='P86-02-C2')
for k,v in r['acceptanceAppend'].items():
 assert new[k]==old.get(k,[])+v
 if k in old:new[k]=copy.deepcopy(old[k])
 else:new.pop(k)
assert before==after
mirrors=read(HERE/'mirror-inputs.json');assert len(mirrors)==27
for p in mirrors:assert (ROOT/p).read_bytes()==(ROOT/'public/engine-functional'/p).read_bytes(),p
assert original['identity']=='r16-current-original-rust-ignored-executions/27'
assert original['selectedOriginalIgnoredIdentityCount']==112 and original['passedOriginalIgnoredIdentityCount']==109
assert len(original['failedOriginalIgnoredIdentities'])==3 and original['currentByteBoundOriginalIgnoredIdentityCount']==37 and original['priorSourceEpochOriginalIgnoredIdentityCount']==75
assert original['scopedNativeTestProcesses']==140 and original['scopedAuditCases']==156 and original['detachedFalseExecutionRejections']==980
assert original['physicalSecondOutput']=='DEFERRED_NOT_RUN'and original['qualification']=='NOT_RUN'and original['formalAdmission']is False
assert read(ROOT/'docs/testing/R17-CONSTRUCTION-WORK-ORDER-PROPOSAL.json')['ownerApproval']is None
assert read(ROOT/'artifacts/engine-functional/r16-original-player-cache-residency/prepared-yg7lx007/budget-measurement-proposal.json')['ownerApproval']is None
for ref in [v for v in port.values()if isinstance(v,dict)and'receipt'in v]:assert sha(ROOT/ref['receipt'])==ref['receiptSha256']
a=read(ROOT/port['audit']['receipt']);assert a['status']=='PASS_PRODUCT_SOURCE_ADOPTED_FUNCTIONAL_AND_MICRO_ALLOCATION_ONLY'and len(a['cases'])==6 and all(c['status']=='PASS'for c in a['cases'])
for p,h in a['hashes'].items():assert sha(p)==h,p
adopt=read(ROOT/port['adoption']['receipt']);assert adopt['status']=='APPLIED_AND_CURRENT_PRODUCT_REGRESSIONS_VERIFIED'
assert len(adopt['changes'])==2 and adopt['typescriptRepository']['status']==adopt['targetedProductLint']['status']=='PASS'
for row in adopt['changes']:assert sha(row['path'])==row['afterSha256']==sha(row['afterSnapshot'])and sha(row['beforeSnapshot'])==row['beforeSha256']
assert a['baselineMedianSampleBytes']==port['baselineMedianSampleBytes']==146512920 and a['candidateMedianSampleBytes']==port['candidateMedianSampleBytes']==45634456
assert a['sampledAllocationReductionPercent']==port['sampledAllocationReductionPercent']==68.85294757622741
assert a['postAdoptionCaseCount']==a['privateNativeOriginalAndSupplementalCases']==16
assert a['workbenchCycles']==3 and a['distinctFrames']==360 and a['committedTicks']==2283 and a['audioPairs']==96 and a['processBoundaries']==7 and a['staticExactPixelPairs']==3
assert port['productSourceChanged']is port['productCorrectionAdopted']is True and port['originalSelectedRustLedgerChanged']is port['originalOraclesTolerancesAndBudgetsChanged']is False
assert port['currentProductOriginalIgnoredExecutions']==0 and port['currentOriginalLedgerPortIdentity']==original['identity']
assert port['qualification']==port['longRssQualification']==port['fullR16Qualification']=='NOT_RUN' and port['StudioMemoryLeakRootCause']=='UNRESOLVED'and port['formalAdmission']is False
for n in ['audit-r16-ui-json-admission-v4.py','record-r16-ui-json-admission.py','verify-r16-ui-json-admission-record.py','prepare-r16-ui-json-workbench-v2.py','prepare-r16-ui-json-brand-v2.py']:ast.parse((ROOT/'scripts/engine'/n).read_text(encoding='utf8'),filename=n)
result=dict(status='PASS_RECORDED_ADOPTED_UI_JSON_SOURCE_OPTIMIZATION_ONLY',mirrors=27,immutablePathsVerified=len(cache),microAllocationReductionPercent=68.85294757622741,currentProductAndOverrideCases=16,privateProductAndOverrideCases=16,actualWorkbenchCycles=3,actualFrames=360,actualTicks=2283,audioPairs=96,sourceChangedFiles=2,originalSelected=112,originalPassed=109,originalFailed=3,currentByteBoundOriginals=37,formalProgress=33,currentProductOriginalIgnoredExecutions=0,StudioMemoryLeakRootCause='UNRESOLVED',longRssQualification='NOT_RUN',qualification='NOT_RUN',formalAdmission=False)
with(HERE/'post-write-verification.json').open('x',encoding='utf8')as f:json.dump(result,f,indent=2)
print(json.dumps(result))
