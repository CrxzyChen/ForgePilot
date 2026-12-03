"""Record four scoped resource/scene processes for two original ledger identities."""
import copy
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r16-original-resource-scenes'
run = BASE / 'prepared-jwesqf00'
prior = ROOT / 'artifacts/engine-functional/r16-original-audio-images/record-h_v0oh2r'
out = Path(tempfile.mkdtemp(prefix='record-', dir=BASE))
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))


def digest(path):
    with Path(path).open('rb') as stream: return hashlib.file_digest(stream, 'sha256').hexdigest()


def write(path, value):
    Path(path).write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf8')


old = read(prior / 'record.json'); documents = old['documents']
previous = read(ROOT / documents[0])['currentOriginalRustIgnoredExecutions']
assert previous == old['port'] and previous['identity'] == 'r16-current-original-rust-ignored-executions/24'
raw = read(run / 'audit-result.json'); contract = read(run / 'contract.json'); binding = read(contract['testBuildBinding'])
assert raw['status'] == 'PASS_ORIGINAL_RESOURCE_GPU_AND_SCENE_PERSISTENCE_EVIDENCE_ONLY'
assert len(raw['nativeOutcomes']) == 4 and all(c['status'] == 'PASS' and c['exitCode'] == 0 for c in raw['nativeOutcomes'])
for p, h in raw['hashes'].items(): assert digest(p) == h, p
protected = copy.deepcopy(old['protectedHashes'])
for p, h in protected.items(): assert digest(ROOT / p) == h, p
audit_path = run / 'audit-result-port.json'; assert not audit_path.exists()
audit = copy.deepcopy(raw); audit['projectionOfImmutableAudit'] = str(run / 'audit-result.json'); audit['projectionNativeReruns'] = 0
audit['preservedAuditPreflightCorrection'] = str(run / 'audit-preflight-correction.json')
for p in [run / 'audit-result.json', run / 'audit-preflight-correction.json']: audit['hashes'][str(p)] = digest(p)
write(audit_path, audit)
port = copy.deepcopy(previous)
port['priorIdentity'], port['priorStatus'] = port['identity'], port['status']
port['identity'] = 'r16-current-original-rust-ignored-executions/25'
port['status'] = 'ONE_HUNDRED_SEVEN_ORIGINAL_LEDGER_IDENTITIES_ONE_HUNDRED_FOUR_SELECTED_PASS_THREE_FAIL_THIRTY_TWO_CURRENT_SOURCE_IDENTITIES'
relative = lambda p: str(p.relative_to(ROOT)).replace('\\', '/')
receipt = relative(audit_path)
port['receipts'].append(receipt); port['receiptSha256'][receipt] = digest(audit_path)
for name in ['contract.json', 'audit-contract.json', 'audit-contract-v2.json', 'producer-contract.json']: port['contracts'].append(relative(run / name))
selected = [dict(target='player', name=name) for name in dict.fromkeys(c['id'] for c in audit['nativeOutcomes'])]
assert len(selected) == 2 and all(c not in port['selectedOriginalIgnoredIdentities'] for c in selected)
port['selectedOriginalIgnoredIdentities'].extend(selected)
for key in ['selectedOriginalIgnoredIdentityCount', 'passedOriginalIgnoredIdentityCount', 'currentByteBoundOriginalIgnoredIdentityCount']: port[key] += 2
for key in ['directOriginalHarnessCaseExecutions', 'directOriginalHarnessExecutionsEligibleForScopedOriginalOutcomes', 'scopedNativeTestProcesses']: port[key] += 4
port['remainingWithoutSelectedCurrentNamedExecution'] -= 2
port['scopedAuditCases'] += 5; port['detachedFalseExecutionRejections'] += 35
port['sourceEpoch'] += (' Two further original R16-ledger identities fully current1682-byte-bound (postR10 cases, outside historical677proof), '
                        'resource1process/scene3processes pass:current32/prior75,selected107/104PASS/3FAIL,5without execution; '
                        '127direct/4nested/2default=133scopednative,125eligible/2diagnostic. Debugopt3 scope explicit; no whole-source/Studio/Release qualification.')
scope = ('Fresh sole Game SDK2.0.0-preview.10/current compiler resource1024-object4mesh8image and scene3×256-object packages. '
         'Unchanged original R12 GPU case:120warm/600hot ticks,zero additional resource work asserted each hot tick,30release/reload cycles, '
         'three actual device.destroy/recover transitions/four real defaultNVIDIA/Vulkan contexts,explicit402653184byte budget, '
         'cold355.3718ms,actual logical resident532992bytes,original RSS endpoint budgets16MiBhot/32MiBcycle/1GiBhot cap retained. '
         'Three WS endpoints340131840/339574784/339738624bytes (-0.53125MiBhot,+0.15625MiBcycle),not peak series or Studio RSS proof. '
         'Unchanged R13 three original switch/writer/reader processes:30switch/save/load/stale-session reject trips, '
         'three scenes saved at61ticks and complete state restored exactly in a new process,32continuation ticks to93 exact for each scene, '
         'six independently re-read full slot payload equalities;600input fixture length does not imply600R13executed ticks. '
         'R13 external memory handshake branch disabled/NOT_RUN; no rendered scene frames or external I/O/solver rollback claim. '
         'Two original named identities, four terminal native processes; both postR10 source files fully current compiled bound,not historical body proof. '
         'Five audits/35controls. Auditor generation1 cumulative counters corrected from original source before audit, immutable original retained, '
         'no native reruns/product/fixture/oracle/budget/tolerance change. Original three failures/default112/four formal closingFAIL/StudioGPU/RSS/Release/two-host/formal remain unaccepted.')
port['scope'] += ' ' + scope
port['resourceSceneSupplement'] = dict(
    identity='r16-current-original-resource-scene-supplement/1', status=audit['status'], receipt=receipt, nativeReceipt=relative(run / 'result.json'),
    immutableRawAudit=relative(run / 'audit-result.json'), currentTestBuildBinding=contract['testBuildBinding'], currentExecutableSha256=binding['sha256'],
    currentSourceInputCount=1682, compilerProfile=binding['compilerProfile'], buildProfile='debug', newCurrentByteBoundSelectedOriginalIdentities=2,
    currentByteBoundSelectedOriginalIdentities=32, priorSourceEpochOriginalIdentities=75, nativeOutcomes=audit['nativeOutcomes'], nativeProcessCount=4,
    postR10CurrentSourceCases=audit['postR10CurrentSourceCases'], historicalProofBodyCount=0, sourceTestIdentitiesRetained=677, sourceMacroAssertionsRetained=4234,
    producer=relative(Path(contract['producer'])), freshProjects=audit['freshProjects'], freshProjectCount=2, installedSdkTemplateVersion='2.0.0-preview.10',
    historicalProjectCopied=False, currentCompilerAdmissionObserved=True, resourceReport=audit['resourceReport'], sceneReports=audit['sceneReports'],
    completeStoredStateComparisons=audit['completeStoredStateComparisons'], actualLoggedHardwareGpuContexts=4, actualAdapterRaw=audit['actualAdapterRaw'],
    originalResourceBudgetBytes=audit['originalResourceBudgetBytes'], originalEndpointRssLimits=audit['originalEndpointRssLimits'],
    originalRssSemantics=audit['originalRssSemantics'], hotWorkAssertions=audit['hotWorkAssertions'], explicitDeviceLoss=audit['explicitDeviceLoss'],
    r13ExternalMemoryHandshake=audit['r13ExternalMemoryHandshake'], renderedSceneFrames='NOT_RUN', completeReleasePerformanceQualification='NOT_RUN',
    preservedAuditPreflightCorrection=audit['preservedAuditPreflightCorrection'], scopedAuditCaseCount=5, detachedControlCount=35,
    additionalNativeExecutions=0, productRebuilt=False, productReleaseRebuilt=False, originalCriteriaOracleAndBudgetsUnchanged=True,
    default112IgnoresUnchanged=True, StudioMemoryLeakRootCause='UNRESOLVED', qualification='NOT_RUN', formalAdmission=False)
append = dict(gaps=['2026-10-10: ' + scope + ' Selected107/104PASS/3FAIL,5unexecuted,current32/prior75;127direct/4helpers/2units=133scopednative,125eligible/2diagnostic;formal33of48 unchanged.'],
              evidencePointers=['/currentOriginalRustIgnoredExecutions/receipts/29'], diagnosticPointers=['/currentOriginalRustIgnoredExecutions/receipts/29'])
before = {}
for name in documents: before[name] = digest(ROOT / name); shutil.copyfile(ROOT / name, out / Path(name).name)
shutil.copyfile(prior / 'mirror-inputs.json', out / 'mirror-inputs.json')
record = dict(identity='r16-original-resource-scenes-evidence-record/1', status='PREPARED_FOR_WRITE_AND_VERIFICATION', documents=documents,
              beforeDocumentHashes=before, protectedHashes=protected, port=port, acceptanceAppend=append, priorRecord=str(prior / 'record.json'),
              qualification='NOT_RUN', formalAdmission=False, postWriteVerification=str(out / 'post-write-verification.json'))
write(out / 'record.json', record); shutil.copyfile(ROOT / 'scripts/engine/verify-r16-original-resource-scenes-record.py', out / 'verify-record.py')
for name in documents[:2]:
    data = read(ROOT / name); assert data['currentOriginalRustIgnoredExecutions'] == previous
    data['currentOriginalRustIgnoredExecutions'] = port; data['currentR16ClosingAssembly']['originalRustIgnoredExecutionSupplement'] = port; write(ROOT / name, data)
data = read(ROOT / documents[2]); case = next(c for c in data['cases'] if c['id'] == 'P86-02-C3')
for key, rows in append.items(): case.setdefault(key, []).extend(rows)
write(ROOT / documents[2], data)
subprocess.run(['node', 'scripts/sync-engine-board-docs.ts'], cwd=ROOT, check=True, timeout=30)
completed = subprocess.run(['python', str(out / 'verify-record.py')], cwd=ROOT, capture_output=True, text=True, encoding='utf8', timeout=60)
(out / 'verification-stdout.txt').write_text(completed.stdout, encoding='utf8'); (out / 'verification-stderr.txt').write_text(completed.stderr, encoding='utf8')
assert completed.returncode == 0, str(out / 'verification-stderr.txt')
record['status'] = 'RECORDED_AND_POST_WRITE_VERIFIED'; write(out / 'record.json', record)
print(json.dumps(dict(root=str(out), status=record['status'], verification=read(out / 'post-write-verification.json'))))
