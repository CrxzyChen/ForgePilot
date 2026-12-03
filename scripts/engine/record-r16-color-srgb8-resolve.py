"""Append actual prefix evidence while preserving formal and native ledgers."""
import copy, hashlib, json, shutil, subprocess, sys, tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
BASE=Path(sys.argv[1]).resolve()
PRIOR=ROOT/'artifacts/engine-functional/r16-node-cap4-memory-pair/prepared-qywfh_vp/record-r04yy5w7/record.json'
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))

def sha(p):
    with Path(p).open('rb')as f:return hashlib.file_digest(f,'sha256').hexdigest()

def write(p,v):Path(p).write_bytes((json.dumps(v,ensure_ascii=False,indent=2)+'\n').encode('utf8'))
def ref(p):return dict(receipt=str(Path(p).relative_to(ROOT)).replace('\\','/'),receiptSha256=sha(p))

spec=read(BASE/'contract.json');audit=read(BASE/'audit-result.json');prior=read(PRIOR)
assert audit['status']=='PASS_PRIVATE_ORIGINAL_BODY_OUTCOME_AUDIT_ONLY'
assert len(audit['cases'])==5 and all(c['status']=='PASS'for c in audit['cases'])
assert prior['status']=='RECORDED_AND_POST_WRITE_VERIFIED'
for p,h in audit['hashes'].items():assert sha(ROOT/p)==h,p
for p,h in prior['protectedHashes'].items():assert sha(ROOT/p)==h,p
docs=prior['documents'];original=read(ROOT/docs[0])['currentOriginalRustIgnoredExecutions']
assert original==prior['unchangedOriginalLedgerPort']
assert [o['nativeStatus']for o in audit['outcomes']]==['PASS','FAIL','FAIL','FAIL']
assert audit['candidateOriginalBodyExecutions']==4 and audit['currentProductOriginalExecutions']==0 and audit['diagnosticGpuContexts']==27
assert audit['candidateCompleteNativePassCount']==1 and audit['productCorrectionAdopted']is False
assert all(a['selectedEnvironment']['R16_PRIVATE_TARGET_BITS']=='8'and a['selectedEnvironment']['R16_PRIVATE_SOURCE_BITS']=='16'for a in audit['actors'])
port=dict(identity='r16-private-srgb8-intermediate-resolve/1',status='REJECTED_PRIVATE_SRGB8_INTERMEDIATE_CANDIDATE',
    contract=ref(BASE/'contract.json'),result=ref(BASE/'result.json'),audit=ref(BASE/'audit-result.json'),
    preservedPrepareFailure=ref(ROOT/'artifacts/engine-functional/r16-color-srgb8-resolve/preparation-failure-p1m_nysr/failure.json'),
    preservedCallerArgumentFailure=ref(BASE/'runner-cli-argument-failure.json'),
    independentVariable=spec['independentVariable'],sourceAndArtifactBindings=len(audit['hashes']),auditCases=5,
    candidateOriginalBodyExecutions=4,candidateCompleteNativePassCount=1,candidateNativeFailCount=3,diagnosticGpuContexts=27,
    actualOutcomes=audit['outcomes'],compiledOriginalTestIdentities=412,compiledOriginalIgnoredIdentities=110,originalBodyRetries=0,
    productSourceChanged=False,productCorrectionAdopted=False,nativeOriginalTestsExecuted=0,
    originalSelectedRustLedgerChanged=False,originalOraclesTolerancesAndBudgetsChanged=False,
    publicProjectSdkAdmission=False,actualPresentedFrames='NOT_RUN',StudioMemoryLeakRootCause='UNRESOLVED',qualification='NOT_RUN',formalAdmission=False,
    scope=spec['scope'],next='This preserves8bit per-draw storage but does not resolve strict node pixels and regresses the Iris morph comparison. Do not adopt or rerun unchanged;any next hypothesis must add independently justified evidence.')
text=('2026-10-11: New private per-draw original Bgra8UnormSrgb intermediate withcompatibleBgra8Unorm MSAA sample view preservesalbedoSource16/cpuFloat32,fixedlinear1023 anduniformidentity againstpriorfloatingtarget candidate. '
      'Fresh private compilation retains all412compiledtests/110compiledignored andbyte-identical originaltwo named bodies and112neutralcopies;allfour predeterminedGPU actors finish. '
      'Nativeoutcomes NVIDIA-morphPASS,NVIDIA-nodeFAIL,Iris-morphFAIL,Iris-nodeFAIL,27actualGPUcontexts. Bothnodefirstcases retain155onebytepixeldifferences;Iris-smilemean0.100712890625 exceedsunchanged0.1. '
      'Five independent outcome-audit cases pass;three actualnative failures retained,not promoted. One precompile artifactpath failure andone caller-directory argument failure occur before native admission and are retained;zero nativebody retries. '
      'Private candidate rejected,no productsource/SDK/window/defaultpolicy admission andno driveralgorithm claim. '
      'Formal33/48,native112/109/3/37 and140selectedRustprocesses,original4closingFAIL,allfrozenoracles/budgets,physical-outputdeferral andpendingapproval unchanged.')
append=dict(gaps=[text],evidencePointers=['/currentPrivateSrgb8IntermediateResolve/audit/receipt'],diagnosticPointers=['/currentPrivateSrgb8IntermediateResolve/result/receipt'])
out=Path(tempfile.mkdtemp(prefix='record-',dir=BASE));before={}
for p in docs:
    before[p]=sha(ROOT/p);shutil.copyfile(ROOT/p,out/Path(p).name)
shutil.copyfile(PRIOR.parent/'mirror-inputs.json',out/'mirror-inputs.json')
record=dict(identity='r16-private-srgb8-intermediate-record/1',status='PREPARED_FOR_WRITE_AND_VERIFICATION',documents=docs,
    beforeDocumentHashes=before,protectedHashes=copy.deepcopy(prior['protectedHashes']),port=port,acceptanceAppend=append,
    unchangedOriginalLedgerPort=original,priorRecord=str(PRIOR),qualification='NOT_RUN',formalAdmission=False)
write(out/'record.json',record)
for p in docs[:2]:
    d=read(ROOT/p);assert 'currentPrivateSrgb8IntermediateResolve'not in d
    d['currentPrivateSrgb8IntermediateResolve']=port;d['currentR16ClosingAssembly']['privateSrgb8IntermediateResolve']=port;write(ROOT/p,d)
d=read(ROOT/docs[2]);case=next(c for c in d['cases']if c['id']=='P86-02-C1')
for k,v in append.items():case.setdefault(k,[]).extend(v)
write(ROOT/docs[2],d)
subprocess.run(['node','scripts/sync-engine-board-docs.ts'],cwd=ROOT,check=True,timeout=30)
for p in docs[:2]:
    d=read(ROOT/p);assert d['currentOriginalRustIgnoredExecutions']==d['currentR16ClosingAssembly']['originalRustIgnoredExecutionSupplement']==original
    assert d.pop('currentPrivateSrgb8IntermediateResolve')==d['currentR16ClosingAssembly'].pop('privateSrgb8IntermediateResolve')==port
    assert d==read(out/Path(p).name),p
old,new=read(out/Path(docs[2]).name),read(ROOT/docs[2])
oc=next(c for c in old['cases']if c['id']=='P86-02-C1');nc=next(c for c in new['cases']if c['id']=='P86-02-C1')
for k,v in append.items():
    assert nc[k]==oc.get(k,[])+v
    if k in oc:nc[k]=copy.deepcopy(oc[k])
    else:nc.pop(k)
assert old==new
mirrors=read(out/'mirror-inputs.json');assert len(mirrors)==27
for p in mirrors:assert(ROOT/p).read_bytes()==(ROOT/'public/engine-functional'/p).read_bytes(),p
for p,h in prior['protectedHashes'].items():assert sha(ROOT/p)==h,p
for p,h in audit['hashes'].items():assert sha(ROOT/p)==h,p
for value in port.values():
    if isinstance(value,dict)and'receipt'in value:assert sha(ROOT/value['receipt'])==value['receiptSha256']
assert original['identity']=='r16-current-original-rust-ignored-executions/27'
assert(original['selectedOriginalIgnoredIdentityCount'],original['passedOriginalIgnoredIdentityCount'],len(original['failedOriginalIgnoredIdentities']),original['currentByteBoundOriginalIgnoredIdentityCount'],original['scopedNativeTestProcesses'])==(112,109,3,37,140)
assert original['physicalSecondOutput']=='DEFERRED_NOT_RUN'
assert read(ROOT/'docs/testing/R17-CONSTRUCTION-WORK-ORDER-PROPOSAL.json')['ownerApproval']is None
assert read(ROOT/'artifacts/engine-functional/r16-original-player-cache-residency/prepared-yg7lx007/budget-measurement-proposal.json')['ownerApproval']is None
verification=dict(status='PASS_RECORDED_REJECTED_PRIVATE_SRGB8_OUTCOMES_ONLY',mirrors=27,artifactBindings=len(audit['hashes']),protectedPaths=len(prior['protectedHashes']),
    candidateNativeExecutions=4,candidateNativePasses=1,candidateNativeFailures=3,contexts=27,formalProgress=33,originalLedgerChanged=False,productChanged=False,qualification='NOT_RUN',formalAdmission=False)
write(out/'post-write-verification.json',verification);record['status']='RECORDED_AND_POST_WRITE_VERIFIED';write(out/'record.json',record)
print(json.dumps(dict(root=str(out),status=record['status'],verification=verification)))
