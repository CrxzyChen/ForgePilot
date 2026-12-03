"""Verify receipt coverage and preserve every unrelated formal acceptance fact."""
import ast
import copy
import hashlib
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent; ROOT = HERE.parents[3]
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))
hash_cache = {}

def digest(p):
    p = str(Path(p).resolve())
    if p not in hash_cache:
        with Path(p).open('rb') as stream: hash_cache[p] = hashlib.file_digest(stream, 'sha256').hexdigest()
    return hash_cache[p]

record = read(HERE / 'record.json'); port = record['ports']['currentColorIntegratedDiagnostic']; original = record['unchangedOriginalLedgerPort']
for p, h in record['protectedHashes'].items(): assert digest(ROOT / p) == h, p
for p, h in record['beforeDocumentHashes'].items(): assert digest(HERE / Path(p).name) == h, p
for name in record['documents'][:2]:
    before, after = read(HERE / Path(name).name), read(ROOT / name)
    assert after['currentOriginalRustIgnoredExecutions'] == after['currentR16ClosingAssembly']['originalRustIgnoredExecutionSupplement'] == original
    assert after.pop('currentColorIntegratedDiagnostic') == after['currentR16ClosingAssembly'].pop('colorIntegratedDiagnostic') == port
    assert before == after, name
name = record['documents'][2]; before, after = read(HERE / Path(name).name), read(ROOT / name)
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
r16 = next(r for r in plan['rounds'] if r['code'] == 'R16'); assert r16['accepted'] == 3
assert [t['status'] for t in r16['tasks']] == ['PASSED', 'PASSED', 'PASSED', 'ACTIVE', 'PLANNED', 'PLANNED']
assert read(ROOT / 'docs/testing/R17-CONSTRUCTION-WORK-ORDER-PROPOSAL.json')['ownerApproval'] is None
assert read(ROOT / original['cacheResidencySupplement']['exactFitBudgetMeasurementProposal'])['ownerApproval'] is None
references = [v for v in port.values() if isinstance(v, dict) and 'receipt' in v]; assert len(references) == 8
for ref in references: assert digest(ROOT / ref['receipt']) == ref['receiptSha256']
audit = read(ROOT / port['integrationAudit']['receipt']); receipt = read(ROOT / port['nativeDiagnosticReceipt']['receipt'])
assert audit['status'] == 'PASS_PRIVATE_INTEGRATED_COLOR_AND_SCOPED_COST_AUDIT_ONLY'
assert receipt['status'] == 'PASS_FOURTEEN_PRIVATE_INTEGRATION_ACTORS_ONLY'
assert len(audit['cases']) == port['scopedAuditCaseCount'] == 7 and all(c['status'] == 'PASS' for c in audit['cases'])
assert not audit['failures'] and not audit['skips'] and not audit['changedInputs'] and not receipt['changedInputs']
for p, h in audit['hashes'].items(): assert digest(p) == h, p
assert audit['actors'] == receipt['actors'] and len(audit['actors']) == port['diagnosticActorCount'] == 14
for actor in audit['actors']:
    assert actor['status'] == 'PASS' and actor['exitCode'] == 0 and not actor['timedOut'] and actor['originalNativeTestExecutions'] == 0
assert len(audit['controls']) == port['exactControlImages'] == 30 and all(c['exactControl'] for c in audit['controls'])
assert port['imageNumericMeasurements'] == audit['imageNumericMeasurements'] and len(port['imageNumericMeasurements']) == 10
assert port['originalNumericPredicatePassCount'] == audit['originalNumericPredicatePassCount'] == sum(m['originalNumericPredicatePassed'] for m in audit['imageNumericMeasurements'])
assert port['measuredCostCells'] == audit['costs'] and len(audit['costs']) == port['costCells'] == 24
assert port['measuredCostComparisons'] == audit['costComparisons'] and len(audit['costComparisons']) == 12
assert port['resizeLifecycle'] == audit['resize'] and len(audit['resize']) == 4
assert port['auditedDiagnosticActorCount'] == 14 and port['preservedEarlierDiagnosticActorCount'] == 14 and port['totalCreatedDiagnosticActors'] == 28
assert port['diagnosticGpuContexts'] == audit['gpuContexts'] == 58 and port['actualColorDecodeUploads'] == audit['actualColorDecodeUploads'] == 34
assert port['warmAndMeasuredRenderFrames'] == audit['completeWarmAndMeasuredGpuTimestampFrames'] == 15840 and port['measuredRenderFrames'] == audit['measuredRenderFrames'] == 14400
for cost in audit['costs']:
    assert cost['hotResourceWorkDeltaZero'] and cost['hotColorTargetsReused'] and cost['renderEncoder']['count'] == cost['renderCall']['count'] == 600
    if cost['mode'] == 'integrated': assert cost['transfer']['count'] == 600
for pair in audit['costComparisons']:
    assert pair['colorTargetPayloadDeltaBytes'] == (19660800 if pair['width'] == 640 else 58982400)
    assert pair['staticOwnedPayloadDeltaBytes'] == 48
assert port['sourceColorAllocationMultiplier'] == audit['sourceColorAllocationMultiplier'] == 4 and port['colorTargetPayloadMultiplier'] == audit['colorTargetPayloadMultiplier'] == 4.2
assert port['sourceToOutputCpuReadbacks'] == audit['sourceToOutputCpuReadbacks'] == 0 and port['sourceToOutputCpuUploads'] == audit['sourceToOutputCpuUploads'] == 0
assert port['integratedRendererOutput'] is audit['integratedRendererOutput'] is True
assert port['originalNativeTestExecutions'] == audit['originalNativeTestExecutions'] == receipt['originalNativeTestExecutions'] == 0
assert port['productSourceChanged'] is audit['productSourceChanged'] is False and port['productCorrectionAdopted'] is audit['productCorrectionAdopted'] is False
assert port['originalLedgerNativeProcessCountsChanged'] is False and port['originalOraclesTolerancesAndBudgetsChanged'] is audit['originalOraclesTolerancesAndBudgetsChanged'] is False
assert port['preparedSceneReuseAfterFirstFrame'] is audit['preparedSceneReuseAfterFirstFrame'] is True
assert port['fullRenderCallCost'] == audit['fullRenderCallCost'] == 'NOT_MEASURED_INITIAL_COLLECTOR_TIMED_OUT'
assert port['sourceFormatCostQualified'] is False and port['defaultOriginalMorphOutcome'] == audit['defaultOriginalMorphOutcome'] == 'FAIL'
assert port['qualification'] == audit['qualification'] == port['actualPresentedFrames'] == 'NOT_RUN' and port['formalAdmission'] is audit['formalAdmission'] is False
assert port['StudioMemoryLeakRootCause'] == audit['StudioMemoryLeakRootCause'] == 'UNRESOLVED'
assert port['currentOriginalLedgerPortIdentity'] == original['identity']
failure = read(ROOT / port['preservedCompileFailure']['receipt']); assert failure['status'] == 'PRESERVED_PRE_GPU_COMPILE_FAILURE' and failure['diagnosticGpuActors'] == 0
for p, h in failure['hashes'].items(): assert digest(p) == h, p
timeout = read(ROOT / port['preservedFullRenderCallTimeout']['receipt']); assert timeout['status'] == 'PRESERVED_FULL_RENDER_CALL_COST_TIMEOUT_NOT_QUALIFICATION' and timeout['completeCostCells'] == 0 and timeout['costActor']['timedOut'] is True
for p, h in timeout['hashes'].items(): assert digest(p) == h, p
failed_receipt=read(ROOT/'artifacts/engine-functional/r16-color-integrated-renderer/prepared-rh6gdxvv/result.json')
assert len(failed_receipt['actors'])==7 and all(a['status']=='PASS' for a in failed_receipt['actors'][:6]) and failed_receipt['actors'][-1]['status']=='FAIL'
for key in ['hashes','artifactHashes']:
    for p,h in failed_receipt[key].items(): assert digest(p)==h,p
ambiguous=read(ROOT/port['preservedPreparationFailure']['receipt']);assert ambiguous['compilerActors']==ambiguous['diagnosticGpuActors']==0 and ambiguous['status']=='PRESERVED_PRECOMPILER_PREPARATION_FAILURE'
for p,h in ambiguous['hashes'].items():assert digest(p)==h,p
cadence=read(ROOT/port['preservedPrivateCadenceFailure']['receipt']);assert cadence['status']=='PRESERVED_PRIVATE_PREPARED_SCENE_CADENCE_FAILURE' and cadence['completeCostCells']==0 and cadence['costActor']['timedOut'] is False
for p,h in cadence['hashes'].items():assert digest(p)==h,p
cadence_receipt=read(ROOT/'artifacts/engine-functional/r16-color-integrated-renderer/prepared-ynw97lpq/result.json')
assert len(cadence_receipt['actors'])==7 and all(a['status']=='PASS' for a in cadence_receipt['actors'][:6]) and cadence_receipt['actors'][-1]['status']=='FAIL'
for key in ['hashes','artifactHashes']:
    for p,h in cadence_receipt[key].items():assert digest(p)==h,p
for name in ['prepare-r16-color-integrated-v5.py', 'prepare-r16-color-integrated-v3.py', 'prepare-r16-color-integrated-v4.py', 'run-r16-color-integrated-v2.py', 'check-r16-color-integrated-v2.py', 'prepare-r16-color-integrated.py', 'prepare-r16-color-integrated-v2.py', 'run-r16-color-integrated.py', 'check-r16-color-integrated.py', 'record-r16-color-integrated.py', 'verify-r16-color-integrated-record.py']:
    ast.parse((ROOT / 'scripts/engine' / name).read_text(encoding='utf8'), filename=name)
result = dict(status='PASS_RECORDED_PRIVATE_COLOR_INTEGRATION_AND_SCOPED_COST_ONLY', mirrors=27, scopedEvidenceCases=7, diagnosticActors=14,
    diagnosticGpuContexts=58, preservedEarlierDiagnosticActors=14, totalCreatedDiagnosticActors=28, exactControlImages=30, originalNumericPredicatePassCount=audit['originalNumericPredicatePassCount'],
    costCells=24, measuredRenderFrames=14400, immutablePathsVerified=len(hash_cache), originalNativeTestExecutions=0,
    originalSelected=112, originalPassed=109, originalFailed=3, currentSourceOriginalIdentities=37, formalProgress=33,
    productCorrectionAdopted=False, StudioMemoryLeakRootCause='UNRESOLVED', qualification='NOT_RUN', formalAdmission=False)
with (HERE / 'post-write-verification.json').open('x', encoding='utf8') as stream: json.dump(result, stream, indent=2)
print(json.dumps(result))
