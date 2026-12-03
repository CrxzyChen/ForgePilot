"""Record seven original morph executions without changing whole-round acceptance."""
import copy
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import tempfile

ROOT=Path(__file__).resolve().parents[2]
BASE=ROOT/'artifacts/engine-functional/r16-original-player-morph-math-tests'
run=BASE/'prepared-3_my0twy'
prior=ROOT/'artifacts/engine-functional/r16-original-player-mesh-binding-tests/record-f5iclh1w'
out=Path(tempfile.mkdtemp(prefix='record-',dir=BASE))
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))


def digest(path):
    with Path(path).open('rb') as stream:return hashlib.file_digest(stream,'sha256').hexdigest()


def write(path,value):
    Path(path).write_text(json.dumps(value,ensure_ascii=False,indent=2)+'\n',encoding='utf8')


old=read(prior/'record.json');documents=old['documents'];previous=read(ROOT/documents[0])['currentOriginalRustIgnoredExecutions']
assert previous==old['port'] and previous['identity']=='r16-current-original-rust-ignored-executions/19'
audit=read(run/'audit-result.json');contract=read(run/'contract.json');binding=read(contract['testBuildBinding'])
assert audit['status']=='PASS_ORIGINAL_MORPH_GPU_PART_CAPTURE_LAYERS_MACHINE_SAMPLING_RETARGET_EVIDENCE_ONLY'
assert len(audit['nativeOutcomes'])==7 and all(c['status']=='PASS' and c['exitCode']==0 for c in audit['nativeOutcomes'])
for p,h in audit['hashes'].items():assert digest(p)==h,p
protected=copy.deepcopy(old['protectedHashes'])
for p,h in protected.items():assert digest(ROOT/p)==h,p
port=copy.deepcopy(previous)
port['priorIdentity'],port['priorStatus']=port['identity'],port['status']
port['identity']='r16-current-original-rust-ignored-executions/20'
port['status']='EIGHTY_NINE_ORIGINAL_IDENTITIES_EIGHTY_SIX_SELECTED_PASS_THREE_FAIL_FOURTEEN_CURRENT_SOURCE_IDENTITIES'
receipt=str((run/'audit-result.json').relative_to(ROOT)).replace('\\','/')
port['receipts'].append(receipt);port['receiptSha256'][receipt]=digest(run/'audit-result.json')
for name in ('contract.json','audit-contract.json'):port['contracts'].append(str((run/name).relative_to(ROOT)).replace('\\','/'))
selected=[dict(target='player',name=c['id']) for c in audit['nativeOutcomes']]
assert all(c not in port['selectedOriginalIgnoredIdentities'] for c in selected)
port['selectedOriginalIgnoredIdentities'].extend(selected)
for key in ['selectedOriginalIgnoredIdentityCount','passedOriginalIgnoredIdentityCount','currentByteBoundOriginalIgnoredIdentityCount',
    'directOriginalHarnessCaseExecutions','directOriginalHarnessExecutionsEligibleForScopedOriginalOutcomes','scopedNativeTestProcesses']:port[key]+=7
port['remainingWithoutSelectedCurrentNamedExecution']-=7
port['scopedAuditCases']+=len(audit['cases']);port['detachedFalseExecutionRejections']+=len(audit['controls'])
port['sourceEpoch']='Current source retains two separately frozen error-context fixes (layer4MiB explanation and exact animated model hash-read explanation); no success, hash, path, budget or tolerance change. Copied debug test executable cb66b2a9c0fe88a4496188658ac8c92a84f4ae9e87cd21aa15cfa2098d53085e binds all1682 current inputs, actual package opt3/debug assertions/overflow checks. Fourteen selected original identities are current-source byte-bound: original full scene, six mesh/event/layer/machine/weight/mapping tests and seven morph corner/part-frame/capture/layers/machine/sampling/retarget tests. Other75 retain complete explicit prior-source evidence, never automatic current qualification. Original selected89/86PASS/3FAIL,23 without selected execution;107 direct originals/4nested helpers/2additional existing default units=113 scoped native processes,105 eligible original executions/2diagnostic originals. Ordinary ReleasePlayer unchanged; global/default112/two-host/SDK/StudioGPU/RSS/formal qualification remains unaccepted.'
port['scope']+=' Seven more unchanged current-source morph originals executed without product rebuild:18 exact neutral copies and one root-only relocation.65corner GPU samples/65part-frame samples/216layer cases/274machine samples/1650sampler cases/67retarget samples plus one exact captured catalog. Current TS corner bytes/influences/immutable base/capture/layer/machine/sampling/retarget exact; current part-frame fields retain original2e-6 analytic tolerance.29 original body macros retained, native1e-6 input/2e-5 GPU fields/1e-10 weights unchanged;10invalid sampling resources/7invalid retarget profiles and original model-hash/default/override/unknown/NaN guards reached. One direct GPU helper retains original non-CPU assertion, with no separately exported adapter/readback stream; no image baseline or Studio/mainpass GPU claim. Two zero-native preparation collector errors (keyed document libraries and capture return wrapper) are immutable and preserved, reference corrected only; fixtures/oracles/native assertions unchanged. Five evidence checks/42 controls. All three selected original failures remain.'
port['morphMathSupplement']=dict(identity='r16-current-original-morph-math-supplement/1',status=audit['status'],receipt=receipt,
    nativeReceipt=str((run/'result.json').relative_to(ROOT)).replace('\\','/'),contracts=[str((run/n).relative_to(ROOT)).replace('\\','/') for n in ['contract.json','audit-contract.json']],
    currentTsReference=str((run/'current-ts-reference.json').relative_to(ROOT)).replace('\\','/'),currentTestBuildBinding=contract['testBuildBinding'],
    currentExecutableSha256=binding['sha256'],currentSourceInputCount=1682,compilerProfile=binding['compilerProfile'],newCurrentByteBoundSelectedOriginalIdentities=7,
    nativeOutcomes=audit['nativeOutcomes'],originalHistoricalTestBodyMacroAssertions=29,sourceTestIdentitiesRetained=677,sourceMacroAssertionsRetained=4234,
    originalNeutralCopies=18,rootOnlyRelocations=1,historicalProjectSdkAdmission=False,currentTsComparisonsExact=True,
    sampleCounts=audit['sampleCounts'],invalidSamplingResources=10,invalidRetargetProfiles=7,originalGpuThresholds=audit['originalGpuThresholds'],originalWeightThreshold=1e-10,
    actualLoggedHardwareGpuContexts=0,directGpuHelpersWithoutExportedAdapterIdentity=1,hardwareProvenanceLimitation=audit['hardwareProvenanceLimitation'],
    originalResourceMutations=audit['originalResourceMutations'],scopedAuditCaseCount=5,detachedControlCount=42,
    preservedPreparationFailures=audit['preservedPreparationFailures'],preparationFailureNativeProcesses=0,productRebuilt=False,productReleaseRebuilt=False,
    originalCriteriaOracleAndBudgetsUnchanged=True,default112IgnoresUnchanged=True,currentByteBoundSelectedOriginalIdentities=14,priorSourceEpochOriginalIdentities=75,
    StudioMemoryLeakRootCause='UNRESOLVED',qualification='NOT_RUN',formalAdmission=False)
gap='2026-10-10: Seven unchanged original morph corner-GPU/part-transform/capture/layer/machine/shared-sampling/expression-retarget identities now execute against current1682-input opt3 debug test binary, allPASS.18 exact neutral copies and one root relocation only; no historical project or public SDK admission. Current TS exact corner bytes/base/influences/catalog/layer/machine/sampling/retarget, original part-frame2e-6 tolerance retained.65corner/65part-frame/216layer/274machine/1650sampling/67retarget samples,29 original body macros preserved. Original GPU1e-6input/2e-5readback and1e-10weight thresholds unchanged;10invalid sampling resources/7invalid retarget profiles plus all original model-hash/default/override/unknown/NaN rejections reached. Direct GPU original non-CPU assertion executed without separately exported adapter identity/readback stream; this does not resolve default NVIDIA smile image mismatch or Studio GPU qualification. Two reference-collector preparation failures retained (document-library shape/capture wrapper), zero native processes and no product or fixture change. Five scoped evidence checks/42 controls. Cumulative selected89/86PASS/3FAIL,23unexecuted; current-source14/prior-source75;107direct/4helpers/2targeted units=113native processes,105eligible originals/2diagnostics. Three original failures, default112ignores, four formal closingFAIL, criteria/budgets/oracles, pending proposals/deferred audio/formal33of48 unchanged. Studio memory root cause and whole-suite/GPU/RSS/SDK/two-host qualification remain unresolved/unaccepted.'
append=dict(gaps=[gap],evidencePointers=['/currentOriginalRustIgnoredExecutions/receipts/24'],diagnosticPointers=['/currentOriginalRustIgnoredExecutions/receipts/24'])
before={}
for name in documents:before[name]=digest(ROOT/name);shutil.copyfile(ROOT/name,out/Path(name).name)
shutil.copyfile(prior/'mirror-inputs.json',out/'mirror-inputs.json')
record=dict(identity='r16-original-morph-math-evidence-record/1',status='PREPARED_FOR_WRITE_AND_VERIFICATION',documents=documents,
    beforeDocumentHashes=before,protectedHashes=protected,port=port,acceptanceAppend=append,priorRecord=str(prior/'record.json'),
    qualification='NOT_RUN',formalAdmission=False,postWriteVerification=str(out/'post-write-verification.json'))
write(out/'record.json',record)
shutil.copyfile(ROOT/'scripts/engine/verify-r16-original-morph-math-record.py',out/'verify-record.py')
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
