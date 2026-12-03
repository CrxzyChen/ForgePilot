"""Record scoped MSAA and real-scene float diagnostics without acceptance promotion."""
import copy
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r16-morph-float-scene'
SCENE = BASE / 'prepared-nuxnsd_4'
MSAA = ROOT / 'artifacts/engine-functional/r16-gpu-msaa-color-output/capture-60plb_2u'
PRIOR = ROOT / 'artifacts/engine-functional/r16-gpu-color-output/record-rkkuocg9'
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
audits = {name: read(folder / 'audit-result.json') for name, folder in [('msaa', MSAA), ('scene', SCENE)]}
assert audits['msaa']['status'] == 'PASS_EXACT_NEUTRAL_MSAA_OUTPUT_CAPTURE_AUDIT_ONLY'
assert audits['scene']['status'] == 'PASS_PRIVATE_FLOAT_SCENE_MEASUREMENT_AUDIT_ONLY'
for a in audits.values():
    assert not a['failures'] and not a['skips'] and not a['changedInputs']
    for p, h in a['hashes'].items(): assert digest(p) == h, p


def receipt_fields(folder):
    fields = {}
    for key, name in [('receipt', 'audit-result.json'), ('nativeReceipt', 'result.json'), ('captureContract', 'capture-contract.json')]:
        fields[key] = relative(folder / name); fields[key + 'Sha256'] = digest(folder / name)
    return fields


shared = dict(originalNativeTestExecutions=0, originalLedgerNativeProcessCountsChanged=False,
    productSourceChanged=False, productCorrectionAdopted=False, originalOraclesTolerancesAndBudgetsChanged=False,
    qualification='NOT_RUN', formalAdmission=False, actualPresentedFrames='NOT_RUN', StudioMemoryLeakRootCause='UNRESOLVED',
    currentOriginalLedgerPortIdentity=original['identity'])
m = audits['msaa']; s = audits['scene']
ports = {
    'currentGpuMsaaColorOutputDiagnostic': dict(identity='r16-gpu-msaa-color-output-diagnostic/1',
        status='MEASURED_FOUR_SAMPLE_OUTPUT_STAGE_DIFFERENCE_PRODUCT_CORRECTION_NOT_ADOPTED', **receipt_fields(MSAA), **shared,
        colors=2045, probeSampleCount=4, ordinaryEngineSampleCount=4, scopedAuditCaseCount=5, diagnosticActorCount=2,
        floatFragmentOutputEqualsInputOnBothAdapters=True, outputStageDifferenceObserved=True,
        crossAdapter={k: {f: v[f] for f in ['differingBytes', 'differingSamples', 'maximumByteDelta']} for k, v in m['crossAdapter'].items()},
        rgbaBgraFormatAliasComparisons=m['rgbaBgraFormatAliasComparisons'],
        actualEngineSceneColorStageCause='NOT_PROVEN', scope=m['scope']),
    'currentMorphFloatSceneDiagnostic': dict(identity='r16-morph-float-scene-diagnostic/1',
        status='MEASURED_PRE_EIGHT_BIT_SCENE_DIFFERENCE_PRODUCT_CORRECTION_NOT_ADOPTED', **receipt_fields(SCENE), **shared,
        scopedAuditCaseCount=6, diagnosticActorCount=4, actualLoggedGpuContexts=20, frameCount=20, floatSceneFrames=10,
        fullFloatFields=12288000, originalSceneResourcesCopied=12, originalNativeImagePairs=9, sampleCount=4,
        measurements=s['measurements'], originalSceneSpecificOutputStageContribution=s['originalSceneSpecificOutputStageContribution'],
        extraPrivateDeviceFeatures=s['extraPrivateDeviceFeatures'], perSampleStoragePrecisionAndResolveChanged=True,
        cpuFloat32ResolveEncoding=s['cpuFloat32ResolveEncoding'],
        eightBitOutputConversionAloneDoesNotExplainSceneDifference=True,
        originalNvidiaJawAssertionAfterSmileFailure='NOT_REACHED', historicalWebglAdapterProvenance='UNKNOWN',
        preservedCompileFailures=[dict(receipt=relative(BASE / folder / 'compile-failure.json'),
            receiptSha256=digest(BASE / folder / 'compile-failure.json')) for folder in ['prepared-6fkxecqm', 'prepared-0nbpq_rv']],
        scope=s['scope'])
}
append = dict(gaps=['2026-10-10: Four-sample2045-color neutral probe confirms identical float input/output on both GPUs and the same145Unorm/616sRGB differing samples as the one-sample probe(max1byte). '
    'Private current-renderer original morph scene captures20frames across four owned actors;9available8bit original images reproduce exactly. '
    'All10Float32 four-sample readbacks are finite and complete(12288000fields). Actual scene float output also differs before8bit conversion: smile max0.026050269603729248,mean0.00007727111405112434. '
    'Smile20235cross-adapter8bit differing pixels all have differing float resolve;equal-float/different8bit pixels0. Eight-bit output conversion alone cannot explain scene differences. '
    'Alternative float attachment changes per-sample storage/resolve and may affect driver compilation;texture/shader/raster contributions remain unisolated. '
    'Two private build-input failures are preserved(font embedding and Cargo native linker paths);no installation,product correction,oracle change or original test promotion. '
    'Six diagnostic actors are excluded from original native harness counts;112selected/109PASS/3FAIL,current37/prior75,formal33of48 and StudioGPU/RSS gaps unchanged.'],
    evidencePointers=['/currentGpuMsaaColorOutputDiagnostic/receipt', '/currentMorphFloatSceneDiagnostic/receipt'],
    diagnosticPointers=['/currentGpuMsaaColorOutputDiagnostic/receipt', '/currentMorphFloatSceneDiagnostic/receipt'])
out = Path(tempfile.mkdtemp(prefix='record-', dir=BASE)); before = {}
for name in documents:
    before[name] = digest(ROOT / name); shutil.copyfile(ROOT / name, out / Path(name).name)
shutil.copyfile(PRIOR / 'mirror-inputs.json', out / 'mirror-inputs.json')
record = dict(identity='r16-msaa-morph-float-diagnostic-record/1', status='PREPARED_FOR_WRITE_AND_VERIFICATION',
    documents=documents, beforeDocumentHashes=before, protectedHashes=copy.deepcopy(prior['protectedHashes']),
    ports=ports, acceptanceAppend=append, unchangedOriginalLedgerPort=original,
    priorRecord=str(PRIOR / 'record.json'), qualification='NOT_RUN', formalAdmission=False,
    postWriteVerification=str(out / 'post-write-verification.json'))
write(out / 'record.json', record)
shutil.copyfile(ROOT / 'scripts/engine/verify-r16-msaa-morph-float-record.py', out / 'verify-record.py')
for name in documents[:2]:
    data = read(ROOT / name)
    for key, value in ports.items():
        assert key not in data; data[key] = value
        mirror_key = {'currentGpuMsaaColorOutputDiagnostic': 'gpuMsaaColorOutputDiagnostic', 'currentMorphFloatSceneDiagnostic': 'morphFloatSceneDiagnostic'}[key]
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
