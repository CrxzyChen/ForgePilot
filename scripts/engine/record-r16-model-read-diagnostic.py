"""Record one error-context source epoch and scoped original/targeted checks without widening qualification."""
import copy
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import tempfile

ROOT=Path(__file__).resolve().parents[2]
BASE=ROOT/'artifacts/engine-functional/r16-model-read-diagnostic'
fix=BASE/'fix-9a1hbcbd';run=BASE/'retest-2pig29u4'
prior=ROOT/'artifacts/engine-functional/r16-original-player-animation-modes-tests/record-l3hpweok'
out=Path(tempfile.mkdtemp(prefix='record-',dir=BASE))
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))


def digest(path):
    with Path(path).open('rb') as stream:return hashlib.file_digest(stream,'sha256').hexdigest()


def write(path,value):
    Path(path).write_text(json.dumps(value,ensure_ascii=False,indent=2)+'\n',encoding='utf8')


old=read(prior/'record.json');documents=old['documents'];previous=read(ROOT/documents[0])['currentOriginalRustIgnoredExecutions']
assert previous==old['port'] and previous['identity']=='r16-current-original-rust-ignored-executions/17'
audit=read(run/'audit-result.json');binding=read(fix/'test-binding.json');change=read(fix/'change-contract.json')
assert audit['status']=='PASS_ORIGINAL_SCENE_AND_TARGETED_MODEL_DIAGNOSTIC_CHECKS_ONLY'
assert len(audit['nativeOutcomes'])==3 and all(c['status']=='PASS' for c in audit['nativeOutcomes'])
for p,h in audit['hashes'].items():assert digest(p)==h,p
protected=copy.deepcopy(old['protectedHashes'])
for p,h in protected.items():assert digest(ROOT/p)==h,p
protected['crates/player/src/main.rs']=digest(ROOT/'crates/player/src/main.rs')
port=copy.deepcopy(previous)
port['priorIdentity'],port['priorStatus']=port['identity'],port['status'];port['identity']='r16-current-original-rust-ignored-executions/18'
port['status']='SEVENTY_SIX_ORIGINAL_IDENTITIES_SEVENTY_THREE_SELECTED_PASS_THREE_FAIL_ONE_CURRENT_MODEL_DIAGNOSTIC_SOURCE_EPOCH'
receipt=str((run/'audit-result.json').relative_to(ROOT)).replace('\\','/')
port['receipts'].append(receipt);port['receiptSha256'][receipt]=digest(run/'audit-result.json')
for name in ('contract.json','audit-contract.json'):port['contracts'].append(str((run/name).relative_to(ROOT)).replace('\\','/'))
scene=dict(target='player',name='animation_draw::tests::renders_scene_animation')
assert scene in port['failedOriginalIgnoredIdentities'];port['failedOriginalIgnoredIdentities'].remove(scene)
port['passedOriginalIgnoredIdentityCount']+=1
port['currentByteBoundOriginalIgnoredIdentityCount']=1
port['priorSourceEpochOriginalIgnoredIdentityCount']=75
port['directOriginalHarnessCaseExecutions']+=1
port['directOriginalHarnessExecutionsEligibleForScopedOriginalOutcomes']+=1
port['additionalTargetedDefaultNativeUnitProcesses']=2
port['scopedNativeTestProcesses']+=3
port['scopedAuditCases']+=5;port['detachedFalseExecutionRejections']+=21
port['sourceEpoch']='Current source includes two distinct one-file diagnostic restorations: the earlier layer-resource4MiB explanation and the new main.rs animated model hash-read explanation. The new change is error-context only for an exact failed animated reference, with MODEL_RESOURCE_READ_FAILED and RESOURCE_CONTENT_HASH_MISMATCH codes/hash/path/limit/error propagation preserved; static-only failures retain existing text. New copied debug-test binary cb66b2a9c0fe88a4496188658ac8c92a84f4ae9e87cd21aa15cfa2098d53085e binds all1682 current inputs, actual package test opt3/debug assertions/overflow checks. The original full scene test and two existing default static/current-binding unit checks pass. One distinct selected original identity is current-source byte-bound; the other75 retain complete prior-source evidence, not automatic current-source acceptance. Prior main.rs bytes and old debug test binaries are immutable snapshots. Original selected76/73PASS/3FAIL,36 without execution;94 direct original harnesses/4nested helpers/2additional existing default unit processes=100 scoped native test processes,92 selected-outcome-eligible original executions/2diagnostic originals. Ordinary ReleasePlayer unchanged; global/default112/two-host/SDK/StudioGPU/RSS/formal qualification remains unaccepted.'
port['scope']+=' The one model-read error-context source change is separately frozen/byte-projected and compiled once. Native original scene10historicalbodymacros now fully pass including model metadata and import-source tampering rejection; static admission10 historical macros plus existing physical-binding unit test also pass. Current lexical preservation covers677 original test identities/4234 macro assertions. Scene original8 neutral inputs unchanged,1285 motion pixels and one exact paused/referenceRGBA pair,7 actualNVIDIA/Vulkan contexts,5 scoped evidence checks/21 false-execution-device controls. Prior scene101 failure remains preserved; only its latest scoped original outcome becomesPASS. Morph smile/NVIDIA strict node/exact-fit budget failures remain; no tolerance/oracle/budget changes. Compiler succeeded with opt3, but an initial collector wrongly assumed debug opt0; its failure is retained, binding recovered from original Cargo JSON without recompiling. Only scene is newly current-source; all other75 original selected identities are prior-source evidence.'
port['currentModelReadDiagnostic']=dict(identity='r16-animated-model-hash-read-error-context-restoration/1',status=audit['status'],receipt=receipt,
    nativeReceipt=str((run/'result.json').relative_to(ROOT)).replace('\\','/'),source='crates/player/src/main.rs',beforeSha256=change['beforeSha256'],afterSha256=digest(change['source']),
    beforeSnapshot=str((fix/'main-before.rs').relative_to(ROOT)).replace('\\','/'),afterSnapshot=str((fix/'main-after.rs').relative_to(ROOT)).replace('\\','/'),
    changeContract=str((fix/'change-contract.json').relative_to(ROOT)).replace('\\','/'),sourceChangeDiff=str((fix/'source-change.diff').relative_to(ROOT)).replace('\\','/'),
    priorImmutableTestExecutable=read(run/'contract.json')['priorBuildBinding'],priorExecutableSnapshot=str(ROOT/'artifacts/engine-functional/r16-original-player-motion-math-tests/retest-k2y0l4ew/current-test-target.exe'),
    priorExecutableSha256='b32fb874ac2cf4d5ce73b657d919c610a3015242ac16c2a5745a370bc08d3c74',currentTestBuildBinding=str((fix/'test-binding.json').relative_to(ROOT)).replace('\\','/'),
    currentExecutableSnapshot=binding['snapshot'],currentExecutableSha256=binding['sha256'],mutableCargoTestBuildOutput=binding['executable'],currentSourceInputCount=1682,
    compilerProfile=binding['compilerProfile'],sourceTestIdentitiesRetained=677,sourceMacroAssertionsRetained=4234,originalHistoricalSceneBodyMacroAssertions=10,targetedStaticOriginalBodyMacros=10,
    nativeOutcomes=audit['nativeOutcomes'],originalIgnoredNativeOutcomes=audit['originalIgnoredNativeOutcomes'],targetedDefaultUnitOutcomes=audit['targetedDefaultUnitOutcomes'],
    originalModelAndDescriptorMutations=audit['originalModelAndDescriptorMutations'],sceneMotionRgbaPixels=1285,independentExactRgbaComparisons=audit['independentExactRgbaComparisons'],
    actualHardwareGpuContexts=7,actualAdapterRaw=audit['actualAdapterRaw'],scopedAuditCaseCount=5,detachedControlCount=21,
    preservedCompilerCollectorFailure=str((fix/'build-collector-v1-failure.json').relative_to(ROOT)).replace('\\','/'),compilerExecutionCount=1,productReleaseRebuilt=False,
    previousNativeFailurePreserved=True,resourceHashPathBudgetRejectionUnchanged=True,staticOnlyErrorTextUnchanged=True,publicSdkSupportEstablished=False,
    originalCriteriaOracleAndBudgetsUnchanged=True,currentByteBoundSelectedOriginalIdentities=1,priorSourceEpochOriginalIdentities=75,StudioMemoryLeakRootCause='UNRESOLVED',qualification='NOT_RUN',formalAdmission=False)
gap='2026-10-10: Original analytic scene error-context failure repaired by one frozen main.rs change: add original Published animation mesh changed explanation only to the exact animated preflight hash mismatch; retain MODEL_RESOURCE_READ_FAILED/RESOURCE_CONTENT_HASH_MISMATCH, static-only text, paths/limits/hash validation and error propagation. No success fabricated. Fresh1682-input debug test binary (actual package opt3) passes full original scene, model metadata mutation/import-source mutation assertions and two existing static-hash/current-binding default unit tests.677 original source test identities/4234 macros retained.8 exact original neutral inputs,1285 motion pixels,one exact pausedRGBA pair,7 actualNVIDIA/Vulkan contexts,5 evidence checks/21 controls. Original sceneFAIL retained, latest scoped scenePASS; remaining selected failures are exact-fit budget, strict NVIDIA node baseline and morph smile. Current-source selected1,other75 prior-source evidence; no automatic transfer. Selected76/73PASS/3FAIL,36 unexecuted;94 direct originals/4helpers/2additional targeted units=100 native test processes,92 eligible originals/2diagnostic originals. Cargo succeeded once; metadata collector opt0 assumption failed and was preserved, binding recovered from original Cargo JSON without recompiling. Criteria/oracles/tolerances/budgets, default112 ignores, four formal closingFAIL, pending proposals/deferred audio/formal33/48 unchanged. No Studio memory root cause or global GPU/RSS/SDK/two-host/source qualification.'
append=dict(gaps=[gap],evidencePointers=['/currentOriginalRustIgnoredExecutions/receipts/22'],diagnosticPointers=['/currentOriginalRustIgnoredExecutions/receipts/22'])
before={}
for name in documents:before[name]=digest(ROOT/name);shutil.copyfile(ROOT/name,out/Path(name).name)
shutil.copyfile(prior/'mirror-inputs.json',out/'mirror-inputs.json')
record=dict(identity='r16-model-read-diagnostic-evidence-record/1',status='PREPARED_FOR_WRITE_AND_VERIFICATION',documents=documents,beforeDocumentHashes=before,protectedHashes=protected,port=port,acceptanceAppend=append,
    priorRecord=str(prior/'record.json'),qualification='NOT_RUN',formalAdmission=False,postWriteVerification=str(out/'post-write-verification.json'))
write(out/'record.json',record)
verify_source=ROOT/'scripts/engine/verify-r16-model-read-diagnostic-record.py'
shutil.copyfile(verify_source,out/'verify-record.py')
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
