"""Verify compact candidate evidence without changing any formal/native acceptance fact."""
import ast
import copy
import hashlib
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent; ROOT = HERE.parents[3]
read = lambda p: json.loads(Path(p).read_text(encoding='utf8')); cache = {}

def digest(p):
    p = str(Path(p).resolve())
    if p not in cache:
        with Path(p).open('rb') as stream: cache[p] = hashlib.file_digest(stream, 'sha256').hexdigest()
    return cache[p]

record = read(HERE / 'record.json'); port = record['port']; original = record['unchangedOriginalLedgerPort']
for p, h in record['protectedHashes'].items(): assert digest(ROOT / p) == h, p
for p, h in record['beforeDocumentHashes'].items(): assert digest(HERE / Path(p).name) == h, p
for p in record['documents'][:2]:
    before, after = read(HERE / Path(p).name), read(ROOT / p)
    assert after['currentOriginalRustIgnoredExecutions'] == after['currentR16ClosingAssembly']['originalRustIgnoredExecutionSupplement'] == original
    assert after.pop('currentColorCompactDiagnostic') == after['currentR16ClosingAssembly'].pop('colorCompactDiagnostic') == port
    assert before == after, p
p = record['documents'][2]; before, after = read(HERE / Path(p).name), read(ROOT / p)
old = next(c for c in before['cases'] if c['id'] == 'P86-02-C3'); new = next(c for c in after['cases'] if c['id'] == 'P86-02-C3')
for key, values in record['acceptanceAppend'].items():
    assert new[key] == old.get(key, []) + values
    if key in old: new[key] = copy.deepcopy(old[key])
    else: new.pop(key)
assert before == after
mirrors = read(HERE / 'mirror-inputs.json'); assert len(mirrors) == 27
for p in mirrors: assert (ROOT / p).read_bytes() == (ROOT / 'public/engine-functional' / p).read_bytes(), p
assert original['identity'] == 'r16-current-original-rust-ignored-executions/27'
assert original['selectedOriginalIgnoredIdentityCount'] == 112 and original['passedOriginalIgnoredIdentityCount'] == 109
assert original['currentByteBoundOriginalIgnoredIdentityCount'] == 37 and original['priorSourceEpochOriginalIgnoredIdentityCount'] == 75
assert original['scopedNativeTestProcesses'] == 140 and original['scopedAuditCases'] == 156 and original['detachedFalseExecutionRejections'] == 980
assert len(original['failedOriginalIgnoredIdentities']) == 3 and original['qualification'] == 'NOT_RUN' and original['formalAdmission'] is False
assert original['physicalSecondOutput'] == 'DEFERRED_NOT_RUN' and [c['status'] for c in read(ROOT / original['originalLedger'])['cases']] == ['FAIL'] * 4
plan = read(ROOT / 'docs/design/ENGINE-FUNCTIONAL-PLAN.json'); assert plan['accepted'] == 33
r16 = next(r for r in plan['rounds'] if r['code'] == 'R16'); assert r16['accepted'] == 3 and [t['status'] for t in r16['tasks']] == ['PASSED', 'PASSED', 'PASSED', 'ACTIVE', 'PLANNED', 'PLANNED']
assert read(ROOT / 'docs/testing/R17-CONSTRUCTION-WORK-ORDER-PROPOSAL.json')['ownerApproval'] is None
assert read(ROOT / original['cacheResidencySupplement']['exactFitBudgetMeasurementProposal'])['ownerApproval'] is None
refs = [r for r in port.values() if isinstance(r, dict) and 'receipt' in r]; assert len(refs) == 7
for r in refs: assert digest(ROOT / r['receipt']) == r['receiptSha256']
image, cost = [read(ROOT / port[k]['receipt']) for k in ['captureAudit', 'costAudit']]
assert image['status'] == 'PASS_PRIVATE_COMPACT_FORMAT_MEASUREMENT_AUDIT_ONLY' and cost['status'] == 'PASS_PRIVATE_COMPACT_FORMAT_SCOPED_COST_AUDIT_ONLY'
assert len(image['cases']) + len(cost['cases']) == port['scopedAuditCaseCount'] == 11
for audit in [image, cost]:
    assert all(c['status'] == 'PASS' for c in audit['cases']) and not audit['failures'] and not audit['skips'] and not audit['changedInputs']
    for p, h in audit['hashes'].items(): assert digest(p) == h, p
    assert audit['originalNativeTestExecutions'] == 0 and audit['productSourceChanged'] is False and audit['productCorrectionAdopted'] is False
    assert audit['qualification'] == 'NOT_RUN' and audit['formalAdmission'] is False and audit['defaultOriginalMorphOutcome'] == 'FAIL'
assert len(image['actors']) + len(cost['actors']) == port['diagnosticActorCount'] == 16
for a in image['actors'] + cost['actors']: assert a['status'] == 'PASS' and a['exitCode'] == 0 and not a['timedOut'] and a['originalNativeTestExecutions'] == 0
assert port['diagnosticGpuContexts'] == image['diagnosticGpuContexts'] + cost['diagnosticGpuContexts'] == 68
assert port['capturedFrames'] == image['capturedFrames'] == 40 and port['actualGlbColorUploads'] == image['actualGlbColorUploads'] + cost['actualGlbUploads'] == 68
assert port['neutralDecodedScalarFields'] == image['neutralDecodeScalarFields'] == 8192
assert port['exactPreviousFloat32Controls'] == len(image['exactControls']) == 10 and all(c['exact'] for c in image['exactControls'])
assert port['imageNumericMeasurements'] == image['measurements'] and len(image['measurements']) == 40
assert port['variantSummaries'] == image['variantSummaries'] and all(r['originalNumericPredicatePassCount'] == r['numericPredicateTotal'] == 10 and not r['failures'] for r in image['variantSummaries'])
assert port['preferredLowerMemoryVariant'] == image['preferredLowerMemoryVariant'] == cost['selectedVariant'] == 'source16-target16'
assert port['selectedVariantOriginalNumericPredicatePassCount'] == 10 and all(r['originalMeanLimit'] == .1 and r['originalFractionLimit'] == .005 and r['originalNumericPredicatePassed'] for r in image['measurements'])
assert port['sourceColorAllocationMultiplier'] == cost['sourceColorAllocationMultiplier'] == 2 and port['colorTargetPayloadMultiplier'] == cost['colorTargetPayloadMultiplier'] == 2.2
assert port['measuredCostCells'] == cost['costs'] and len(cost['costs']) == port['costCells'] == 24
assert port['measuredCostComparisons'] == cost['comparisons'] and len(cost['comparisons']) == 12
for c in cost['comparisons']:
    assert c['colorTargetPayloadDeltaBytes'] == (7372800 if c['width'] == 640 else 22118400) and c['staticOwnedPayloadDeltaBytes'] == 16
for c in cost['costs']:
    assert c['hotResourceWorkDeltaZero'] and c['hotColorTargetsReused'] and c['renderEncoder']['count'] == c['renderCall']['count'] == 600
    if c['mode'] != 'hardware': assert c['transfer']['count'] == 600
assert port['measuredRenderFrames'] == cost['measuredRenderFrames'] == 14400 and port['completeWarmAndMeasuredFrames'] == cost['completeWarmAndMeasuredFrames'] == 15840
assert port['resizeLifecycle'] == cost['resize'] and len(cost['resize']) == 4
analysis = read(ROOT / port['comparisonAnalysis']['receipt']); assert analysis['newDiagnosticActors'] == analysis['originalNativeTestExecutions'] == 0 and analysis['qualification'] == 'NOT_RUN'
for p, h in analysis['hashes'].items(): assert digest(p) == h, p
assert port['crossAdapterMeasurements'] == analysis['crossAdapter'] and len(analysis['crossAdapter']) == 20 and len(analysis['priorAndCompactCostCohorts']) == 12
for c in analysis['priorAndCompactCostCohorts']:
    assert c['colorTargetBytesReduced'] == (12288000 if c['width'] == 640 else 36864000) and c['separateExecutionCohorts'] is True and c['performanceQualification'] is False
assert port['sourceToOutputCpuReadbacks'] == port['sourceToOutputCpuUploads'] == 0 and port['integratedRendererOutput'] is True
assert port['preparedSceneReuseAfterFirstFrame'] is True and port['fullRenderCallCost'] == 'NOT_MEASURED_INITIAL_COLLECTOR_TIMED_OUT'
assert port['originalLedgerNativeProcessCountsChanged'] is False and port['originalNativeTestExecutions'] == 0 and port['productSourceChanged'] is port['productCorrectionAdopted'] is False
assert port['originalOraclesTolerancesAndBudgetsChanged'] is False and port['currentOriginalLedgerPortIdentity'] == original['identity']
assert port['actualPresentedFrames'] == port['qualification'] == 'NOT_RUN' and port['sourceFormatCostQualified'] is False and port['formalAdmission'] is False and port['StudioMemoryLeakRootCause'] == 'UNRESOLVED'
for name in ['prepare-r16-color-compact.py', 'run-r16-color-compact.py', 'check-r16-color-compact.py', 'prepare-r16-color-compact-cost.py', 'run-r16-color-compact-cost.py', 'check-r16-color-compact-cost.py', 'analyze-r16-color-compact-comparison.py', 'record-r16-color-compact.py', 'verify-r16-color-compact-record.py']:
    ast.parse((ROOT / 'scripts/engine' / name).read_text(encoding='utf8'), filename=name)
result = dict(status='PASS_RECORDED_PRIVATE_LOWER_MEMORY_COLOR_CANDIDATE_ONLY', mirrors=27, scopedEvidenceCases=11, diagnosticActors=16,
    diagnosticGpuContexts=68, capturedFrames=40, imageNumericPredicatePassCount=40, selectedCandidateImagePredicatePassCount=10, exactPreviousFloat32Controls=10,
    costCells=24, measuredRenderFrames=14400, sourceColorAllocationMultiplier=2, colorTargetPayloadMultiplier=2.2, immutablePathsVerified=len(cache),
    originalNativeTestExecutions=0, originalSelected=112, originalPassed=109, originalFailed=3, currentSourceOriginalIdentities=37, formalProgress=33,
    productCorrectionAdopted=False, StudioMemoryLeakRootCause='UNRESOLVED', qualification='NOT_RUN', formalAdmission=False)
with (HERE / 'post-write-verification.json').open('x', encoding='utf8') as stream: json.dump(result, stream, indent=2)
print(json.dumps(result))
