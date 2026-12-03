"""Record fresh current-SDK audio tests and private material observations with original limits."""
import copy
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r16-original-audio-images'
run = BASE / 'prepared-hljn3rd1'
prior = ROOT / 'artifacts/engine-functional/r16-original-skin-timestamps/record-9ga65wcv'
out = Path(tempfile.mkdtemp(prefix='record-', dir=BASE))
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))


def digest(path):
    with Path(path).open('rb') as stream: return hashlib.file_digest(stream, 'sha256').hexdigest()


def write(path, value):
    Path(path).write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf8')


old = read(prior / 'record.json'); documents = old['documents']
previous = read(ROOT / documents[0])['currentOriginalRustIgnoredExecutions']
assert previous == old['port'] and previous['identity'] == 'r16-current-original-rust-ignored-executions/23'
audit = read(run / 'audit-result.json'); contract = read(run / 'contract.json'); binding = read(contract['testBuildBinding'])
assert audit['status'] == 'PASS_ORIGINAL_AUDIO_PACKAGES_AND_PRIVATE_MATERIAL_DATA_EVIDENCE_ONLY'
assert len(audit['nativeOutcomes']) == 3 and all(c['status'] == 'PASS' and c['exitCode'] == 0 for c in audit['nativeOutcomes'])
for p, h in audit['hashes'].items(): assert digest(p) == h, p
protected = copy.deepcopy(old['protectedHashes'])
for p, h in protected.items(): assert digest(ROOT / p) == h, p
failure_path = BASE / 'prepared-23epo0iz/preparation-failure.json'
failure = read(failure_path)
assert failure['nativeProcesses'] == 0 and failure['productChange'] is False and failure['fixtureOracleBudgetThresholdsChanged'] is False
for key in ['originalProducer', 'correctedProducer', 'originalPreparationScript', 'correctedPreparationScript', 'originalContract', 'stderr']:
    assert digest(failure[key]) == failure[key + 'Sha256']
port = copy.deepcopy(previous)
port['priorIdentity'], port['priorStatus'] = port['identity'], port['status']
port['identity'] = 'r16-current-original-rust-ignored-executions/24'
port['status'] = 'ONE_HUNDRED_FIVE_ORIGINAL_LEDGER_IDENTITIES_ONE_HUNDRED_TWO_SELECTED_PASS_THREE_FAIL_THIRTY_CURRENT_SOURCE_IDENTITIES'
relative = lambda p: str(p.relative_to(ROOT)).replace('\\', '/')
receipt = relative(run / 'audit-result.json')
port['receipts'].append(receipt); port['receiptSha256'][receipt] = digest(run / 'audit-result.json')
for name in ['contract.json', 'audit-contract.json', 'producer-contract.json']: port['contracts'].append(relative(run / name))
selected = [dict(target='player', name=c['id']) for c in audit['nativeOutcomes']]
assert all(c not in port['selectedOriginalIgnoredIdentities'] for c in selected)
port['selectedOriginalIgnoredIdentities'].extend(selected)
for key in ['selectedOriginalIgnoredIdentityCount', 'passedOriginalIgnoredIdentityCount', 'currentByteBoundOriginalIgnoredIdentityCount',
            'directOriginalHarnessCaseExecutions', 'directOriginalHarnessExecutionsEligibleForScopedOriginalOutcomes', 'scopedNativeTestProcesses']: port[key] += 3
port['remainingWithoutSelectedCurrentNamedExecution'] -= 3
port['scopedAuditCases'] += 5; port['detachedFalseExecutionRejections'] += 21
port['sourceEpoch'] += (' Three further current-byte-bound original identities pass on the same opt3 debug binary: fresh current SDK compiler audio exports '
                        'and private material sample/cache/release. Current30/prior75,selected105/102PASS/3FAIL,7without execution; '
                        '123direct/4nested/2default=129scopednative,121eligible/2diagnostic. No whole-source or Studio qualification transfer.')
port['scope'] += (' Three more unchanged original R16-ledger identities passed:2D/3D/mixed projects freshly created with sole Game SDK2.0.0-preview.10 '
                  'and byte-identical installed SDK declaration, current compiler admission/native5 exports; original package verifier validates one8sample '
                  'mono8kHz tone each and detects hash mutation, audio catalog rejects old envelope/validates scene envelope. Two historical bodies/7macros retained. '
                  'Additional R15 material test full current1682-source build bound (outside historical677proof), five exact independent neutral snapshot/model/image '
                  'copies, seven source frames with four unchanged repeats each, actual linear normal/MR versus sRGB sample stream, original1e-5linear/0.001sRGB, '
                  'scalar update148bytes/zero group allocations, release/rebuild original assertions passed. One actualNVIDIA/Vulkan context; no complete raw '
                  'residency stream or image frame captures exported. Five scoped evidence checks/21detached controls. A zero-original-native preparation failure '
                  'from guessed SDK declaration path is preserved with original scripts/contract; correct actual composer source path used by a separate v2producer. '
                  'No product/fixture/oracle/budget/tolerance change, no historical project admission or physical audio/secondoutput/StudioGPU/RSS/full600/two-host/formal transfer.')
port['audioImageSupplement'] = dict(
    identity='r16-current-original-audio-image-supplement/1', status=audit['status'], receipt=receipt, nativeReceipt=relative(run / 'result.json'),
    currentTestBuildBinding=contract['testBuildBinding'], currentExecutableSha256=binding['sha256'], currentSourceInputCount=1682, compilerProfile=binding['compilerProfile'],
    newCurrentByteBoundSelectedOriginalIdentities=3, currentByteBoundSelectedOriginalIdentities=30, priorSourceEpochOriginalIdentities=75,
    nativeOutcomes=audit['nativeOutcomes'], originalHistoricalTestBodyCount=2, originalHistoricalTestBodyMacroAssertions=7,
    additionalCurrentSourceBoundMaterialTest=audit['additionalCurrentSourceBoundMaterialTest'], sourceTestIdentitiesRetained=677, sourceMacroAssertionsRetained=4234,
    producer=relative(Path(contract['producer'])), freshAudioProjects=audit['freshAudioProjects'], freshProjectCount=3, installedSdkTemplateVersion='2.0.0-preview.10',
    historicalProjectCopied=False, currentCompilerAdmissionObserved=True, actualNativePackageVerifierPassed=True, actualAudioCatalogNativePassed=True,
    originalNeutralMaterialCopies=5, materialSourceFrames=7, unchangedRepeatsPerFrame=4, materialReport=audit['materialReport'],
    originalSamplingTolerances=audit['originalSamplingTolerances'], originalScalarBytes=148, scalarGroupAllocations=0,
    actualLoggedHardwareGpuContexts=1, actualAdapterRaw=audit['actualAdapterRaw'], originalReleaseAndRebuildAssertions=audit['originalReleaseAndRebuildAssertions'],
    rawResidencyCounterStream='NOT_EXPORTED', nativePlayback='NOT_RUN', physicalSecondOutput='DEFERRED_NOT_RUN', complete600FrameQualification='NOT_RUN',
    preservedPreparationFailure=str(failure_path), preservedPreparationFailureSha256=digest(failure_path), preparationFailureOriginalNativeProcesses=0,
    scopedAuditCaseCount=5, detachedControlCount=21, productRebuilt=False, productReleaseRebuilt=False, originalCriteriaOracleAndBudgetsUnchanged=True,
    default112IgnoresUnchanged=True, StudioMemoryLeakRootCause='UNRESOLVED', qualification='NOT_RUN', formalAdmission=False)
gap = ('2026-10-10: Three unchanged original audio-package/material-data tests pass on current1682-input opt3 debug binary. '
       'Three ordinary2D/3D/mixed projects freshly created using sole Game SDK2.0.0-preview.10,installed declaration exact/current compiler/native5 exports; '
       'original native verifier/audio catalog process all three packages, one8sample8kHz monoWAV/hash-tamper rejection. Two historical bodies/7macros retained; '
       'R15 material test full current source/build binding outside historical677proof. Five exact neutral private snapshot/model/image copies, '
       'seven source frames×four unchanged repeats, actual linear/sRGB GPU sampled fields at original1e-5/0.001,scalar148bytes/zero new groups,originalrelease/rebuild assertions pass; '
       'one actualNVIDIA/Vulkan context. No exported whole residency stream/full600frames/physical audio or secondoutput/StudioGPU/RSS/two-host/global/formal qualification. '
       'Zero-native producer path failure preserved; separate v2corrects actual SDK declaration source reference only. Five audits/21controls. '
       'Selected105/102PASS/3FAIL,7unexecuted,current30/prior75;123direct/4helpers/2units=129scopednative,121eligible/2diagnostic. '
       'Three original failures/default112ignores/four formal closingFAIL/criteria/budgets/oracles/pending approvals/deferred audio/formal33of48 unchanged;Studio memory root causeUNRESOLVED.')
append = dict(gaps=[gap], evidencePointers=['/currentOriginalRustIgnoredExecutions/receipts/28'], diagnosticPointers=['/currentOriginalRustIgnoredExecutions/receipts/28'])
before = {}
for name in documents: before[name] = digest(ROOT / name); shutil.copyfile(ROOT / name, out / Path(name).name)
shutil.copyfile(prior / 'mirror-inputs.json', out / 'mirror-inputs.json')
record = dict(identity='r16-original-audio-images-evidence-record/1', status='PREPARED_FOR_WRITE_AND_VERIFICATION', documents=documents,
              beforeDocumentHashes=before, protectedHashes=protected, port=port, acceptanceAppend=append, priorRecord=str(prior / 'record.json'),
              qualification='NOT_RUN', formalAdmission=False, postWriteVerification=str(out / 'post-write-verification.json'))
write(out / 'record.json', record); shutil.copyfile(ROOT / 'scripts/engine/verify-r16-original-audio-images-record.py', out / 'verify-record.py')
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
