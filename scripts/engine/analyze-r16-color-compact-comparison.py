"""Compare existing byte-bound format frames/cost cohorts; no new actors or gates."""
import hashlib
import json
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
CAPTURE = ROOT / 'artifacts/engine-functional/r16-color-compact/prepared-mu5tu7cp'
COST = CAPTURE / 'cost-j1djpbec'
PRIOR = ROOT / 'artifacts/engine-functional/r16-color-integrated-renderer/prepared-qu49kwy5'
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))
hashes = {}

def bind(p):
    with Path(p).open('rb') as stream: hashes[str(p)] = hashlib.file_digest(stream, 'sha256').hexdigest()

image = read(CAPTURE / 'audit-result.json'); cost = read(COST / 'audit-result.json'); prior = read(PRIOR / 'audit-result.json')
for p in [CAPTURE / 'audit-result.json', COST / 'audit-result.json', PRIOR / 'audit-result.json', ROOT / 'scripts/engine/analyze-r16-color-compact-comparison.py']: bind(p)
assert image['preferredLowerMemoryVariant'] == cost['selectedVariant'] == 'source16-target16'
cross = []
for variant in ['source32-target32', 'source16-target32', 'source32-target16', 'source16-target16']:
    for name in ['rest', 'morph-motion', 'expression-blink', 'expression-smile', 'expression-jaw-open']:
        data = []
        for gpu in ['nvidia', 'iris']:
            p = CAPTURE / (gpu + '-' + variant) / (name + '.png'); bind(p); im = Image.open(p).convert('RGBA'); assert im.size == (640, 480); data.append(im.tobytes())
        a, b = data
        cross.append(dict(variant=variant, name=name, differingPixels=sum(a[i:i + 4] != b[i:i + 4] for i in range(0, len(a), 4)),
            differingChannels=sum(x != y for x, y in zip(a, b)), maximumByteDelta=max(abs(x - y) for x, y in zip(a, b)),
            meanAbsoluteChannelDifference=sum(abs(x - y) for x, y in zip(a, b)) / len(a)))
comparison = []
for current in [r for r in cost['costs'] if r['mode'] != 'hardware']:
    previous = next(r for r in prior['costs'] if r['mode'] == 'integrated' and all(r[k] == current[k] for k in ['gpu', 'width', 'height', 'repeat']))
    comparison.append(dict(gpu=current['gpu'], width=current['width'], height=current['height'], repeat=current['repeat'],
        priorFloat32RenderEncoder=previous['renderEncoder'], compactFloat16RenderEncoder=current['renderEncoder'],
        priorFloat32ColorTargetBytes=previous['colorTargetPayloadBytes'], compactFloat16ColorTargetBytes=current['colorTargetPayloadBytes'],
        colorTargetBytesReduced=previous['colorTargetPayloadBytes'] - current['colorTargetPayloadBytes'],
        sourceColorAllocationMultiplierBefore=4, sourceColorAllocationMultiplierAfter=2,
        separateExecutionCohorts=True, sameRunHardwareBaselineComparisonsAvailableInCostAudit=True, performanceQualification=False))
result = dict(identity='r16-private-color-compact-comparison/1', status='MEASURED_COMPARISON_OF_EXISTING_PRIVATE_CAPTURE_AND_COST_EVIDENCE_ONLY',
    hashes=hashes, crossAdapter=cross, priorAndCompactCostCohorts=comparison, newDiagnosticActors=0, originalNativeTestExecutions=0,
    originalOraclesTolerancesAndBudgetsChanged=False, productCorrectionAdopted=False, qualification='NOT_RUN', formalAdmission=False,
    scope='Cross-adapter byte comparisons and separate private prepared-scene GPU cost cohorts. Does not establish driver causation,full-render-call/presented Studio cost or RSS root cause.')
with (CAPTURE / 'comparison-analysis.json').open('x', encoding='utf8') as stream: json.dump(result, stream, indent=2)
print(json.dumps(dict(status=result['status'], crossAdapterFrames=20, costComparisons=12, compactSmile=[r for r in cross if r['variant'] == 'source16-target16' and r['name'] == 'expression-smile'])))
