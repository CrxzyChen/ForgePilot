"""Verify controlled-format diagnostic receipts and unchanged acceptance facts."""
import ast
import copy
import hashlib
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))
hash_cache = {}


def digest(p):
    p = str(Path(p).resolve())
    if p not in hash_cache:
        with Path(p).open('rb') as stream: hash_cache[p] = hashlib.file_digest(stream, 'sha256').hexdigest()
    return hash_cache[p]


record = read(HERE / 'record.json'); ports = record['ports']; original = record['unchangedOriginalLedgerPort']
for p, h in record['protectedHashes'].items(): assert digest(ROOT / p) == h, p
for p, h in record['beforeDocumentHashes'].items(): assert digest(HERE / Path(p).name) == h, p
for name in record['documents'][:2]:
    before, after = read(HERE / Path(name).name), read(ROOT / name)
    assert after['currentOriginalRustIgnoredExecutions'] == after['currentR16ClosingAssembly']['originalRustIgnoredExecutionSupplement'] == original
    for key, value in ports.items():
        mirror_key = {'currentColorSourceOutputDiagnostic': 'colorSourceOutputDiagnostic'}[key]
        assert after.pop(key) == after['currentR16ClosingAssembly'].pop(mirror_key) == value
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
assert original['physicalSecondOutput'] == 'DEFERRED_NOT_RUN'
assert [c['status'] for c in read(ROOT / original['originalLedger'])['cases']] == ['FAIL'] * 4
plan = read(ROOT / 'docs/design/ENGINE-FUNCTIONAL-PLAN.json'); assert plan['accepted'] == 33
r16 = next(r for r in plan['rounds'] if r['code'] == 'R16'); assert r16['accepted'] == 3
assert [t['status'] for t in r16['tasks']] == ['PASSED', 'PASSED', 'PASSED', 'ACTIVE', 'PLANNED', 'PLANNED']
assert read(ROOT / 'docs/testing/R17-CONSTRUCTION-WORK-ORDER-PROPOSAL.json')['ownerApproval'] is None
assert read(ROOT / original['cacheResidencySupplement']['exactFitBudgetMeasurementProposal'])['ownerApproval'] is None
port = ports['currentColorSourceOutputDiagnostic']
references = {key: value for key, value in port.items() if isinstance(value, dict) and 'receipt' in value}
assert len(references) == 10
for r in references.values(): assert digest(ROOT / r['receipt']) == r['receiptSha256']
ia, aa, oa = [read(ROOT / port[key]['receipt']) for key in ['inactiveHookAudit', 'activeSourceDecodeAudit', 'gpuOutputTransferAudit']]
assert ia['status'] == 'PASS_PRIVATE_INACTIVE_COLOR_DECODE_HOOK_CLASSIFICATION_ONLY'
assert aa['status'] == 'PASS_PRIVATE_CPU_DECODE_ALTERNATIVE_MEASUREMENT_AUDIT_ONLY'
assert oa['status'] == 'PASS_EXPLICIT_GPU_TRANSFER_MEASUREMENT_AUDIT_ONLY'
assert sum(len(a['cases']) for a in [ia, aa, oa]) == port['scopedAuditCaseCount'] == 19
for a in [ia, aa, oa]:
    assert not a['failures'] and not a['skips'] and not a['changedInputs'] and all(c['status'] == 'PASS' for c in a['cases'])
    for p, h in a['hashes'].items(): assert digest(p) == h, p
    assert a['originalNativeTestExecutions'] == 0 and a['productCorrectionAdopted'] is False and a['originalOraclesTolerancesAndBudgetsChanged'] is False
assert ia['colorDecodeAppliedToOriginalMesh'] is False and aa['colorDecodeAppliedToOriginalMesh'] is True and aa['actualModifiedGlbColorUploads'] == 20
assert port['unchangedHardwareControlPairs'] == len(ia['hardwareModeControlPairs']) + len(aa['hardwareModeControlPairs']) == 40
assert port['activeSourceImageNumericMeasurements'] == aa['imageNumericMeasurements'] and port['activeSourceCrossAdapterMeasurements'] == aa['crossAdapterMeasurements']
assert port['sourceOnlyNvidiaSmileMean'] == 0.09971923828125 and port['sourceOnlyIrisSmileMean'] == 0.10060709635416666
cpu = [r for r in aa['imageNumericMeasurements'] if r['decode'] == 'cpu-float32']
assert [r['name'] for r in cpu if not r['originalImageNumericPredicatePassed']] == ['expression-smile']
assert next(r for r in cpu if not r['originalImageNumericPredicatePassed'])['gpu'] == 'iris'
assert port['sourceColorAllocationMultiplier'] == aa['colorSourceAllocationMultiplier'] == 4 and port['privateActualSourceAdmissionAndResidencyChargeVerified'] is True
proof = aa['sourceUploadExecutionProof']; assert len(proof) == 8
assert sum(len(p['cpuDecodes']) for p in proof) == port['activeModifiedGlbColorUploads'] == 20
for p in proof:
    if p['decode'] == 'cpu-float32': assert len(p['cpuDecodes']) == 5 and all(r['sourceFormat'] == 'Rgba32Float' and r['uploadedBytes'] == 64 for r in p['sourceUploads'])
    else: assert not p['cpuDecodes'] and all(r['sourceFormat'] == 'Rgba8UnormSrgb' and r['uploadedBytes'] == 16 for r in p['sourceUploads'])
assert port['gpuOutputTransferImageNumericMeasurements'] == oa['imageNumericMeasurements'] and port['gpuOutputTransferCrossAdapter'] == oa['crossAdapter']
assert port['gpuOutputTransferOriginalNumericPredicatePassCount'] == oa['originalNumericPredicatePassCount']
analysis = read(ROOT / port['analyticalOutputReference']['receipt'])
assert analysis['status'] == 'MEASURED_ANALYTICAL_TRANSFER_OF_EXISTING_FLOAT_READBACKS_ONLY'
for p, h in analysis['hashes'].items(): assert digest(p) == h, p
assert analysis['newGpuActors'] == 0 and analysis['productOutput'] is False and analysis['originalNativeTestExecutions'] == 0
assert port['analyticalOutputReferenceMeasurements'] == analysis['originalNumericPredicateMeasurements'] and len(analysis['originalNumericPredicateMeasurements']) == 10
assert all(r['originalNumericPredicatePassed'] and r['productOutput'] is False for r in analysis['originalNumericPredicateMeasurements'])
classification = read(ROOT / port['inactiveHookClassification']['receipt'])
assert classification['status'] == 'PRESERVED_INACTIVE_ALTERNATIVE_NOT_PRODUCT_FIX_EVIDENCE'
for key in ['receipt', 'independentAuditor', 'originalAuditor']: assert digest(classification[key]) == classification[key + 'Sha256']
scope = read(ROOT / port['activeAuditScopeCorrection']['receipt']); assert scope['status'] == 'FROZEN_BEFORE_GPU_EXECUTION'
for key in ['priorAuditor', 'selectedAuditor', 'captureContract']: assert digest(scope[key]) == scope[key + 'Sha256']
assert digest(scope['sourceBinding']) == scope['sourceSha256']
assert scope['selectedAuditor'].endswith('check-r16-morph-cpu-texture-decode-v4.py')
assert port['originalNativeTestExecutions'] == 0 and port['originalLedgerNativeProcessCountsChanged'] is False
assert port['productSourceChanged'] is False and port['productCorrectionAdopted'] is False and port['sourceAdmissionChanged'] is False
assert port['originalOraclesTolerancesAndBudgetsChanged'] is False and port['integratedRendererOutput'] is False
assert port['sourceFormatCostQualified'] is False and port['outputTransferCostQualified'] is False
assert port['alternativeFloatAttachmentPerSampleStorageAndResolveChanged'] is True and oa['integratedRendererOutput'] is False
assert port['qualification'] == port['actualPresentedFrames'] == 'NOT_RUN' and port['formalAdmission'] is False
assert port['defaultOriginalMorphOutcome'] == aa['defaultOriginalMorphOutcome'] == oa['defaultOriginalMorphOutcome'] == 'FAIL'
assert port['originalNvidiaJawNativeAssertion'] == 'NOT_REACHED' and port['StudioMemoryLeakRootCause'] == 'UNRESOLVED'
assert port['currentOriginalLedgerPortIdentity'] == original['identity']
assert sum(len(a['actors']) for a in [ia, aa, oa]) == port['diagnosticActorCount'] == 18
for a in ia['actors'] + aa['actors'] + oa['actors']: assert a['status'] == 'PASS' and a['exitCode'] == 0 and not a['timedOut']
scripts = ['prepare-r16-morph-cpu-texture-decode.py', 'prepare-r16-morph-cpu-texture-decode-v2.py',
    'run-r16-morph-cpu-texture-decode.py', 'check-r16-morph-cpu-texture-decode.py', 'check-r16-morph-cpu-texture-decode-v2.py',
    'check-r16-morph-cpu-texture-decode-v3.py', 'check-r16-morph-cpu-texture-decode-v4.py', 'analyze-r16-source-decode-output-reference.py',
    'capture-r16-gpu-output-transfer.py', 'check-r16-gpu-output-transfer.py', 'record-r16-color-source-output-diagnostics.py', 'verify-r16-color-source-output-record.py']
for p in scripts: ast.parse((ROOT / 'scripts/engine' / p).read_text(encoding='utf8'), filename=p)
result = dict(status='PASS_RECORDED_COLOR_SOURCE_AND_OUTPUT_DIAGNOSTICS_ONLY', mirrors=27,
    scopedEvidenceCases=19, diagnosticActors=18, originalNativeTestExecutions=0, immutablePathsVerified=len(hash_cache),
    unchangedHardwareControlPairs=40, activeModifiedGlbColorUploads=20, gpuOutputTransferImagePredicatePassCount=oa['originalNumericPredicatePassCount'],
    inactiveHookPreserved=True, sourceOnlyCorrectionNotAdopted=True, colorSourceAllocationMultiplier=4,
    integratedRendererOutput=False, originalSelected=112, originalPassed=109, originalFailed=3, currentSourceOriginalIdentities=37,
    formalProgress=33, productCorrectionAdopted=False, StudioMemoryLeakRootCause='UNRESOLVED', qualification='NOT_RUN', formalAdmission=False)
with (HERE / 'post-write-verification.json').open('x', encoding='utf8') as stream: json.dump(result, stream, indent=2)
print(json.dumps(result))
