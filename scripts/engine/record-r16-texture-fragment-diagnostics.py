"""Record scoped MSAA and real-scene float diagnostics without acceptance promotion."""
import copy
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r16-morph-fragment-isolation'
SCENE = BASE / 'prepared-5ev0kwlt'
TEXTURE = ROOT / 'artifacts/engine-functional/r16-gpu-texture-sampling/capture-py1d88cc'
PRIOR = ROOT / 'artifacts/engine-functional/r16-morph-float-scene/record-wu98h6qb'
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))


def digest(p):
    with Path(p).open('rb') as stream: return hashlib.file_digest(stream, 'sha256').hexdigest()


def write(p, value):
    Path(p).write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf8')


def relative(p):
    return str(Path(p).relative_to(ROOT)).replace('\\', '/')


prior = read(PRIOR / 'record.json'); documents = prior['documents']
for p, h in prior['protectedHashes'].items(): assert digest(ROOT / p) == h, p
original = read(ROOT / documents[0])['currentOriginalRustIgnoredExecutions']
assert original == prior['unchangedOriginalLedgerPort']
t, s = read(TEXTURE / 'audit-result.json'), read(SCENE / 'audit-result.json')
assert t['status'] == 'PASS_EXACT_TEXTURE_SAMPLING_MEASUREMENT_AUDIT_ONLY'
assert s['status'] == 'PASS_PRIVATE_FRAGMENT_ISOLATION_MEASUREMENT_AUDIT_ONLY'
for a in [t, s]:
    assert not a['failures'] and not a['skips'] and not a['changedInputs']
    for p, h in a['hashes'].items(): assert digest(p) == h, p


def receipt_fields(folder):
    result = {}
    for key, name in [('receipt', 'audit-result.json'), ('nativeReceipt', 'result.json'), ('captureContract', 'capture-contract.json')]:
        result[key] = relative(folder / name); result[key + 'Sha256'] = digest(folder / name)
    return result


shared = dict(originalNativeTestExecutions=0, originalLedgerNativeProcessCountsChanged=False,
    productSourceChanged=False, productCorrectionAdopted=False, originalOraclesTolerancesAndBudgetsChanged=False,
    qualification='NOT_RUN', formalAdmission=False, actualPresentedFrames='NOT_RUN', StudioMemoryLeakRootCause='UNRESOLVED',
    currentOriginalLedgerPortIdentity=original['identity'])
ports = {
    'currentGpuTextureSamplingDiagnostic': dict(identity='r16-gpu-texture-sampling-diagnostic/1',
        status='MEASURED_SOURCE_SRGB_TEXTURE_DIFFERENCE_PRODUCT_CORRECTION_NOT_ADOPTED', **receipt_fields(TEXTURE), **shared,
        colors=260, frames=20, fullFloatFields=20800, sampleCount=4, scopedAuditCaseCount=5, diagnosticActorCount=2,
        crossAdapter=t['crossAdapter'], originalPaletteIntegerLoadMeasurements=t['originalPaletteMeasurements']['srgb-load'],
        intraAdapterTextureLoadVersusCenterSample=t['intraAdapterTextureLoadVersusCenterSample'],
        sourceSrgbIntegerLoadDifferenceObserved=t['sourceSrgbIntegerLoadDifferenceObserved'],
        cpuReferenceIsOriginalOracle=False, originalSceneSpecificTextureContribution='NOT_CAUSALLY_ISOLATED', scope=t['scope']),
    'currentMorphFragmentIsolationDiagnostic': dict(identity='r16-morph-fragment-isolation-diagnostic/1',
        status='MEASURED_ORIGINAL_SCENE_TEXTURE_AND_COVERAGE_CORRESPONDENCE_ONLY', **receipt_fields(SCENE), **shared,
        scopedAuditCaseCount=7, diagnosticActorCount=6, actualLoggedGpuContexts=30, frameCount=30, fullFloatFields=36864000,
        originalSceneResourcesCopied=12, priorOriginalFloatControlPairs=10, sampleCount=4,
        measurements=s['measurements'], alternativeFloatTargetAndPrivateFragmentIsolation=True,
        quantitativePerStageCausalAttribution='NOT_ESTABLISHED', historicalWebglAdapterProvenance='UNKNOWN', scope=s['scope'])
}
append = dict(gaps=['2026-10-10: Integer textureLoad of the same260RGBA8texels isolates source conversion:Unorm output is bit-exact across NVIDIA/Intel;'
    'sRGB259texels/774RGBfields differ,max0.0038446784019470215,alpha identical. All4original scene palette texels included unchanged. '
    'Nearest/linear center matches integer load within each adapter;off-center filtering is separately measured. '
    'Private actual-scene fragment isolation captures30Float32 frames(original/texture-only/coverage-only on both GPUs);'
    '10original controls reproduce prior float captures bit-for-bit. Coverage/texture/original pixel partitions measured,not a quantitative attribution of original error. '
    'Eight additional owned diagnostic actors are excluded from original test counts;no original oracle,budget,product source or acceptance promotion. '
    '112selected/109PASS/3FAIL,current37/prior75,formal33of48 and StudioGPU/RSS gaps unchanged.'],
    evidencePointers=['/currentGpuTextureSamplingDiagnostic/receipt', '/currentMorphFragmentIsolationDiagnostic/receipt'],
    diagnosticPointers=['/currentGpuTextureSamplingDiagnostic/receipt', '/currentMorphFragmentIsolationDiagnostic/receipt'])
out = Path(tempfile.mkdtemp(prefix='record-', dir=BASE)); before = {}
for name in documents:
    before[name] = digest(ROOT / name); shutil.copyfile(ROOT / name, out / Path(name).name)
shutil.copyfile(PRIOR / 'mirror-inputs.json', out / 'mirror-inputs.json')
record = dict(identity='r16-texture-fragment-diagnostic-record/1', status='PREPARED_FOR_WRITE_AND_VERIFICATION',
    documents=documents, beforeDocumentHashes=before, protectedHashes=copy.deepcopy(prior['protectedHashes']),
    ports=ports, acceptanceAppend=append, unchangedOriginalLedgerPort=original, priorRecord=str(PRIOR / 'record.json'),
    qualification='NOT_RUN', formalAdmission=False, postWriteVerification=str(out / 'post-write-verification.json'))
write(out / 'record.json', record)
shutil.copyfile(ROOT / 'scripts/engine/verify-r16-texture-fragment-record.py', out / 'verify-record.py')
for name in documents[:2]:
    data = read(ROOT / name)
    for key, value in ports.items():
        assert key not in data; data[key] = value
        mirror_key = {'currentGpuTextureSamplingDiagnostic': 'gpuTextureSamplingDiagnostic', 'currentMorphFragmentIsolationDiagnostic': 'morphFragmentIsolationDiagnostic'}[key]
        assert mirror_key not in data['currentR16ClosingAssembly']; data['currentR16ClosingAssembly'][mirror_key] = value
    write(ROOT / name, data)
data = read(ROOT / documents[2]); case = next(c for c in data['cases'] if c['id'] == 'P86-02-C3')
for key, values in append.items(): case.setdefault(key, []).extend(values)
write(ROOT / documents[2], data)
subprocess.run(['node', 'scripts/sync-engine-board-docs.ts'], cwd=ROOT, check=True, timeout=30)
completed = subprocess.run(['python', str(out / 'verify-record.py')], cwd=ROOT, capture_output=True, text=True, encoding='utf8', timeout=120)
(out / 'verification-stdout.txt').write_text(completed.stdout, encoding='utf8'); (out / 'verification-stderr.txt').write_text(completed.stderr, encoding='utf8')
assert completed.returncode == 0, str(out / 'verification-stderr.txt')
record['status'] = 'RECORDED_AND_POST_WRITE_VERIFIED'; write(out / 'record.json', record)
print(json.dumps(dict(root=str(out), status=record['status'], verification=read(out / 'post-write-verification.json'))))


