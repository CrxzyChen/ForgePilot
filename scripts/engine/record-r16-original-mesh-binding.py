"""Record six new scoped original identities while preserving all frozen whole-round failures."""
import copy
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import tempfile

ROOT=Path(__file__).resolve().parents[2]
BASE=ROOT/'artifacts/engine-functional/r16-original-player-mesh-binding-tests'
run=BASE/'prepared-mlhwcgeg'
prior=ROOT/'artifacts/engine-functional/r16-model-read-diagnostic/record-b5kd0brt'
out=Path(tempfile.mkdtemp(prefix='record-',dir=BASE))
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))


def digest(path):
    with Path(path).open('rb') as stream:return hashlib.file_digest(stream,'sha256').hexdigest()


def write(path,value):
    Path(path).write_text(json.dumps(value,ensure_ascii=False,indent=2)+'\n',encoding='utf8')


old=read(prior/'record.json');documents=old['documents'];previous=read(ROOT/documents[0])['currentOriginalRustIgnoredExecutions']
assert previous==old['port'] and previous['identity']=='r16-current-original-rust-ignored-executions/18'
audit=read(run/'audit-result.json');contract=read(run/'contract.json');binding=read(contract['testBuildBinding'])
assert audit['status']=='PASS_ORIGINAL_MESH_EVENT_LAYER_MACHINE_AND_MAPPING_EVIDENCE_ONLY'
assert len(audit['nativeOutcomes'])==6 and all(c['status']=='PASS' and c['exitCode']==0 for c in audit['nativeOutcomes'])
for p,h in audit['hashes'].items():assert digest(p)==h,p
protected=copy.deepcopy(old['protectedHashes'])
for p,h in protected.items():assert digest(ROOT/p)==h,p
port=copy.deepcopy(previous)
port['priorIdentity'],port['priorStatus']=port['identity'],port['status']
port['identity']='r16-current-original-rust-ignored-executions/19'
port['status']='EIGHTY_TWO_ORIGINAL_IDENTITIES_SEVENTY_NINE_SELECTED_PASS_THREE_FAIL_SEVEN_CURRENT_SOURCE_IDENTITIES'
receipt=str((run/'audit-result.json').relative_to(ROOT)).replace('\\','/')
port['receipts'].append(receipt);port['receiptSha256'][receipt]=digest(run/'audit-result.json')
for name in ('contract.json','audit-contract.json'):port['contracts'].append(str((run/name).relative_to(ROOT)).replace('\\','/'))
selected=[dict(target='player',name=c['id']) for c in audit['nativeOutcomes']]
assert all(c not in port['selectedOriginalIgnoredIdentities'] for c in selected)
port['selectedOriginalIgnoredIdentities'].extend(selected)
for key in ['selectedOriginalIgnoredIdentityCount','passedOriginalIgnoredIdentityCount','currentByteBoundOriginalIgnoredIdentityCount',
    'directOriginalHarnessCaseExecutions','directOriginalHarnessExecutionsEligibleForScopedOriginalOutcomes','scopedNativeTestProcesses']:port[key]+=6
port['remainingWithoutSelectedCurrentNamedExecution']-=6
port['scopedAuditCases']+=len(audit['cases']);port['detachedFalseExecutionRejections']+=len(audit['controls'])
port['sourceEpoch']='Current source retains two separately frozen error-context fixes (layer4MiB explanation and exact animated model hash-read explanation); no success, hash, path, budget or tolerance change. Copied debug test executable cb66b2a9c0fe88a4496188658ac8c92a84f4ae9e87cd21aa15cfa2098d53085e binds all1682 current inputs, actual package opt3/debug assertions/overflow checks. Seven selected original identities are current-source byte-bound: original full scene plus six new elbow/event/edited-layer/edited-machine/mapped-weight/GLB-mapping tests. Other75 retain complete explicit prior-source evidence, never automatic current qualification. Original selected82/79PASS/3FAIL,30 without selected execution;100 direct originals/4nested helpers/2additional existing default units=106 scoped native processes,98 eligible original executions/2diagnostic originals. Ordinary ReleasePlayer unchanged; global/default112/two-host/SDK/StudioGPU/RSS/formal qualification remains unaccepted.'
port['scope']+=' Six new current-source original mesh-binding identities executed without product rebuild:77 exact neutral copies, root/output projections only, current TS positions/events/9layer palettes/5advanced-machine checkpoints/weight-palette bytes/semantic mapping exact.45 unchanged historical test-body macros, two exported exact elbow reconstructionRGBA pairs, original→tick30 motion14006pixels/edited14111pixels and final weight-edit428pixels. Event immutable captures/disk hash/path/256KiB+1 rejection and damaged semantic mapping rejection reached. Eight actual NVIDIA/Vulkan renderer context logs; three direct GPU helpers retain original non-CPU assertions but do not export adapter identity/readback arrays. Five evidence checks/39 controls. No public SDK/project admission, hardware identity inference for unlogged helpers, whole default/Studio GPU/RSS/formal acceptance.'
port['meshBindingSupplement']=dict(identity='r16-current-original-mesh-event-layer-machine-binding-supplement/1',status=audit['status'],receipt=receipt,
    nativeReceipt=str((run/'result.json').relative_to(ROOT)).replace('\\','/'),contracts=[str((run/n).relative_to(ROOT)).replace('\\','/') for n in ['contract.json','audit-contract.json']],
    currentTsReference=str((run/'current-ts-reference.json').relative_to(ROOT)).replace('\\','/'),currentTestBuildBinding=contract['testBuildBinding'],
    currentExecutableSha256=binding['sha256'],currentSourceInputCount=1682,compilerProfile=binding['compilerProfile'],newCurrentByteBoundSelectedOriginalIdentities=6,
    nativeOutcomes=audit['nativeOutcomes'],originalHistoricalTestBodyMacroAssertions=45,sourceTestIdentitiesRetained=677,sourceMacroAssertionsRetained=4234,
    originalNeutralCopies=77,rootOutputRelocationsOnly=True,historicalProjectSdkAdmission=False,currentTsComparisonsExact=True,
    independentExactRgbaComparisons=audit['independentExactRgbaComparisons'],elbowVisibleRgbaPixels=audit['elbowVisibleRgbaPixels'],
    elbowMotionRgbaPixels=audit['elbowMotionRgbaPixels'],weightEditRgbaPixels=428,actualLoggedHardwareGpuContexts=8,
    directGpuHelpersWithoutExportedAdapterIdentity=3,hardwareProvenanceLimitation=audit['hardwareProvenanceLimitation'],
    actualAdapterRaw=audit['actualAdapterRaw'],editedLayerCases=9,advancedMachineCases=5,validMeshWeightCases=3,rejectedMeshWeightCases=3,
    originalResourceMutations=audit['originalResourceMutations'],scopedAuditCaseCount=5,detachedControlCount=39,
    productRebuilt=False,productReleaseRebuilt=False,originalCriteriaOracleAndBudgetsUnchanged=True,default112IgnoresUnchanged=True,
    currentByteBoundSelectedOriginalIdentities=7,priorSourceEpochOriginalIdentities=75,StudioMemoryLeakRootCause='UNRESOLVED',qualification='NOT_RUN',formalAdmission=False)
gap='2026-10-10: Six unchanged original ignored mesh/event/layer/machine/weight/semantic-mapping identities now executed against the current1682-input opt3 debug test binary, allPASS.77 exact neutral resource copies; only root/output relocations, no historical project or SDK admission. Current TS reference exact for elbow positions, three events, nine edited layer palettes, five actual advanced machine checkpoints/palettes, mapped weight/palette bytes and semantic mapping.45 original historical body macros preserved; two independently exact elbow reconstructionRGBA pairs; original/edited motion14006/14111pixels, final weight-edit428pixels. Event hash/path/immutable-capture/256KiB+1 rejection and malformed mapping-length rejection reached. Eight actual loggedNVIDIA/Vulkan renderer contexts; three direct GPU helpers execute original non-CPU assertions without exported adapter identity/readback arrays. Five scoped evidence checks/39 false-execution-device controls. Cumulative selected82/79PASS/3FAIL,30unexecuted; current-source7/explicit prior-source75;100direct/4helpers/2targeted units=106native processes,98eligible originals/2diagnostics. All three unresolved native failures, default112ignores, four formal closingFAIL, criteria/budgets/oracles, pending approvals/deferred audio/formal33of48 unchanged. No Studio memory root cause, whole-suite/GPU/RSS/publicSDK/two-host qualification.'
append=dict(gaps=[gap],evidencePointers=['/currentOriginalRustIgnoredExecutions/receipts/23'],diagnosticPointers=['/currentOriginalRustIgnoredExecutions/receipts/23'])
before={}
for name in documents:before[name]=digest(ROOT/name);shutil.copyfile(ROOT/name,out/Path(name).name)
shutil.copyfile(prior/'mirror-inputs.json',out/'mirror-inputs.json')
record=dict(identity='r16-original-mesh-binding-evidence-record/1',status='PREPARED_FOR_WRITE_AND_VERIFICATION',documents=documents,
    beforeDocumentHashes=before,protectedHashes=protected,port=port,acceptanceAppend=append,priorRecord=str(prior/'record.json'),
    qualification='NOT_RUN',formalAdmission=False,postWriteVerification=str(out/'post-write-verification.json'))
write(out/'record.json',record)
shutil.copyfile(ROOT/'scripts/engine/verify-r16-original-mesh-binding-record.py',out/'verify-record.py')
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
