"""Record the independent output-stage probe while preserving original acceptance state."""
import copy
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r16-gpu-color-output'
run = BASE / 'capture-0k64jcr8'
failure = BASE / 'capture-fd4qotc7/compile-failure.json'
prior = ROOT / 'artifacts/engine-functional/r16-morph-gpu-isolation/record-5etqzbbk'
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))
out = Path(tempfile.mkdtemp(prefix='record-', dir=BASE))


def digest(p):
    with Path(p).open('rb') as stream: return hashlib.file_digest(stream, 'sha256').hexdigest()


def write(p, value):
    Path(p).write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf8')


old = read(prior / 'record.json'); documents = old['documents']; protected = copy.deepcopy(old['protectedHashes'])
for p, h in protected.items(): assert digest(ROOT / p) == h, p
original_port = read(ROOT / documents[0])['currentOriginalRustIgnoredExecutions']
assert original_port == old['port'] and original_port['identity'] == 'r16-current-original-rust-ignored-executions/27'
audit = read(run / 'audit-result.json'); analysis = read(run / 'analysis.json')
assert audit['status'] == 'PASS_EXACT_NEUTRAL_OUTPUT_CAPTURE_AUDIT_ONLY' and audit['outputStageDifferenceObserved'] is True
for p, h in audit['hashes'].items(): assert digest(p) == h, p
relative = lambda p: str(Path(p).relative_to(ROOT)).replace('\\', '/')
port = {k: copy.deepcopy(v) for k, v in audit.items() if k not in ['identity', 'hashes', 'cases']}
port.update(identity='r16-gpu-color-output-diagnostic/1', status='MEASURED_OUTPUT_STAGE_DIFFERENCE_PRODUCT_CORRECTION_NOT_ADOPTED',
            receipt=relative(run / 'audit-result.json'), receiptSha256=digest(run / 'audit-result.json'),
            nativeReceipt=relative(run / 'result.json'), analysis=relative(run / 'analysis.json'), analysisSha256=digest(run / 'analysis.json'),
            captureContract=relative(run / 'capture-contract.json'), captureContractSha256=digest(run / 'capture-contract.json'),
            standaloneCompilationProfile='isolated-rustc-opt3-with-existing-exact-wgpu30.0.1-dependencies',
            ordinaryEngineSampleCount=4, probeSampleCount=1, allRawReadbacksComplete=True, diagnosticActorCount=2,
            originalLedgerNativeProcessCountsChanged=False, preservedCompileFailure=relative(failure), preservedCompileFailureSha256=digest(failure),
            groupBreakdown=analysis['groups'], currentOriginalLedgerPortIdentity=original_port['identity'],
            selectedOriginalIdentities=112, selectedOriginalPassed=109, selectedOriginalFailed=3,
            currentByteBoundOriginalIdentities=37, explicitPriorSourceOriginalIdentities=75,
            productCorrectionAdopted=False, actualEngineSceneContribution='NOT_MEASURED', scopedAuditCaseCount=5)
append = dict(gaps=['2026-10-10: Independent2045-color exact-f32 offscreen probe on NVIDIA/Intel demonstrates output-format conversion differences without texture/lighting/deformation/blending. '
                   'Float output equals input bit-for-bit on both;linear8bit145samples/213channels differ and sRGB616samples/1440channels differ,max1. '
                   'RGBA/BGRA sRGB aliases match within each GPU;all256encoded-integer samples match across GPUs. '
                   'This is single-sample output-stage evidence only;ordinary engine uses4samples. Actual original scene contribution/arithmetic/raster/texture/MSAA stages remain unmeasured; '
                   'no product correction or driver defect inferred. Prior standalone API-shape compilation failure retained before0GPUactors. '
                   'Two diagnostic probe processes are excluded from original native harness counts. Selected112/109PASS/3FAIL,current37/prior75,formal33of48 and StudioGPU/RSS gaps unchanged.'],
              evidencePointers=['/currentGpuColorOutputDiagnostic/receipt'], diagnosticPointers=['/currentGpuColorOutputDiagnostic/receipt'])
before = {}
for name in documents:
    before[name] = digest(ROOT / name); shutil.copyfile(ROOT / name, out / Path(name).name)
shutil.copyfile(prior / 'mirror-inputs.json', out / 'mirror-inputs.json')
record = dict(identity='r16-gpu-color-output-record/1', status='PREPARED_FOR_WRITE_AND_VERIFICATION', documents=documents,
              beforeDocumentHashes=before, protectedHashes=protected, port=port, acceptanceAppend=append,
              unchangedOriginalLedgerPort=original_port, priorRecord=str(prior / 'record.json'),
              qualification='NOT_RUN', formalAdmission=False, postWriteVerification=str(out / 'post-write-verification.json'))
write(out / 'record.json', record)
shutil.copyfile(ROOT / 'scripts/engine/verify-r16-gpu-color-output-record.py', out / 'verify-record.py')
for name in documents[:2]:
    data = read(ROOT / name); assert 'currentGpuColorOutputDiagnostic' not in data
    data['currentGpuColorOutputDiagnostic'] = port; data['currentR16ClosingAssembly']['gpuColorOutputDiagnostic'] = port; write(ROOT / name, data)
data = read(ROOT / documents[2]); case = next(c for c in data['cases'] if c['id'] == 'P86-02-C3')
for key, rows in append.items(): case.setdefault(key, []).extend(rows)
write(ROOT / documents[2], data)
subprocess.run(['node', 'scripts/sync-engine-board-docs.ts'], cwd=ROOT, check=True, timeout=30)
completed = subprocess.run(['python', str(out / 'verify-record.py')], cwd=ROOT, capture_output=True, text=True, encoding='utf8', timeout=60)
(out / 'verification-stdout.txt').write_text(completed.stdout, encoding='utf8'); (out / 'verification-stderr.txt').write_text(completed.stderr, encoding='utf8')
assert completed.returncode == 0, str(out / 'verification-stderr.txt')
record['status'] = 'RECORDED_AND_POST_WRITE_VERIFIED'; write(out / 'record.json', record)
print(json.dumps(dict(root=str(out), status=record['status'], verification=read(out / 'post-write-verification.json'))))
