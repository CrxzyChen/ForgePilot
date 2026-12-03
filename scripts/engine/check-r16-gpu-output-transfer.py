"""Audit explicit terminal GPU encoding and preserve original image predicates."""
from array import array
import hashlib
import json
import math
from pathlib import Path
import sys
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
out = Path(sys.argv[1]).resolve(); assert out.is_relative_to(ROOT / 'artifacts/engine-functional/r16-gpu-output-transfer')
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))
policy = read(out / 'capture-contract.json'); receipt = read(out / 'result.json'); hashes = {}


def digest(p):
    with Path(p).open('rb') as stream: return hashlib.file_digest(stream, 'sha256').hexdigest()


def bind(p, h):
    p = str(Path(p).resolve()); assert digest(p) == h, p
    assert p not in hashes or hashes[p] == h; hashes[p] = h


def encode(value, alpha):
    value = max(0.0, min(1.0, value))
    if not alpha: value = value * 12.92 if value <= 0.0031308 else 1.055 * value ** (1 / 2.4) - 0.055
    return min(255, max(0, math.floor(value * 255 + 0.5)))


for key in ['hashes', 'artifactHashes']:
    for p, h in receipt[key].items(): bind(p, h)
bind(out / 'result.json', digest(out / 'result.json'))
assert receipt['status'] == 'PASS_TWO_EXPLICIT_GPU_OUTPUT_TRANSFER_CAPTURES_ONLY' and not receipt['changedInputs']
assert receipt['originalTestExecutions'] == 0 and receipt['productRebuilt'] is False and receipt['originalOraclesTolerancesAndBudgetsChanged'] is False
assert len(receipt['actors']) == len(policy['actors']) == 2
assert read(out / 'compiler-outcome.json')['exitCode'] == 0 and not read(out / 'compiler-outcome.json')['timedOut']
assert digest(policy['executable']) == policy['executableSha256'] and sys.byteorder == 'little' and array('f').itemsize == 4
names = ['rest', 'morph-motion', 'expression-blink', 'expression-smile', 'expression-jaw-open']
measurements = []; images = {}; fields = 0
scene = ROOT / 'artifacts/engine-functional/r16-morph-cpu-texture-decode/prepared-4dnjxuim'
source_audit = read(scene / 'audit-result.json'); assert source_audit['colorDecodeAppliedToOriginalMesh'] is True
for observed, actor in zip(receipt['actors'], policy['actors']):
    gpu = actor['name']; folder = Path(actor['folder']); report = observed['actualReport']
    assert observed == read(folder / 'outcome.json') and observed['status'] == 'PASS' and observed['exitCode'] == 0 and not observed['timedOut']
    assert type(observed['pid']) is int and observed['pid'] > 0
    assert read(folder / 'started.json') == dict(pid=observed['pid'], command=actor['command'])
    assert observed['command'] == actor['command'] and observed['selectedEnvironment'] == actor['environment']
    assert report == read(folder / 'stdout.txt') and actor['expectedAdapter'] in report['adapter'] and 'backend: Vulkan' in report['adapter']
    assert [r['name'] for r in report['formats']] == names
    fixture = read(actor['command'][1]); assert [r['name'] for r in fixture['frames']] == names and fixture['gpu'] == gpu and fixture['projectSdkAdmission'] is False
    for row, frame in zip(report['formats'], fixture['frames']):
        name = row['name']; p = folder / (name + '.rgba8.raw'); data = p.read_bytes()
        assert row == dict(name=name, sourceFormat='Rgba32Float', format='Bgra8Unorm', width=640, height=480, sampleCount=1, blend=False, rawBytes=1228800, rowPitch=2560, rawChannelOrder='RGBA')
        assert len(data) == 1228800
        expected_raw = scene / (gpu + '-cpu-float32-float32') / (name + '.rgba32float.raw')
        assert Path(frame['raw']) == expected_raw; bind(frame['raw'], frame['sha256'])
        raw = expected_raw.read_bytes(); assert len(raw) == 4915200; values = array('f'); values.frombytes(raw)
        assert len(values) == 1228800 and all(math.isfinite(v) for v in values); fields += len(values)
        cpu = bytes(encode(v, i % 4 == 3) for i, v in enumerate(values))
        reference = ROOT / 'artifacts/engine-functional/r16-morph-gpu-isolation/prepared-e_7yb8f2' / (name + '.png'); bind(reference, digest(reference))
        image = Image.open(reference).convert('RGBA'); assert image.size == (640, 480); ref = image.tobytes()
        delta = [abs(a - b) for a, b in zip(data, ref)]; mean = sum(delta) / len(delta); fraction = sum(d > 2 for d in delta) / len(delta)
        measurements.append(dict(name=name, gpu=gpu, meanAbsoluteChannelError=mean, fractionOverTwo=fraction,
            originalMeanLimit=0.1, originalFractionLimit=0.005, originalNumericPredicatePassed=mean <= 0.1 and fraction <= 0.005,
            cpuAnalyticalReferenceDifferentChannels=sum(a != b for a, b in zip(data, cpu)),
            cpuAnalyticalReferenceMaximumByteDelta=max(abs(a - b) for a, b in zip(data, cpu)),
            integratedRendererOutput=False, originalNativeCaseExecuted=False))
        images[gpu, name] = data
assert fields == 12288000 and len(measurements) == 10
assert receipt['actors'][0]['actualReport']['shader'] == receipt['actors'][1]['actualReport']['shader']
cross = []
for name in names:
    a, b = images['nvidia', name], images['iris', name]
    cross.append(dict(name=name, differingPixels=sum(a[i:i + 4] != b[i:i + 4] for i in range(0, len(a), 4)),
        differingChannels=sum(x != y for x, y in zip(a, b)), maximumByteDelta=max(abs(x - y) for x, y in zip(a, b)),
        meanAbsoluteChannelDifference=sum(abs(x - y) for x, y in zip(a, b)) / len(a)))
result = dict(identity='r16-explicit-gpu-output-transfer-audit/1', status='PASS_EXPLICIT_GPU_TRANSFER_MEASUREMENT_AUDIT_ONLY',
    cases=[dict(id=k, status='PASS') for k in ['exact-current-linear-frame-inputs-and-dependencies', 'two-terminal-owned-hardware-actors',
        'ten-complete-single-sample-byte-readbacks', 'independent-original-numeric-predicates-measured', 'cross-adapter-and-cpu-reference-comparisons']],
    hashes=hashes, changedInputs=[], failures=[], skips=[], actors=receipt['actors'], frames=10, fullInputFloatFields=12288000,
    imageNumericMeasurements=measurements, crossAdapter=cross, originalNumericPredicatePassCount=sum(r['originalNumericPredicatePassed'] for r in measurements),
    originalNativeTestExecutions=0, productRebuilt=False, productCorrectionAdopted=False, sourceAdmissionChanged=False, originalOraclesTolerancesAndBudgetsChanged=False,
    sourceColorAllocationMultiplier=4, alternativeFloatAttachmentPerSampleStorageAndResolveChanged=True,
    integratedRendererOutput=False, sourceFormatCostQualified=False, outputTransferCostQualified=False,
    actualPresentedFrames='NOT_RUN', StudioMemoryLeakRootCause='UNRESOLVED', defaultOriginalMorphOutcome='FAIL', qualification='NOT_RUN', formalAdmission=False,
    scope='Real standaloneGPU terminal transfer of byte-bound recorded private sceneFloat32 output:integer textureLoad,explicit sRGB curve,byte quantization,Bgra8Unorm target. '
        'Original image mean/fraction predicates measured,never relaxed. Input floats come from alternative color-source/attachment pipeline. '
        'CPU-upload replay is not an integrated current renderer or presented-frame path and supplies no cost/host coverage qualification. No product adoption/native-case promotion/StudioRSS claim.')
with (out / 'audit-result.json').open('x', encoding='utf8') as stream: json.dump(result, stream, indent=2)
print(json.dumps(dict(status=result['status'], originalNumericPredicatePassCount=result['originalNumericPredicatePassCount'], frames=10, imageNumericMeasurements=measurements, crossAdapter=cross)))
