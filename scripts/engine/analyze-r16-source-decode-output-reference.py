"""Analyze existing linear readbacks with a standard output transfer; no GPU rerun or product path."""
from array import array
import hashlib
import json
import math
from pathlib import Path
import sys
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
out = ROOT / 'artifacts/engine-functional/r16-morph-cpu-texture-decode/prepared-4dnjxuim'
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))
audit = read(out / 'audit-result.json'); assert audit['status'] == 'PASS_PRIVATE_CPU_DECODE_ALTERNATIVE_MEASUREMENT_AUDIT_ONLY'
assert audit['colorDecodeAppliedToOriginalMesh'] is True and audit['actualModifiedGlbColorUploads'] == 20
hashes = {}; rows = []; comparisons = []; encoded_by_gpu = {}


def bind(p):
    with Path(p).open('rb') as stream: hashes[str(p)] = hashlib.file_digest(stream, 'sha256').hexdigest()


def encode(value, alpha):
    value = max(0.0, min(1.0, value))
    if not alpha: value = value * 12.92 if value <= 0.0031308 else 1.055 * value ** (1 / 2.4) - 0.055
    return min(255, max(0, math.floor(value * 255 + 0.5)))


bind(Path(__file__)); bind(out / 'audit-result.json'); bind(out / 'capture-contract.json')
assert sys.byteorder == 'little' and array('f').itemsize == 4
for name in ['rest', 'morph-motion', 'expression-blink', 'expression-smile', 'expression-jaw-open']:
    p = ROOT / 'artifacts/engine-functional/r16-morph-gpu-isolation/prepared-e_7yb8f2' / (name + '.png'); bind(p)
    im = Image.open(p).convert('RGBA'); assert im.size == (640, 480); reference = im.tobytes()
    for gpu in ['nvidia', 'iris']:
        p = out / (gpu + '-cpu-float32-float32') / (name + '.rgba32float.raw'); bind(p); raw = p.read_bytes(); assert len(raw) == 4915200
        values = array('f'); values.frombytes(raw); assert len(values) == 1228800 and all(math.isfinite(v) for v in values)
        encoded = bytes(encode(v, i % 4 == 3) for i, v in enumerate(values)); encoded_by_gpu[gpu] = encoded
        delta = [abs(a - b) for a, b in zip(encoded, reference)]; mean = sum(delta) / len(delta); fraction = sum(v > 2 for v in delta) / len(delta)
        rows.append(dict(name=name, gpu=gpu, meanAbsoluteChannelError=mean, fractionOverTwo=fraction,
            originalMeanLimit=0.1, originalFractionLimit=0.005, originalNumericPredicatePassed=mean <= 0.1 and fraction <= 0.005,
            productOutput=False, originalNativeCaseExecuted=False))
    a, b = encoded_by_gpu['nvidia'], encoded_by_gpu['iris']
    comparisons.append(dict(name=name, differingPixels=sum(a[i:i + 4] != b[i:i + 4] for i in range(0, len(a), 4)),
        differingChannels=sum(x != y for x, y in zip(a, b)), maximumByteDelta=max(abs(x - y) for x, y in zip(a, b)),
        meanAbsoluteChannelDifference=sum(abs(x - y) for x, y in zip(a, b)) / len(a)))
result = dict(identity='r16-source-decode-output-reference/1', status='MEASURED_ANALYTICAL_TRANSFER_OF_EXISTING_FLOAT_READBACKS_ONLY',
    hashes=hashes, changedInputs=[], failures=[], skips=[], originalNumericPredicateMeasurements=rows, crossAdapter=comparisons,
    frames=10, fullFloatFields=12288000, newGpuActors=0, originalNativeTestExecutions=0, productOutput=False,
    perSampleFloatStorageAndResolveDiffersFromOriginalEightBitTarget=True, standardDoubleOutputTransferIsAnalyticalReference=True,
    originalOraclesTolerancesAndBudgetsChanged=False, sourceAdmissionChanged=False, productCorrectionAdopted=False,
    sourceColorAllocationMultiplier=4, sourceFormatCostQualified=False, actualPresentedFrames='NOT_RUN',
    StudioMemoryLeakRootCause='UNRESOLVED', qualification='NOT_RUN', formalAdmission=False,
    scope='ExistingFloat32 source/attachment data and CPUstandard transfer only. Float attachment changes per-sample storage and resolve;'
        'this reference is not the ordinary8bit-MSAA pipeline,a implemented GPU output path,or original native test acceptance. '
        'No product source/renderer/frame/test rerun. Host/resource/performance cost unqualified;original failures and numeric limits retained.')
for p, h in hashes.items():
    with Path(p).open('rb') as stream: assert hashlib.file_digest(stream, 'sha256').hexdigest() == h, p
with (out / 'output-reference-analysis.json').open('x', encoding='utf8') as stream: json.dump(result, stream, indent=2)
print(json.dumps(dict(status=result['status'], rows=rows, crossAdapter=comparisons, newGpuActors=0)))
