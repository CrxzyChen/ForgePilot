"""Freeze a follow-up only for a measured lower-memory format passing unchanged image predicates."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
capture = Path(sys.argv[1]).resolve(); assert capture.is_relative_to(ROOT / 'artifacts/engine-functional/r16-color-compact')
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))

def digest(p):
    with Path(p).open('rb') as stream: return hashlib.file_digest(stream, 'sha256').hexdigest()

policy = read(capture / 'capture-contract.json'); audit = read(capture / 'audit-result.json')
assert audit['status'] == 'PASS_PRIVATE_COMPACT_FORMAT_MEASUREMENT_AUDIT_ONLY'
variant = audit['preferredLowerMemoryVariant']; assert variant in ['source16-target16', 'source16-target32', 'source32-target16'], 'NO_ELIGIBLE_LOWER_MEMORY_VARIANT'
rows = [r for r in audit['measurements'] if r['variant'] == variant]; assert len(rows) == 10 and all(r['originalNumericPredicatePassed'] for r in rows)
inputs = {**audit['hashes'], str(capture / 'audit-result.json'): digest(capture / 'audit-result.json')}
for name in ['prepare-r16-color-compact-cost.py', 'run-r16-color-compact-cost.py', 'check-r16-color-compact-cost.py']:
    p = ROOT / 'scripts/engine' / name; inputs[str(p)] = digest(p)
for p, h in inputs.items(): assert digest(p) == h, p
source_bits, target_bits = rows[0]['sourceBits'], rows[0]['targetBits']
out = Path(tempfile.mkdtemp(prefix='cost-', dir=capture))
contract = dict(identity='r16-private-compact-cost-plan/1', inputs=inputs, executable=policy['executable'], executableSha256=policy['executableSha256'],
    fixture=policy['fixture'], actors=policy['actors'], removedEnvironment=policy['removedEnvironment'], selectedVariant=variant, sourceBits=source_bits, targetBits=target_bits,
    priorImageAudit=str(capture / 'audit-result.json'), originalImageNumericPredicatesPassed=10, tasks=['cost', 'resize'], warmupFrames=60, measuredFrames=600,
    repeats=3, resolutions=[[640, 480], [1280, 720]], plannedActors=8, preparedSceneReuseAfterFirstFrame=True,
    sourceToOutputCpuReadbacks=0, sourceToOutputCpuUploads=0, originalOraclesTolerancesAndBudgetsChanged=False, originalNativeTestExecutions=0,
    productSourceChanged=False, productCorrectionAdopted=False, fullRenderCallCost='NOT_MEASURED_INITIAL_COLLECTOR_TIMED_OUT',
    scope='Private cached prepared-scene encoder and render-call cost only. Animation/resource preparation bypassed after first frame. No presented-frame/whole-Player/Studio8ms or RSS qualification.',
    qualification='NOT_RUN', formalAdmission=False)
with (out / 'cost-contract.json').open('x', encoding='utf8') as stream: json.dump(contract, stream, indent=2)
print(json.dumps(dict(root=str(out), contract=str(out / 'cost-contract.json'), variant=variant)))
