"""Record seven original catalog executions without promoting source/whole-round qualification."""
import copy
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import tempfile

ROOT=Path(__file__).resolve().parents[2]
BASE=ROOT/'artifacts/engine-functional/r16-original-player-animation-catalog-tests'
run=BASE/'prepared-hfrt4_vn'
prior=ROOT/'artifacts/engine-functional/r16-original-player-morph-math-tests/record-7yikr4nv'
out=Path(tempfile.mkdtemp(prefix='record-',dir=BASE))
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))


def digest(path):
    with Path(path).open('rb') as stream:return hashlib.file_digest(stream,'sha256').hexdigest()


def write(path,value):
    Path(path).write_text(json.dumps(value,ensure_ascii=False,indent=2)+'\n',encoding='utf8')


old=read(prior/'record.json');documents=old['documents'];previous=read(ROOT/documents[0])['currentOriginalRustIgnoredExecutions']
assert previous==old['port'] and previous['identity']=='r16-current-original-rust-ignored-executions/20'
audit=read(run/'audit-result.json');contract=read(run/'contract.json');binding=read(contract['testBuildBinding'])
assert audit['status']=='PASS_ORIGINAL_ANIMATION_CATALOG_NODE_BATCH_PACKET_SNAPSHOT_EVIDENCE_ONLY'
assert len(audit['nativeOutcomes'])==7 and all(c['status']=='PASS' and c['exitCode']==0 for c in audit['nativeOutcomes'])
for p,h in audit['hashes'].items():assert digest(p)==h,p
protected=copy.deepcopy(old['protectedHashes'])
for p,h in protected.items():assert digest(ROOT/p)==h,p
port=copy.deepcopy(previous)
port['priorIdentity'],port['priorStatus']=port['identity'],port['status'];port['identity']='r16-current-original-rust-ignored-executions/21'
port['status']='NINETY_SIX_ORIGINAL_IDENTITIES_NINETY_THREE_SELECTED_PASS_THREE_FAIL_TWENTY_ONE_CURRENT_SOURCE_IDENTITIES'
receipt=str((run/'audit-result.json').relative_to(ROOT)).replace('\\','/')
port['receipts'].append(receipt);port['receiptSha256'][receipt]=digest(run/'audit-result.json')
for name in ('contract.json','audit-contract.json'):port['contracts'].append(str((run/name).relative_to(ROOT)).replace('\\','/'))
selected=[dict(target='player',name=c['id']) for c in audit['nativeOutcomes']];assert all(c not in port['selectedOriginalIgnoredIdentities'] for c in selected)
port['selectedOriginalIgnoredIdentities'].extend(selected)
for key in ['selectedOriginalIgnoredIdentityCount','passedOriginalIgnoredIdentityCount','currentByteBoundOriginalIgnoredIdentityCount',
    'directOriginalHarnessCaseExecutions','directOriginalHarnessExecutionsEligibleForScopedOriginalOutcomes','scopedNativeTestProcesses']:port[key]+=7
port['remainingWithoutSelectedCurrentNamedExecution']-=7;port['scopedAuditCases']+=len(audit['cases']);port['detachedFalseExecutionRejections']+=len(audit['controls'])
port['sourceEpoch']='Current source retains two separately frozen error-context fixes (layer4MiB explanation and exact animated model hash-read explanation); no success, hash, path, budget or tolerance change. Copied debug test executable cb66b2a9c0fe88a4496188658ac8c92a84f4ae9e87cd21aa15cfa2098d53085e binds all1682 current inputs, actual package opt3/debug assertions/overflow checks. Twenty-one selected original identities are current-source byte-bound: full original scene, six mesh/event/layer/machine/weight/mapping, seven morph math/capture, and seven retarget/node/catalog/batch/packet/snapshot tests. Other75 retain complete explicit prior-source evidence, never automatic current qualification. Original selected96/93PASS/3FAIL,16 without selected execution;114 direct originals/4nested helpers/2additional existing default units=120 scoped native processes,112 eligible original executions/2diagnostic originals. Ordinary ReleasePlayer unchanged; global/default112/two-host/SDK/StudioGPU/RSS/formal qualification remains unaccepted.'
port['scope']+=' Seven more current-source original catalog identities executed without product rebuild:48 exact complete neutral input copies, root-only relocations, matching retarget base asset/hash. Current TS5retarget samples/node catalog/14unskinned node cases/layer catalogs/256-instance768-pose batch/3source packets exact; persisted snapshot input lengths/hashes checked, current TS import rebuildNOT_RUN.46 unchanged historical test-body macros, original1e-10pose-weight/1e-6nodeposition/1e-5GPUposition thresholds and hash/override/model/mapping/alias/control/budget/identity/tamper guards passed. Retarget motion14904RGBAchannels, one independently exact640x480 mapped/explicitRGBA pair,3 actualNVIDIA/Vulkan renderer contexts. Source packet direct helper non-CPU assertion reached without exported adapter/readback stream; no timestamp/mainpass/WebGL claim. Five evidence checks/45 controls. Original three failures and all formal/nonexecuted qualifications remain.'
port['animationCatalogSupplement']=dict(identity='r16-current-original-animation-catalog-supplement/1',status=audit['status'],receipt=receipt,
    nativeReceipt=str((run/'result.json').relative_to(ROOT)).replace('\\','/'),contracts=[str((run/n).relative_to(ROOT)).replace('\\','/') for n in ['contract.json','audit-contract.json']],
    currentTsReference=str((run/'current-ts-reference.json').relative_to(ROOT)).replace('\\','/'),currentTestBuildBinding=contract['testBuildBinding'],
    currentExecutableSha256=binding['sha256'],currentSourceInputCount=1682,compilerProfile=binding['compilerProfile'],newCurrentByteBoundSelectedOriginalIdentities=7,
    nativeOutcomes=audit['nativeOutcomes'],originalHistoricalTestBodyMacroAssertions=46,sourceTestIdentitiesRetained=677,sourceMacroAssertionsRetained=4234,
    originalNeutralCopies=48,rootOnlyRelocations=3,historicalProjectSdkAdmission=False,currentTsComparisonsExact=True,snapshotCurrentTsImportRebuild='NOT_RUN',
    retargetSamples=5,retargetMotionRgbaChannels=14904,independentExactRgbaComparisons=audit['independentExactRgbaComparisons'],actualLoggedHardwareGpuContexts=3,
    directGpuHelpersWithoutExportedAdapterIdentity=1,hardwareProvenanceLimitation=audit['hardwareProvenanceLimitation'],actualAdapterRaw=audit['actualAdapterRaw'],
    nodeCases=14,invalidNodeSources=11,batchInstances=256,batchUniqueSamples=2,batchReusedSamples=254,batchPoseEntries=768,sourcePacketSamples=3,
    originalGpuPacketPositionThreshold=1e-5,originalNodePositionThreshold=1e-6,originalPoseWeightThreshold=1e-10,
    originalResourceMutations=audit['originalResourceMutations'],scopedAuditCaseCount=5,detachedControlCount=45,productRebuilt=False,productReleaseRebuilt=False,
    originalCriteriaOracleAndBudgetsUnchanged=True,default112IgnoresUnchanged=True,currentByteBoundSelectedOriginalIdentities=21,priorSourceEpochOriginalIdentities=75,
    StudioMemoryLeakRootCause='UNRESOLVED',qualification='NOT_RUN',formalAdmission=False)
gap='2026-10-10: Seven unchanged original expression-retarget/node-catalog/unskinned-node/layer-catalog/batch/source-packet/imported-snapshot identities now execute against current1682-input opt3 debug binary, allPASS.48 exact complete neutral copies; only three root relocations, matching retarget-base asset/hash, no historical project/public SDK admission. Current TS5retarget samples/catalogs/14node cases/256-instance768-pose batch/3source packets exact; snapshot neutral lengths/hashes checked, current TS import rebuildNOT_RUN.46 original body macros retained; original1e-10pose-weight/1e-6nodeposition/1e-5GPUposition thresholds and all original resource/model/identity/alias/control/budget/override/tamper rejections passed. Retarget14904differentRGBAchannels and one independently exact640x480 mapped/explicitRGBA pair,3 actualNVIDIA/Vulkan renderer contexts; source-packet helper original non-CPU assertion reached, adapter/readback arrays unexported. Five scoped evidence checks/45 controls. Selected96/93PASS/3FAIL,16unexecuted; current-source21/prior-source75;114direct/4helpers/2targeted units=120native processes,112eligible originals/2diagnostics. Original three failures/default112ignores/four formal closingFAIL/criteria/budgets/oracles/pending approvals/deferred audio/formal33of48 unchanged. Studio memory root cause and whole-suite/GPU/RSS/SDK/two-host qualification unresolved/unaccepted.'
append=dict(gaps=[gap],evidencePointers=['/currentOriginalRustIgnoredExecutions/receipts/25'],diagnosticPointers=['/currentOriginalRustIgnoredExecutions/receipts/25'])
before={}
for name in documents:before[name]=digest(ROOT/name);shutil.copyfile(ROOT/name,out/Path(name).name)
shutil.copyfile(prior/'mirror-inputs.json',out/'mirror-inputs.json')
record=dict(identity='r16-original-animation-catalog-evidence-record/1',status='PREPARED_FOR_WRITE_AND_VERIFICATION',documents=documents,
    beforeDocumentHashes=before,protectedHashes=protected,port=port,acceptanceAppend=append,priorRecord=str(prior/'record.json'),
    qualification='NOT_RUN',formalAdmission=False,postWriteVerification=str(out/'post-write-verification.json'))
write(out/'record.json',record);shutil.copyfile(ROOT/'scripts/engine/verify-r16-original-animation-catalog-record.py',out/'verify-record.py')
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
