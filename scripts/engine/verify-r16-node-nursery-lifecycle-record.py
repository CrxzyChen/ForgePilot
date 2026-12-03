"""Only one supporting intervention port was appended; formal facts untouched."""
import copy,hashlib,json
from pathlib import Path
HERE=Path(__file__).resolve().parent;ROOT=HERE.parents[4];cache={}
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
def sha(p):
    p=str(Path(p).resolve())
    if p not in cache:
        with Path(p).open('rb')as f:cache[p]=hashlib.file_digest(f,'sha256').hexdigest()
    return cache[p]
r=read(HERE/'record.json');port=r['port'];original=r['unchangedOriginalLedgerPort']
for p,h in r['protectedHashes'].items():assert sha(ROOT/p)==h,p
for p,h in r['beforeDocumentHashes'].items():assert sha(HERE/Path(p).name)==h,p
for p in r['documents'][:2]:
    before,after=read(HERE/Path(p).name),read(ROOT/p)
    assert after['currentOriginalRustIgnoredExecutions']==after['currentR16ClosingAssembly']['originalRustIgnoredExecutionSupplement']==original
    assert after.pop('currentNodeNurseryMemoryIntervention')==after['currentR16ClosingAssembly'].pop('nodeNurseryMemoryIntervention')==port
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
assert original['selectedOriginalIgnoredIdentityCount']==112 and original['passedOriginalIgnoredIdentityCount']==109 and len(original['failedOriginalIgnoredIdentities'])==3
assert original['currentByteBoundOriginalIgnoredIdentityCount']==37 and original['priorSourceEpochOriginalIgnoredIdentityCount']==75
assert original['scopedNativeTestProcesses']==140 and original['scopedAuditCases']==156 and original['detachedFalseExecutionRejections']==980
assert original['physicalSecondOutput']=='DEFERRED_NOT_RUN'and original['qualification']=='NOT_RUN'and original['formalAdmission']is False
assert read(ROOT/'docs/testing/R17-CONSTRUCTION-WORK-ORDER-PROPOSAL.json')['ownerApproval']is None
assert read(ROOT/'artifacts/engine-functional/r16-original-player-cache-residency/prepared-yg7lx007/budget-measurement-proposal.json')['ownerApproval']is None
for ref in[v for v in port.values()if isinstance(v,dict)and'receipt'in v]:assert sha(ROOT/ref['receipt'])==ref['receiptSha256']
audit=read(ROOT/port['audit']['receipt']);assert audit['status']=='PASS_NATURAL_COUPLED_NURSERY_DIAGNOSTIC_ONLY'and len(audit['cases'])==5 and all(c['status']=='PASS'for c in audit['cases'])
assert len(audit['controls'])==12 and all(c['status']=='PASS_REJECTED'for c in audit['controls'])
for p,h in audit['hashes'].items():assert sha(p)==h,p
assert port['comparison']==audit['comparison']and port['status']==audit['decision']
assert all(c['candidateClosedTreeGrowthBytes']>c['defaultClosedTreeGrowthBytes']for c in port['comparison'])
assert port['wholeClosedTreeGrowthDirection']=='WORSE_IN_ALL_THREE_FINAL_DPI_COMPARISONS'and port['productAdoptionDecision']=='DO_NOT_ADOPT_FROM_THIS_EXPERIMENT'
assert port['actualCycles']==81 and port['distinctFrames']==9720 and port['audioPairs']==2592 and port['processBoundaries']==165 and port['committedTicks']==audit['totalTicks']
assert port['deliverySupport']==audit['deliverySupport']=='PRIVATE_STARTUP_FLAG_ONLY_PRODUCT_CONFIG_NOT_CHANGED'
assert port['productSourceChanged']is port['productConfigurationAdopted']is port['originalSelectedRustLedgerChanged']is port['originalOraclesTolerancesAndBudgetsChanged']is False
assert port['currentProductOriginalIgnoredExecutions']==0 and port['currentOriginalLedgerPortIdentity']==original['identity']
assert port['qualification']==port['fullRssQualification']==port['fullR16Qualification']=='NOT_RUN'and port['StudioMemoryLeakRootCause']=='UNRESOLVED'and port['formalAdmission']is False
result=dict(status='PASS_RECORDED_PRIVATE_COUPLED_NURSERY_ONLY',mirrors=27,immutablePathsVerified=len(cache),cycles=81,frames=9720,ticks=port['committedTicks'],audioPairs=2592,formalProgress=33,originalSelected=112,originalPassed=109,originalFailed=3,currentByteBoundOriginals=37,productConfigurationAdopted=False,StudioMemoryLeakRootCause='UNRESOLVED',fullRssQualification='NOT_RUN',qualification='NOT_RUN',formalAdmission=False)
with(HERE/'post-write-verification.json').open('x',encoding='utf8')as f:json.dump(result,f,indent=2)
print(json.dumps(result))
