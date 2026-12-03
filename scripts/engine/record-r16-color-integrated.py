"""Record private renderer integration and scoped costs without promotion."""
import copy
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r16-color-integrated-renderer'
SCENE = BASE / 'prepared-qu49kwy5'
FAILURE = BASE / 'prepared-lvy3a9h9/failure-classification.json'
TIMEOUT = BASE / 'prepared-rh6gdxvv/cost-timeout-classification.json'
AMBIGUOUS = BASE / 'prepared-thll_5rh/failure-classification.json'
CADENCE = BASE / 'prepared-ynw97lpq/cadence-failure-classification.json'
PRIOR = ROOT / 'artifacts/engine-functional/r16-morph-cpu-texture-decode/record-gtxw0plr'
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))

def digest(p):
    with Path(p).open('rb') as stream: return hashlib.file_digest(stream, 'sha256').hexdigest()

def write(p, value):
    Path(p).write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf8')

def relative(p):
    return str(Path(p).relative_to(ROOT)).replace('\\', '/')

def reference(p):
    return dict(receipt=relative(p), receiptSha256=digest(p))

prior = read(PRIOR / 'record.json'); documents = prior['documents']
assert prior['status'] == 'RECORDED_AND_POST_WRITE_VERIFIED'
for p, h in prior['protectedHashes'].items(): assert digest(ROOT / p) == h, p
original = read(ROOT / documents[0])['currentOriginalRustIgnoredExecutions']; assert original == prior['unchangedOriginalLedgerPort']
audit = read(SCENE / 'audit-result.json')
assert audit['status'] == 'PASS_PRIVATE_INTEGRATED_COLOR_AND_SCOPED_COST_AUDIT_ONLY'
assert not audit['failures'] and not audit['skips'] and not audit['changedInputs']
for p, h in audit['hashes'].items(): assert digest(p) == h, p
assert len(audit['cases']) == 7 and all(c['status'] == 'PASS' for c in audit['cases'])
port = dict(identity='r16-private-color-integrated-diagnostic/1', status='MEASURED_PRIVATE_INTEGRATED_COLOR_AND_COST_NOT_PRODUCT_QUALIFICATION',
    integrationAudit=reference(SCENE / 'audit-result.json'), nativeDiagnosticReceipt=reference(SCENE / 'result.json'),
    captureContract=reference(SCENE / 'capture-contract.json'), precompileMeasurementPlan=reference(SCENE / 'precompile-contract.json'),
    preservedCompileFailure=reference(FAILURE), preservedFullRenderCallTimeout=reference(TIMEOUT), preservedPreparationFailure=reference(AMBIGUOUS), preservedPrivateCadenceFailure=reference(CADENCE), scopedAuditCaseCount=7, diagnosticActorCount=14, auditedDiagnosticActorCount=14, preservedEarlierDiagnosticActorCount=14, totalCreatedDiagnosticActors=28, diagnosticGpuContexts=58,
    capturedFrames=30, exactControlImages=30, actualColorDecodeUploads=34, costCells=24, warmAndMeasuredRenderFrames=15840, measuredRenderFrames=14400,
    integratedRendererOutput=True, sourceToOutputCpuReadbacks=0, sourceToOutputCpuUploads=0,
    imageNumericMeasurements=audit['imageNumericMeasurements'], originalNumericPredicatePassCount=audit['originalNumericPredicatePassCount'],
    measuredCostCells=audit['costs'], measuredCostComparisons=audit['costComparisons'], resizeLifecycle=audit['resize'],
    sourceColorAllocationMultiplier=4, colorTargetPayloadMultiplier=4.2,
    colorTargetPayloadIncreaseBytesAt640x480=19660800, colorTargetPayloadIncreaseBytesAt1280x720=58982400,
    preparedSceneReuseAfterFirstFrame=True, fullRenderCallCost='NOT_MEASURED_INITIAL_COLLECTOR_TIMED_OUT', warmResourceDecodeAndUploadDeltaZero=True, warmColorTargetsAndTransferPipelineReused=True,
    originalNativeTestExecutions=0, originalLedgerNativeProcessCountsChanged=False, productSourceChanged=False, productRebuilt=False,
    productCorrectionAdopted=False, originalOraclesTolerancesAndBudgetsChanged=False, currentOriginalLedgerPortIdentity=original['identity'],
    sourceFormatCostQualified=False, defaultOriginalMorphOutcome='FAIL', actualPresentedFrames='NOT_RUN', StudioMemoryLeakRootCause='UNRESOLVED',
    qualification='NOT_RUN', formalAdmission=False,
    scope='Private copy of current renderer directly resolves4sample Float32 color and executes cached explicit1sample GPU transfer,without intervening CPUreadback/upload. '
        'Exact hardware,linear-frame and terminal transfer controls;original image numerical predicates measured. '
        '24bounded prepared-scene cost cells capture600hot frames after60warmup with raw GPUencoder and prepared-render-call samples;animation/resource preparation bypassed afterfirst frame. Initial full-render-call cost collector timed out at240seconds and is preserved asFAIL,no complete cost samples. '
        'Color-source bytes4times and frame-color payload4.2times recorded,not qualified or adopted. '
        'Earlier animation compute,queuewait,present/compositor and full Studio performance excluded;no originalRustcase execution,promotion or RSSroot claim.')
append = dict(gaps=['2026-10-10: Combined color correction is now integrated into a private current-renderer copy with no CPU bridge between render and encoding. '
    'Both GPUs reproduce30hardware/linear/terminal control frames exactly;10original image numeric predicates measured separately. '
    '24bounded prepared-scene offscreen cost cells and4resize/device-destroy cells expose allocation and reuse:color source4times,frame-color payload4.2times '
    '(+18.75MiB640x480,+56.25MiB1280x720). Costs are private cached-scene encoder/render-call measurements with animation/resource preparation bypassed afterfirst frame;full-render-call collector timed out at240seconds and remains unmeasured. Not presented Studio8ms or Release qualification. '
    'No product adoption,original case promotion or StudioRSSroot claim;14audited completed actors and14preserved earlier actors excluded from unchanged native/27 ledger and formal33of48.'],
    evidencePointers=['/currentColorIntegratedDiagnostic/integrationAudit/receipt'], diagnosticPointers=['/currentColorIntegratedDiagnostic/preservedCompileFailure/receipt'])
out = Path(tempfile.mkdtemp(prefix='record-', dir=BASE)); before = {}
for name in documents:
    before[name] = digest(ROOT / name); shutil.copyfile(ROOT / name, out / Path(name).name)
shutil.copyfile(PRIOR / 'mirror-inputs.json', out / 'mirror-inputs.json')
record = dict(identity='r16-color-integrated-diagnostic-record/1', status='PREPARED_FOR_WRITE_AND_VERIFICATION', documents=documents,
    beforeDocumentHashes=before, protectedHashes=copy.deepcopy(prior['protectedHashes']), ports={'currentColorIntegratedDiagnostic': port},
    acceptanceAppend=append, unchangedOriginalLedgerPort=original, priorRecord=str(PRIOR / 'record.json'), qualification='NOT_RUN', formalAdmission=False,
    postWriteVerification=str(out / 'post-write-verification.json'))
write(out / 'record.json', record); shutil.copyfile(ROOT / 'scripts/engine/verify-r16-color-integrated-record.py', out / 'verify-record.py')
for name in documents[:2]:
    data = read(ROOT / name); assert 'currentColorIntegratedDiagnostic' not in data
    data['currentColorIntegratedDiagnostic'] = port; data['currentR16ClosingAssembly']['colorIntegratedDiagnostic'] = port; write(ROOT / name, data)
data = read(ROOT / documents[2]); case = next(c for c in data['cases'] if c['id'] == 'P86-02-C3')
for key, values in append.items(): case.setdefault(key, []).extend(values)
write(ROOT / documents[2], data)
subprocess.run(['node', 'scripts/sync-engine-board-docs.ts'], cwd=ROOT, check=True, timeout=30)
completed = subprocess.run(['python', str(out / 'verify-record.py')], cwd=ROOT, capture_output=True, text=True, encoding='utf8', timeout=120)
(out / 'verification-stdout.txt').write_text(completed.stdout, encoding='utf8'); (out / 'verification-stderr.txt').write_text(completed.stderr, encoding='utf8')
assert completed.returncode == 0, str(out / 'verification-stderr.txt')
record['status'] = 'RECORDED_AND_POST_WRITE_VERIFIED'; write(out / 'record.json', record)
print(json.dumps(dict(root=str(out), status=record['status'], verification=read(out / 'post-write-verification.json'))))
