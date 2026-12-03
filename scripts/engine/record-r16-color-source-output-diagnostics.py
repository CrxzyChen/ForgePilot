"""Record scoped MSAA and real-scene float diagnostics without acceptance promotion."""
import copy
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r16-morph-cpu-texture-decode'
SCENE = BASE / 'prepared-4dnjxuim'
INACTIVE = BASE / 'prepared-6j4ipiak'
OUTPUT = ROOT / 'artifacts/engine-functional/r16-gpu-output-transfer/capture-9rm2xoig'
PRIOR = ROOT / 'artifacts/engine-functional/r16-morph-fragment-isolation/record-95x8x2nj'
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))


def digest(p):
    with Path(p).open('rb') as stream: return hashlib.file_digest(stream, 'sha256').hexdigest()


def write(p, value):
    Path(p).write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf8')


def relative(p):
    return str(Path(p).relative_to(ROOT)).replace('\\', '/')


prior = read(PRIOR / 'record.json'); documents = prior['documents']
for p, h in prior['protectedHashes'].items(): assert digest(ROOT / p) == h, p
original = read(ROOT / documents[0])['currentOriginalRustIgnoredExecutions']; assert original == prior['unchangedOriginalLedgerPort']
inactive, active, output = [read(folder / 'audit-result.json') for folder in [INACTIVE, SCENE, OUTPUT]]
assert inactive['status'] == 'PASS_PRIVATE_INACTIVE_COLOR_DECODE_HOOK_CLASSIFICATION_ONLY'
assert active['status'] == 'PASS_PRIVATE_CPU_DECODE_ALTERNATIVE_MEASUREMENT_AUDIT_ONLY'
assert output['status'] == 'PASS_EXPLICIT_GPU_TRANSFER_MEASUREMENT_AUDIT_ONLY'
for a in [inactive, active, output]:
    assert not a['failures'] and not a['skips'] and not a['changedInputs']
    for p, h in a['hashes'].items(): assert digest(p) == h, p
analysis = read(SCENE / 'output-reference-analysis.json')
assert all(r['originalNumericPredicatePassed'] for r in analysis['originalNumericPredicateMeasurements'])


def reference(p):
    return dict(receipt=relative(p), receiptSha256=digest(p))


nv = next(r for r in active['imageNumericMeasurements'] if r['name'] == 'expression-smile' and r['gpu'] == 'nvidia' and r['decode'] == 'cpu-float32')
iris = next(r for r in active['imageNumericMeasurements'] if r['name'] == 'expression-smile' and r['gpu'] == 'iris' and r['decode'] == 'cpu-float32')
assert nv['originalImageNumericPredicatePassed'] and not iris['originalImageNumericPredicatePassed']
port = dict(identity='r16-color-source-output-diagnostic/1', status='MEASURED_COMBINED_COLOR_PRECISION_PROTOTYPE_NOT_INTEGRATED_OR_QUALIFIED',
    inactiveHookAudit=reference(INACTIVE / 'audit-result.json'), inactiveHookClassification=reference(INACTIVE / 'inactive-hook-classification.json'),
    activeSourceDecodeAudit=reference(SCENE / 'audit-result.json'), activeSourceDecodeNativeReceipt=reference(SCENE / 'result.json'),
    activeSourceDecodeCaptureContract=reference(SCENE / 'capture-contract.json'), activeAuditScopeCorrection=reference(SCENE / 'audit-scope-correction.json'),
    analyticalOutputReference=reference(SCENE / 'output-reference-analysis.json'),
    gpuOutputTransferAudit=reference(OUTPUT / 'audit-result.json'), gpuOutputTransferNativeReceipt=reference(OUTPUT / 'result.json'),
    gpuOutputTransferCaptureContract=reference(OUTPUT / 'capture-contract.json'),
    scopedAuditCaseCount=19, diagnosticActorCount=18, originalNativeTestExecutions=0, originalLedgerNativeProcessCountsChanged=False,
    activeModifiedGlbColorUploads=20, inactiveAlternativeWasAppliedToScene=False,
    unchangedHardwareControlPairs=40, activeSourceImageNumericMeasurements=active['imageNumericMeasurements'],
    activeSourceCrossAdapterMeasurements=active['crossAdapterMeasurements'],
    activeSourceOnlyAdoptionDecision='NOT_ADOPTED_IRIS_ORIGINAL_NUMERIC_LIMIT_FAILURE_AND_FOUR_TIMES_COLOR_SOURCE_BYTES',
    sourceOnlyNvidiaSmileMean=nv['meanAbsoluteChannelError'], sourceOnlyIrisSmileMean=iris['meanAbsoluteChannelError'],
    analyticalOutputReferenceMeasurements=analysis['originalNumericPredicateMeasurements'],
    gpuOutputTransferImageNumericMeasurements=output['imageNumericMeasurements'], gpuOutputTransferCrossAdapter=output['crossAdapter'],
    gpuOutputTransferOriginalNumericPredicatePassCount=output['originalNumericPredicatePassCount'],
    sourceColorAllocationMultiplier=4, privateActualSourceAdmissionAndResidencyChargeVerified=True,
    alternativeFloatAttachmentPerSampleStorageAndResolveChanged=True, integratedRendererOutput=False,
    sourceFormatCostQualified=False, outputTransferCostQualified=False, productSourceChanged=False, productCorrectionAdopted=False,
    sourceAdmissionChanged=False, originalOraclesTolerancesAndBudgetsChanged=False, defaultOriginalMorphOutcome='FAIL',
    originalNvidiaJawNativeAssertion='NOT_REACHED', historicalWebglAdapterProvenance='UNKNOWN',
    currentOriginalLedgerPortIdentity=original['identity'], actualPresentedFrames='NOT_RUN', StudioMemoryLeakRootCause='UNRESOLVED',
    qualification='NOT_RUN', formalAdmission=False,
    scope='Generic private CPUstandard color-source decode followed by measured standaloneGPU explicit output transfer. '
        'Inactive first hook classified and preserved;actual GLB path confirmed by20source/hash/upload/byte-charge traces. '
        'Source-only correction fails originalIris smile limit. Combined color stages measured on exact recorded current private floats;'
        'CPU-upload terminal replay is not an integrated renderer and source/target precision changes add allocation/cost. '
        'Original image predicates retained. No original Rustcase execution,promotion,product adoption,host/cost/presented-frame/StudioGPU/RSS qualification.')
ports = {'currentColorSourceOutputDiagnostic': port}
append = dict(gaps=['2026-10-10: Actual GLB color-source decode is now confirmed by20native upload/hash/stride traces and +48Bper4color texture owned-resource charge under unchanged limits. '
    'The inactive first texture-cache hook is preserved as an unapplied alternative,not correction evidence. '
    'Source-onlyFloat32 decode reduces smile mean crossGPU float difference from0.00007727111405112434 to0.0000000672900013872398, '
    'but shifts the original numeric-limit failure: NVIDIA mean0.09971923828125,Intel0.10060709635416666(limit0.1). Not adopted;4times color-source allocation remains unqualified. '
    'Analytical standard final transfer of the recorded floats and a real standaloneGPU Bgra8Unorm terminal transfer are separately measured. '
    'RecordedFloat32 input replay is not an integrated current renderer or presented-frame path. Original predicates/budgets/source/three selected failures/formal33of48 preserved; '
    '18private diagnostic actors excluded from original native ledger counts.'],
    evidencePointers=['/currentColorSourceOutputDiagnostic/activeSourceDecodeAudit/receipt', '/currentColorSourceOutputDiagnostic/gpuOutputTransferAudit/receipt'],
    diagnosticPointers=['/currentColorSourceOutputDiagnostic/inactiveHookClassification/receipt', '/currentColorSourceOutputDiagnostic/analyticalOutputReference/receipt'])
out = Path(tempfile.mkdtemp(prefix='record-', dir=BASE)); before = {}
for name in documents:
    before[name] = digest(ROOT / name); shutil.copyfile(ROOT / name, out / Path(name).name)
shutil.copyfile(PRIOR / 'mirror-inputs.json', out / 'mirror-inputs.json')
record = dict(identity='r16-color-source-output-diagnostic-record/1', status='PREPARED_FOR_WRITE_AND_VERIFICATION',
    documents=documents, beforeDocumentHashes=before, protectedHashes=copy.deepcopy(prior['protectedHashes']),
    ports=ports, acceptanceAppend=append, unchangedOriginalLedgerPort=original, priorRecord=str(PRIOR / 'record.json'),
    qualification='NOT_RUN', formalAdmission=False, postWriteVerification=str(out / 'post-write-verification.json'))
write(out / 'record.json', record); shutil.copyfile(ROOT / 'scripts/engine/verify-r16-color-source-output-record.py', out / 'verify-record.py')
for name in documents[:2]:
    data = read(ROOT / name); assert 'currentColorSourceOutputDiagnostic' not in data
    data['currentColorSourceOutputDiagnostic'] = port; data['currentR16ClosingAssembly']['colorSourceOutputDiagnostic'] = port; write(ROOT / name, data)
data = read(ROOT / documents[2]); case = next(c for c in data['cases'] if c['id'] == 'P86-02-C3')
for key, values in append.items(): case.setdefault(key, []).extend(values)
write(ROOT / documents[2], data)
subprocess.run(['node', 'scripts/sync-engine-board-docs.ts'], cwd=ROOT, check=True, timeout=30)
completed = subprocess.run(['python', str(out / 'verify-record.py')], cwd=ROOT, capture_output=True, text=True, encoding='utf8', timeout=120)
(out / 'verification-stdout.txt').write_text(completed.stdout, encoding='utf8'); (out / 'verification-stderr.txt').write_text(completed.stderr, encoding='utf8')
assert completed.returncode == 0, str(out / 'verification-stderr.txt')
record['status'] = 'RECORDED_AND_POST_WRITE_VERIFIED'; write(out / 'record.json', record)
print(json.dumps(dict(root=str(out), status=record['status'], verification=read(out / 'post-write-verification.json'))))


