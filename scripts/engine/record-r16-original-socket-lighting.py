"""Record full socket branches and scoped lighting pixels, preserving collector failure and phase limits."""
import copy
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import tempfile

ROOT=Path(__file__).resolve().parents[2]
BASE=ROOT/'artifacts/engine-functional/r16-original-player-socket-lighting-tests';run=BASE/'prepared-ulzqzfss'
prior=ROOT/'artifacts/engine-functional/r16-original-player-animation-catalog-tests/record-zq1a2g48'
out=Path(tempfile.mkdtemp(prefix='record-',dir=BASE));read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))


def digest(path):
    with Path(path).open('rb') as stream:return hashlib.file_digest(stream,'sha256').hexdigest()


def write(path,value):
    Path(path).write_text(json.dumps(value,ensure_ascii=False,indent=2)+'\n',encoding='utf8')


old=read(prior/'record.json');documents=old['documents'];previous=read(ROOT/documents[0])['currentOriginalRustIgnoredExecutions']
assert previous==old['port'] and previous['identity']=='r16-current-original-rust-ignored-executions/21'
audit=read(run/'audit-result.json');contract=read(run/'contract.json');binding=read(contract['testBuildBinding'])
assert audit['status']=='PASS_ORIGINAL_SOCKET_IK_AMBIENT_AND_POINT_PIPELINE_EVIDENCE_ONLY'
assert len(audit['nativeOutcomes'])==5 and all(c['status']=='PASS' and c['exitCode']==0 for c in audit['nativeOutcomes'])
assert audit['additionalNativeExecutions']==0 and len(audit['independentExactRgbaComparisons'])==10
for p,h in audit['hashes'].items():assert digest(p)==h,p
protected=copy.deepcopy(old['protectedHashes'])
for p,h in protected.items():assert digest(ROOT/p)==h,p
port=copy.deepcopy(previous);port['priorIdentity'],port['priorStatus']=port['identity'],port['status']
port['identity']='r16-current-original-rust-ignored-executions/22'
port['status']='ONE_HUNDRED_ONE_ORIGINAL_LEDGER_IDENTITIES_NINETY_EIGHT_SELECTED_PASS_THREE_FAIL_TWENTY_SIX_CURRENT_SOURCE_IDENTITIES'
receipt=str((run/'audit-result.json').relative_to(ROOT)).replace('\\','/')
port['receipts'].append(receipt);port['receiptSha256'][receipt]=digest(run/'audit-result.json')
for name in ('contract.json','audit-contract.json','audit-contract-v2.json'):port['contracts'].append(str((run/name).relative_to(ROOT)).replace('\\','/'))
selected=[dict(target='player',name=c['id']) for c in audit['nativeOutcomes']];assert all(c not in port['selectedOriginalIgnoredIdentities'] for c in selected)
port['selectedOriginalIgnoredIdentities'].extend(selected)
for key in ['selectedOriginalIgnoredIdentityCount','passedOriginalIgnoredIdentityCount','currentByteBoundOriginalIgnoredIdentityCount',
    'directOriginalHarnessCaseExecutions','directOriginalHarnessExecutionsEligibleForScopedOriginalOutcomes','scopedNativeTestProcesses']:port[key]+=5
port['remainingWithoutSelectedCurrentNamedExecution']-=5;port['scopedAuditCases']+=len(audit['cases']);port['detachedFalseExecutionRejections']+=len(audit['controls'])
port['sourceEpoch']='Current source retains two separately frozen error-context fixes (layer4MiB explanation and exact animated model hash-read explanation); no success, hash, path, budget or tolerance change. Copied debug test executable cb66b2a9c0fe88a4496188658ac8c92a84f4ae9e87cd21aa15cfa2098d53085e binds all1682 current inputs, actual package opt3/debug assertions/overflow checks. Twenty-six selected original R16-ledger identities are current-source byte-bound: full original scene, six mesh/event/layer/machine/weight/mapping, seven morph math/capture, seven retarget/node/catalog/batch/packet/snapshot and five socket/ambient/point pipeline tests. Other75 retain complete explicit prior-source evidence, never automatic current qualification. Original selected101/98PASS/3FAIL,11 without selected execution;119 direct originals/4nested helpers/2additional existing default units=125 scoped native processes,117 eligible original executions/2diagnostic originals. Point pipeline test was introduced after the historical677-test migration baseline: full current source/build bound, not included in historical macro proof. Ordinary ReleasePlayer unchanged; global/default112/two-host/SDK/StudioGPU/RSS/formal qualification remains unaccepted.'
port['scope']+=' Five more unchanged original R16-ledger socket/ambient/point identities executed without product rebuild:52 exact complete neutral resource copies and six root relocations, four machine/layer IK combinations with/without root and saved-socket clip/layer/root-layer plus machine-root branches fully exercised, current TS socket matrices exact. Four historical bodies/23macros retained; the existing R15 point-light test has complete current-source/build binding and is outside the historical677 proof.27 actual ambient frames with original<2sRGBchannel tolerance and 10point pipeline frames across threeBRDFs, color/cache/slot-four/radius/removal/shadow-map resize/device recreation;10 independently exact128x128 RGBA pairs including device recreation,3 actualNVIDIA/Vulkan contexts. Original socket1e-12/root1e-8/hash/path/clock guards unchanged. Source point-light admission remainsNOT_IMPLEMENTED and600-frame lighting qualificationNOT_RUN; no formal transfer. Five evidence checks/36 controls. First native collector missed a point output marker after libtest prefix, auditfailed; originalPASS5 receipt/outcomes preserved,11same-child produced artifacts recovered/copied/hash-bound from original terminalstdout with0native reruns, separate immutablev2audit. All three unresolved native failures remain.'
port['socketLightingSupplement']=dict(identity='r16-current-original-socket-lighting-supplement/1',status=audit['status'],receipt=receipt,
    nativeReceipt=str((run/'result-v2.json').relative_to(ROOT)).replace('\\','/'),originalNativeReceipt=str((run/'result.json').relative_to(ROOT)).replace('\\','/'),
    contracts=[str((run/n).relative_to(ROOT)).replace('\\','/') for n in ['contract.json','audit-contract.json','audit-contract-v2.json']],
    currentTsReference=str((run/'current-ts-reference.json').relative_to(ROOT)).replace('\\','/'),currentTestBuildBinding=contract['testBuildBinding'],
    currentExecutableSha256=binding['sha256'],currentSourceInputCount=1682,compilerProfile=binding['compilerProfile'],newCurrentByteBoundSelectedOriginalIdentities=5,
    nativeOutcomes=audit['nativeOutcomes'],originalHistoricalTestBodyCount=4,originalHistoricalTestBodyMacroAssertions=23,
    additionalCurrentSourceBoundPointTest=audit['additionalCurrentSourceBoundPointTest'],sourceTestIdentitiesRetained=677,sourceMacroAssertionsRetained=4234,
    originalNeutralCopies=52,rootOnlyRelocations=6,historicalProjectSdkAdmission=False,currentTsSocketMatricesExact=True,
    ambientFrames=27,pointFrames=10,ambientAnalyticCenters=audit['ambientAnalyticCenters'],pointReport=audit['pointReport'],
    independentExactRgbaComparisons=audit['independentExactRgbaComparisons'],pointRecreation=audit['pointRecreation'],actualLoggedHardwareGpuContexts=3,actualAdapterRaw=audit['actualAdapterRaw'],
    ikCombinations=4,savedSocketRootLayerBranchExecuted=True,originalAmbientSrgbChannelTolerance=2,originalSocketMatrixTolerance=1e-12,originalRootSocketMatrixTolerance=1e-8,
    sourceLightingAdmission='NOT_IMPLEMENTED',completeLighting600FrameQualification='NOT_RUN',originalResourceMutations=audit['originalResourceMutations'],
    scopedAuditCaseCount=5,detachedControlCount=36,outputRecovery=audit['outputRecovery'],preservedOutputCollectionAuditFailure=audit['preservedOutputCollectionAuditFailure'],
    additionalNativeExecutions=0,productRebuilt=False,productReleaseRebuilt=False,originalCriteriaOracleAndBudgetsUnchanged=True,default112IgnoresUnchanged=True,
    currentByteBoundSelectedOriginalIdentities=26,priorSourceEpochOriginalIdentities=75,StudioMemoryLeakRootCause='UNRESOLVED',qualification='NOT_RUN',formalAdmission=False)
gap='2026-10-10: Five unchanged original R16-ledger socket/ambient/point identities execute against current1682-input opt3 debug binary, allPASS.52 exact neutral copies and six root relocations; current TS socket matrices exact, full fourIK machine/layer combinations with/without root and saved clip/layer/root-layer/machine-root branches reached. Four historical test bodies/23macros retained; existing R15 point test full current source/build bound, outside historical677test proof.27ambient frames retain original<2sRGBchannel tolerance,10point pipeline frames exercise threeBRDF colors/cache/slot-four/radius/removal/shadow-resize/device recreation;10 independently exact128x128RGBA pairs,3 actualNVIDIA/Vulkan contexts. Original1e-12socket/1e-8root/path/hash/clock assertions unchanged. Point source admissionNOT_IMPLEMENTED/600-frame qualificationNOT_RUN, no public SDK or full lighting acceptance. Five evidence checks/36 controls. Initial collector missed point output marker after libtest prefix; original nativePASS5 receipt/outcomes and auditfailure preserved,11original-child artifacts recovered/copied/hash-bound from terminalstdout,zero native reruns,v2audit separate. Selected101/98PASS/3FAIL,11unexecuted; current-source26/prior-source75;119direct/4helpers/2targeted units=125native processes,117eligible originals/2diagnostics. Three original failures/default112ignores/four formal closingFAIL/criteria/budgets/oracles/pending approvals/deferred audio/formal33of48 unchanged. Studio memory root cause and whole-suite/GPU/RSS/SDK/two-host qualification unresolved/unaccepted.'
append=dict(gaps=[gap],evidencePointers=['/currentOriginalRustIgnoredExecutions/receipts/26'],diagnosticPointers=['/currentOriginalRustIgnoredExecutions/receipts/26'])
before={}
for name in documents:before[name]=digest(ROOT/name);shutil.copyfile(ROOT/name,out/Path(name).name)
shutil.copyfile(prior/'mirror-inputs.json',out/'mirror-inputs.json')
record=dict(identity='r16-original-socket-lighting-evidence-record/1',status='PREPARED_FOR_WRITE_AND_VERIFICATION',documents=documents,
    beforeDocumentHashes=before,protectedHashes=protected,port=port,acceptanceAppend=append,priorRecord=str(prior/'record.json'),
    qualification='NOT_RUN',formalAdmission=False,postWriteVerification=str(out/'post-write-verification.json'))
write(out/'record.json',record);shutil.copyfile(ROOT/'scripts/engine/verify-r16-original-socket-lighting-record.py',out/'verify-record.py')
for name in documents[:2]:
    data=read(ROOT/name);assert data['currentOriginalRustIgnoredExecutions']==previous
    data['currentOriginalRustIgnoredExecutions']=port;data['currentR16ClosingAssembly']['originalRustIgnoredExecutionSupplement']=port;write(ROOT/name,data)
data=read(ROOT/documents[2]);case=next(c for c in data['cases'] if c['id']=='P86-02-C3')
for key,rows in append.items():case.setdefault(key,[]).extend(rows)
write(ROOT/documents[2],data)
subprocess.run(['node','scripts/sync-engine-board-docs.ts'],cwd=ROOT,check=True,timeout=30)
completed=subprocess.run(['python',str(out/'verify-record.py')],cwd=ROOT,capture_output=True,text=True,encoding='utf8',timeout=60)
(out/'verification-stdout.txt').write_text(completed.stdout,encoding='utf8');(out/'verification-stderr.txt').write_text(completed.stderr,encoding='utf8')
assert completed.returncode==0,str(out/'verification-stderr.txt')
record['status']='RECORDED_AND_POST_WRITE_VERIFIED';write(out/'record.json',record)
print(json.dumps(dict(root=str(out),status=record['status'],verification=read(out/'post-write-verification.json'))))
