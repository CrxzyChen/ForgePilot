"""Record lower-memory color candidates with exact scope and unchanged formal facts."""
import copy
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r16-color-compact'
CAPTURE = BASE / 'prepared-mu5tu7cp'; COST = CAPTURE / 'cost-j1djpbec'
PRIOR = ROOT / 'artifacts/engine-functional/r16-color-integrated-renderer/record-545ww451'
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))

def digest(p):
    with Path(p).open('rb') as stream: return hashlib.file_digest(stream, 'sha256').hexdigest()

def write(p, value):
    Path(p).write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf8')

def ref(p):
    return dict(receipt=str(p.relative_to(ROOT)).replace('\\', '/'), receiptSha256=digest(p))

prior = read(PRIOR / 'record.json'); assert prior['status'] == 'RECORDED_AND_POST_WRITE_VERIFIED'
for p, h in prior['protectedHashes'].items(): assert digest(ROOT / p) == h, p
documents = prior['documents']; original = read(ROOT / documents[0])['currentOriginalRustIgnoredExecutions']; assert original == prior['unchangedOriginalLedgerPort']
image, cost = [read(p / 'audit-result.json') for p in [CAPTURE, COST]]
assert image['status'] == 'PASS_PRIVATE_COMPACT_FORMAT_MEASUREMENT_AUDIT_ONLY' and cost['status'] == 'PASS_PRIVATE_COMPACT_FORMAT_SCOPED_COST_AUDIT_ONLY'
for audit in [image, cost]:
    assert not audit['failures'] and not audit['skips'] and not audit['changedInputs'] and all(c['status'] == 'PASS' for c in audit['cases'])
    for p, h in audit['hashes'].items(): assert digest(p) == h, p
comparison = read(CAPTURE / 'comparison-analysis.json')
for p, h in comparison['hashes'].items(): assert digest(p) == h, p
port = dict(identity='r16-private-color-compact-diagnostic/1', status='MEASURED_LOWER_MEMORY_INTEGRATED_COLOR_CANDIDATE_NOT_PRODUCT_QUALIFICATION',
    captureAudit=ref(CAPTURE / 'audit-result.json'), captureNativeReceipt=ref(CAPTURE / 'result.json'), captureContract=ref(CAPTURE / 'capture-contract.json'),
    costAudit=ref(COST / 'audit-result.json'), costNativeReceipt=ref(COST / 'result.json'), costContract=ref(COST / 'cost-contract.json'), comparisonAnalysis=ref(CAPTURE / 'comparison-analysis.json'),
    scopedAuditCaseCount=11, diagnosticActorCount=16, diagnosticGpuContexts=68, capturedFrames=40, exactPreviousFloat32Controls=10,
    actualGlbColorUploads=68, neutralDecodedScalarFields=8192, imageNumericMeasurements=image['measurements'], variantSummaries=image['variantSummaries'],
    preferredLowerMemoryVariant=image['preferredLowerMemoryVariant'], selectedVariantOriginalNumericPredicatePassCount=10,
    sourceColorAllocationMultiplier=2, colorTargetPayloadMultiplier=2.2, previousSourceColorAllocationMultiplier=4, previousColorTargetPayloadMultiplier=4.2,
    colorTargetPayloadIncreaseBytesAt640x480=7372800, colorTargetPayloadIncreaseBytesAt1280x720=22118400,
    colorTargetPayloadReductionFromFloat32At640x480=12288000, colorTargetPayloadReductionFromFloat32At1280x720=36864000,
    measuredCostCells=cost['costs'], measuredCostComparisons=cost['comparisons'], resizeLifecycle=cost['resize'], crossAdapterMeasurements=comparison['crossAdapter'],
    costCells=24, measuredRenderFrames=14400, completeWarmAndMeasuredFrames=15840, sourceToOutputCpuReadbacks=0, sourceToOutputCpuUploads=0,
    integratedRendererOutput=True, preparedSceneReuseAfterFirstFrame=True, fullRenderCallCost='NOT_MEASURED_INITIAL_COLLECTOR_TIMED_OUT',
    nextRequiredValidation='Complete original native case and common presented delivery path before any product adoption;remaining R16 Studio GPU/RSS/device qualification unchanged.',
    originalNativeTestExecutions=0, originalLedgerNativeProcessCountsChanged=False, productSourceChanged=False, productCorrectionAdopted=False,
    originalOraclesTolerancesAndBudgetsChanged=False, currentOriginalLedgerPortIdentity=original['identity'], defaultOriginalMorphOutcome='FAIL',
    actualPresentedFrames='NOT_RUN', sourceFormatCostQualified=False, StudioMemoryLeakRootCause='UNRESOLVED', qualification='NOT_RUN', formalAdmission=False,
    scope='Generic private source/target Float16 alternatives,with Float32 stages retained as exact controls. '
        '40image numeric predicate measurements,8complete byte-level neutral decode checks,68actual GLBuploads and logical charges. '
        'Selected2times-source/2.2times-frame-color candidate has24bounded prepared-scene GPUcost cells and4resize/destroy cells. '
        'Original shaders/resources/limits/oracles retained. Separate priorFloat32 cost cohorts compared as measured data,not qualification. '
        'No complete originalRustcase execution,product adoption,currentSDK/host/presented-frame/StudioGPU/RSS qualification.')
append = dict(gaps=['2026-10-10: Lower-memory generic color candidate measured on current private renderer. '
    'All4source/target precision combinations satisfy the10unchanged original image numeric predicates per combination;Float32control remains byte-exact. '
    'SelectedFloat16source+Float16target reduces source allocation4times to2times and frame-color payload4.2times to2.2times '
    '(extra7.03125MiB640x480,21.09375MiB1280x720;previous extra18.75/56.25MiB). '
    '24prepared-scene GPUcost cells,14400hot frames and4resize/device-destroy cells verified,with no CPU bridge or hot resource/pipeline/target recreation. '
    'Animation/resource preparation is bypassed afterfirst frame in cost harness;initial full-render-call timeout remains preserved and unmeasured. '
    'Complete original native case/common presented delivery still required before product adoption. No formal/original-case/StudioRSS qualification promotion;16actors excluded from native/27 ledger.'],
    evidencePointers=['/currentColorCompactDiagnostic/captureAudit/receipt', '/currentColorCompactDiagnostic/costAudit/receipt'],
    diagnosticPointers=['/currentColorCompactDiagnostic/comparisonAnalysis/receipt'])
out = Path(tempfile.mkdtemp(prefix='record-', dir=BASE)); before = {}
for p in documents:
    before[p] = digest(ROOT / p); shutil.copyfile(ROOT / p, out / Path(p).name)
shutil.copyfile(PRIOR / 'mirror-inputs.json', out / 'mirror-inputs.json')
record = dict(identity='r16-color-compact-diagnostic-record/1', status='PREPARED_FOR_WRITE_AND_VERIFICATION', documents=documents, beforeDocumentHashes=before,
    protectedHashes=copy.deepcopy(prior['protectedHashes']), port=port, acceptanceAppend=append, unchangedOriginalLedgerPort=original,
    priorRecord=str(PRIOR / 'record.json'), qualification='NOT_RUN', formalAdmission=False, postWriteVerification=str(out / 'post-write-verification.json'))
write(out / 'record.json', record); shutil.copyfile(ROOT / 'scripts/engine/verify-r16-color-compact-record.py', out / 'verify-record.py')
for p in documents[:2]:
    data = read(ROOT / p); assert 'currentColorCompactDiagnostic' not in data
    data['currentColorCompactDiagnostic'] = port; data['currentR16ClosingAssembly']['colorCompactDiagnostic'] = port; write(ROOT / p, data)
data = read(ROOT / documents[2]); case = next(c for c in data['cases'] if c['id'] == 'P86-02-C3')
for key, values in append.items(): case.setdefault(key, []).extend(values)
write(ROOT / documents[2], data)
subprocess.run(['node', 'scripts/sync-engine-board-docs.ts'], cwd=ROOT, check=True, timeout=30)
completed = subprocess.run(['python', str(out / 'verify-record.py')], cwd=ROOT, capture_output=True, text=True, encoding='utf8', timeout=120)
(out / 'verification-stdout.txt').write_text(completed.stdout, encoding='utf8'); (out / 'verification-stderr.txt').write_text(completed.stderr, encoding='utf8')
assert completed.returncode == 0, str(out / 'verification-stderr.txt')
record['status'] = 'RECORDED_AND_POST_WRITE_VERIFIED'; write(out / 'record.json', record)
print(json.dumps(dict(root=str(out), status=record['status'], verification=read(out / 'post-write-verification.json'))))
