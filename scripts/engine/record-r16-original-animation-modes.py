"""Record scoped mixed native outcomes without changing any frozen acceptance gate."""
import copy
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r16-original-player-animation-modes-tests'
run = BASE / 'prepared-ff1493rz'
prior = ROOT / 'artifacts/engine-functional/r16-original-player-animation-draw-tests/record-jrf43jgu'
out = Path(tempfile.mkdtemp(prefix='record-',dir=BASE))
read = lambda path: json.loads(Path(path).read_text(encoding='utf8'))


def digest(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream,'sha256').hexdigest()


def write(path,value):
    Path(path).write_text(json.dumps(value,ensure_ascii=False,indent=2)+'\n',encoding='utf8')


old = read(prior/'record.json')
documents = old['documents']
previous = read(ROOT/documents[0])['currentOriginalRustIgnoredExecutions']
assert previous == old['port'] and previous['identity']=='r16-current-original-rust-ignored-executions/16'
audit = read(run/'audit-result.json')
assert [c['status'] for c in audit['nativeOutcomes']] == ['PASS','FAIL','PASS','PASS','FAIL','PASS','PASS']
assert not audit['failures'] and not audit['skips'] and not audit['changedInputs']
for path,h in audit['hashes'].items(): assert digest(path)==h,path
for path,h in old['protectedHashes'].items(): assert digest(ROOT/path)==h,path
port = copy.deepcopy(previous)
port['priorIdentity'],port['priorStatus']=port['identity'],port['status']
port['identity']='r16-current-original-rust-ignored-executions/17'
port['status']='SEVENTY_SIX_ORIGINAL_IDENTITIES_SEVENTY_TWO_SELECTED_PASS_FOUR_FAIL_WITH_MORPH_AND_MODEL_DIAGNOSTICS'
receipt=str((run/'audit-result.json').relative_to(ROOT)).replace('\\','/')
port['receipts'].append(receipt);port['receiptSha256'][receipt]=digest(run/'audit-result.json')
for name in ('contract.json','audit-contract.json'):port['contracts'].append(str((run/name).relative_to(ROOT)).replace('\\','/'))
for case in audit['nativeOutcomes'][:6]:
    item=dict(target='player',name=case['id']);assert item not in port['selectedOriginalIgnoredIdentities']
    port['selectedOriginalIgnoredIdentities'].append(item)
    if case['status']=='FAIL':port['failedOriginalIgnoredIdentities'].append(item)
port['selectedOriginalIgnoredIdentityCount']+=6
port['passedOriginalIgnoredIdentityCount']+=4
port['currentByteBoundOriginalIgnoredIdentityCount']+=6
port['remainingWithoutSelectedCurrentNamedExecution']-=6
for key in ('directOriginalHarnessCaseExecutions','directOriginalHarnessExecutionsEligibleForScopedOriginalOutcomes','scopedNativeTestProcesses'):port[key]+=7
port['scopedAuditCases']+=5;port['detachedFalseExecutionRejections']+=63
port['originalAssertionMacroCounts'].update(layerDraw=9,morphDraw=9,nodeMorphMachineDraw=7,retargetDraw=5,sceneAnimationDraw=10,rootWorldPoseDraw=4)
port['sourceEpoch']+=' Seven native harnesses for six additional original identities bind unchanged1682 current source/debug binary:5 process passes (ordinary/root-extracted retarget both),2 genuine failures; distinct selected76/72PASS/4FAIL, current-source34/prior-source42. Original-outcome eligible direct harnesses91, diagnostic exclusions2. No product source change in this batch.'
port['scope']+=' Layer/morph/node-morph-machine/ordinary and root-extracted retarget/analytic scene/root-world-pose original assertions execute on113 exact neutral resource/snapshot/historical WebGL image copies.44 historical body macros retained; failures preserve unreached branches.60 actual NVIDIA/Vulkan contexts,11 independently exact exportedRGBA pairs,5 evidence checks and63 false-execution/device controls audited. Morph smile historical WebGL mean0.1057080078125 exceeds original0.1 (fractionOverTwo0.004209798177083333 is below0.005):FAIL, no oracle/tolerance change. Analytic scene reaches motion/paused/multiple-instance/GPU-bound/center assertions; fails on original stale-mesh error-context assertion because actualMODEL_RESOURCE_READ_FAILED/RESOURCE_CONTENT_HASH_MISMATCH lacks originalPublished animation mesh changed wording. The read fails closed, but original diagnostic assertion remains FAIL. Product/RSS/two-host/StudioGPU/global/default112/formal qualifications remain unaccepted.'
port['animationModeSupplement']=dict(identity='r16-original-player-animation-mode-supplement/1',status='FIVE_NATIVE_PROCESS_PASS_TWO_FAIL_SIX_DISTINCT_ORIGINAL_IDENTITIES',receipt=receipt,
    nativeReceipt=str((run/'result.json').relative_to(ROOT)).replace('\\','/'),nativeOutcomes=audit['nativeOutcomes'],nativeFailures=audit['nativeFailures'],
    currentTsReference=str((run/'current-ts-reference.json').relative_to(ROOT)).replace('\\','/'),currentSourceInputCount=1682,byteIdenticalCopies=113,
    historicalWebGlOracleCopies=8,originalHistoricalTestBodyMacroAssertions=44,originalAssertions=audit['originalAssertions'],
    failureBranches='SOURCE_PRESERVATION_ONLY_UNREACHED_FAILURE_BRANCHES_NOT_CLAIMED_EXECUTED',actualHardwareGpuContexts=60,actualAdapterRaw=audit['actualAdapterRaw'],
    independentExactRgbaComparisons=audit['independentExactRgbaComparisons'],measuredPixelObservations=audit['measuredPixelObservations'],nativeReports=audit['nativeReports'],
    scopedAuditCaseCount=5,detachedControlCount=63,productSourceChanged=False,productReleaseRebuilt=False,
    morphFailure=dict(status='FAIL_PRESERVED',location='crates/player/src/animation_draw.rs:537',expression='expression-smile',meanAbsoluteChannelError=0.1057080078125,meanLimit=0.1,fractionOverTwo=0.004209798177083333,fractionLimit=0.005,driverCause='UNRESOLVED',oracleChanged=False,toleranceChanged=False),
    sceneFailure=dict(status='FAIL_PRESERVED',location='crates/player/src/animation_draw.rs:886',actual='MODEL_RESOURCE_READ_FAILED: mesh model.glb: RESOURCE_CONTENT_HASH_MISMATCH',missingOriginalContext='Published animation mesh changed',priorNativePixelAndBoundsAssertions='REACHED_AND_PASSED',hashRejection='FAIL_CLOSED_PRESERVED',laterModelAndDescriptorMutationBranches='NOT_REACHED'),
    historicalProjectSdkAdmission=False,publicSdkSupportEstablished=False,historicalWebGlOraclesReplaced=False,currentStudioWebGlQualification='NOT_RUN',
    StudioMemoryLeakRootCause='UNRESOLVED',qualification='NOT_RUN',formalAdmission=False)
gap='2026-10-10: Six additional original animation_draw identities execute in seven owned processes. Layer/node morph machine/ordinary and root-extracted retarget/root-world-pose pass; morph and analytic scene fail and remain unaccepted. Morph smile historical WebGL mean0.1057080078125 exceeds unchanged0.1 threshold; fraction0.004209798177083333 below0.005. Scene motion/paused/instances/bounds/centers pass, but original stale-mesh assertion requires Published animation mesh changed context; current fail-closedMODEL_RESOURCE_READ_FAILED: mesh model.glb: RESOURCE_CONTENT_HASH_MISMATCH lacks it. Later mutation assertions not reached.113 byte-identical neutral/snapshot/historical oracle copies,44 retained historical macros,60 actual NVIDIA/Vulkan contexts,11 independent exact exportedRGBA pairs,5 evidence checks/63 controls audited. CurrentTS matches node-machine morph weights and root-rebase actor exactly. Selected76/72PASS/4FAIL,36 without execution,current-source34/prior-source42,93 direct harnesses/4nested/97 total native test processes,91 selected-eligible/2diagnostic. Default112 ignores, four original formal closingFAIL, frozen thresholds/oracles/budgets, pending owner proposals, deferred second audio output and formal33/48 remain unchanged. No Studio RSS root cause or current WebGL/SDK/two-host/global qualification claimed.'
append=dict(gaps=[gap],evidencePointers=['/currentOriginalRustIgnoredExecutions/receipts/21'],diagnosticPointers=['/currentOriginalRustIgnoredExecutions/receipts/21'])
before={}
for name in documents:before[name]=digest(ROOT/name);shutil.copyfile(ROOT/name,out/Path(name).name)
shutil.copyfile(prior/'mirror-inputs.json',out/'mirror-inputs.json')
verify=(prior/'verify-record.py').read_text(encoding='utf8')
changes={
    "port['selectedOriginalIgnoredIdentityCount'] == 70":"port['selectedOriginalIgnoredIdentityCount'] == 76",
    "port['remainingWithoutSelectedCurrentNamedExecution'] == 42":"port['remainingWithoutSelectedCurrentNamedExecution'] == 36",
    "port['passedOriginalIgnoredIdentityCount'] == 68":"port['passedOriginalIgnoredIdentityCount'] == 72",
    "port['currentByteBoundOriginalIgnoredIdentityCount'] == 28":"port['currentByteBoundOriginalIgnoredIdentityCount'] == 34",
    "len(port['receipts']) == 21":"len(port['receipts']) == 22",
    "port['scopedAuditCases'] == 96":"port['scopedAuditCases'] == 101",
    "port['detachedFalseExecutionRejections'] == 600":"port['detachedFalseExecutionRejections'] == 663",
    "port['directOriginalHarnessCaseExecutions'] == 86":"port['directOriginalHarnessCaseExecutions'] == 93",
    "port['scopedNativeTestProcesses'] == 90":"port['scopedNativeTestProcesses'] == 97",
    "port['directOriginalHarnessExecutionsEligibleForScopedOriginalOutcomes'] == 84":"port['directOriginalHarnessExecutionsEligibleForScopedOriginalOutcomes'] == 91",
    "dict(target='player', name='animation_node_residency_test::node_residency_pixels_work_and_validation')]":"dict(target='player', name='animation_node_residency_test::node_residency_pixels_work_and_validation'),\n    dict(target='player', name='animation_draw::tests::renders_morph'),\n    dict(target='player', name='animation_draw::tests::renders_scene_animation')]",
    'len(scripts) == 8':'len(scripts) == 4', 'currentByteBoundOriginalIdentities=28':'currentByteBoundOriginalIdentities=34',
    'selectedOriginalIdentities=70':'selectedOriginalIdentities=76','latestSelectedNativePassed=68':'latestSelectedNativePassed=72',
    'unresolvedOriginalNativeFailures=2':'unresolvedOriginalNativeFailures=4','originalCasesWithNoSelectedNamedExecution=42':'originalCasesWithNoSelectedNamedExecution=36',
    'directOriginalHarnessExecutions=86':'directOriginalHarnessExecutions=93','originalEligibleHarnessExecutions=84':'originalEligibleHarnessExecutions=91','totalNativeTestProcesses=90':'totalNativeTestProcesses=97',
}
for a,b in changes.items():assert verify.count(a)==1,a;verify=verify.replace(a,b)
check="""
modes=port['animationModeSupplement']
assert [c['status'] for c in modes['nativeOutcomes']]==['PASS','FAIL','PASS','PASS','FAIL','PASS','PASS']
assert modes['byteIdenticalCopies']==113 and modes['historicalWebGlOracleCopies']==8
assert modes['originalHistoricalTestBodyMacroAssertions']==44 and modes['actualHardwareGpuContexts']==60
assert len(modes['independentExactRgbaComparisons'])==11 and modes['scopedAuditCaseCount']==5 and modes['detachedControlCount']==63
assert modes['morphFailure']['meanAbsoluteChannelError']==0.1057080078125 and modes['morphFailure']['toleranceChanged'] is False
assert modes['sceneFailure']['hashRejection']=='FAIL_CLOSED_PRESERVED'
assert modes['sceneFailure']['laterModelAndDescriptorMutationBranches']=='NOT_REACHED'
assert modes['publicSdkSupportEstablished'] is False and modes['productSourceChanged'] is False
"""
verify=verify.replace("scripts = record['newPythonScripts']",check+"\nscripts = record['newPythonScripts']")
(out/'verify-record.py').write_text(verify,encoding='utf8')
record=dict(identity='r16-original-player-animation-modes-evidence-record/1',status='PREPARED_FOR_WRITE_AND_VERIFICATION',documents=documents,beforeDocumentHashes=before,
    protectedHashes=old['protectedHashes'],port=port,acceptanceAppend=append,newPythonScripts=['scripts/engine/'+n for n in ['prepare-r16-original-animation-modes.py','run-r16-original-animation-modes.py','check-r16-original-animation-modes.py']]+[str((out/'verify-record.py').relative_to(ROOT)).replace('\\','/')],
    launcherCorrection=old['launcherCorrection'],qualification='NOT_RUN',formalAdmission=False,postWriteVerification=str(out/'post-write-verification.json'))
write(out/'record.json',record)
for name in documents[:2]:
    data=read(ROOT/name);assert data['currentOriginalRustIgnoredExecutions']==previous
    data['currentOriginalRustIgnoredExecutions']=port;data['currentR16ClosingAssembly']['originalRustIgnoredExecutionSupplement']=port;write(ROOT/name,data)
data=read(ROOT/documents[2]);case=next(c for c in data['cases'] if c['id']=='P86-02-C3')
for key,rows in append.items():case.setdefault(key,[]).extend(rows)
write(ROOT/documents[2],data)
subprocess.run(['node','scripts/sync-engine-board-docs.ts'],cwd=ROOT,check=True,timeout=30)
subprocess.run(['node','--check','scripts/engine/reference-r16-original-animation-modes.mjs'],cwd=ROOT,check=True,timeout=30)
completed=subprocess.run(['python',str(out/'verify-record.py')],cwd=ROOT,capture_output=True,text=True,encoding='utf8',timeout=60)
(out/'verification-stdout.txt').write_text(completed.stdout,encoding='utf8');(out/'verification-stderr.txt').write_text(completed.stderr,encoding='utf8')
assert completed.returncode==0,str(out/'verification-stderr.txt')
record['status']='RECORDED_AND_POST_WRITE_VERIFIED';write(out/'record.json',record)
print(json.dumps(dict(root=str(out),status=record['status'],verification=read(out/'post-write-verification.json'))))
