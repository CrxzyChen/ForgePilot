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
    assert after.pop('currentColorResolveOrderDiagnostic') == after['currentR16ClosingAssembly'].pop('colorResolveOrderDiagnostic') == port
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

audits=[]
for key in ['targetPrecisionOriginalBodyAudit','sampleQuantizationOriginalBodyAudit']:
 a=read(ROOT/port[key]['receipt']);assert a['status']=='PASS_PRIVATE_ORIGINAL_BODY_OUTCOME_AUDIT_ONLY'
 assert len(a['cases'])==5 and all(c['status']=='PASS'for c in a['cases']) and not a['failures'] and not a['skips'] and not a['changedInputs']
 for p,h in a['hashes'].items():assert digest(p)==h,p
 assert [o['nativeStatus']for o in a['outcomes']]==['PASS','FAIL','PASS','FAIL'] and len(a['actors'])==4 and a['diagnosticGpuContexts']==28
 assert a['currentProductOriginalExecutions']==0 and a['productSourceChanged']is False and a['productCorrectionAdopted']is False
 for o in a['outcomes']:
  if o['case']=='morph':assert o['completeOriginalBodyPassed'] and len(o['measurements'])==5 and o['gpuContexts']==13
  else:assert not o['completeOriginalBodyPassed'] and o['gpuContexts']==1 and ':68:13:'in o['failureLocation'][0]
 assert a['originalTestIdentities']==412 and a['originalIgnoredIdentities']==110 and not a['originalOraclesTolerancesAndBudgetsChanged']
 audits.append(a)
assert all(o['measurements'][0]['differingPixels']==155 for o in audits[0]['outcomes']if o['case']=='node')
assert all(o['measurements'][0]['differingPixels']==176 for o in audits[1]['outcomes']if o['case']=='node')
neutral=read(ROOT/port['neutralResolveAudit']['receipt']);assert neutral['status']=='PASS_EXACT_NEUTRAL_VARIED_SAMPLE_CAPTURE_AUDIT_ONLY'
assert len(neutral['cases'])==5 and all(c['status']=='PASS'for c in neutral['cases']) and not neutral['failures'] and not neutral['skips'] and not neutral['changedInputs']
for p,h in neutral['hashes'].items():assert digest(p)==h,p
assert len(neutral['actors'])==2 and all(a['status']=='PASS'and a['exitCode']==0 and not a['timedOut']for a in neutral['actors'])
assert neutral['neutralCells']==1285 and neutral['storedSamplesPerFormat']==5140 and neutral['floatFieldsPerActor']==82240
assert neutral['neutralFixedFunctionResolveStageDifferenceIsolated'] and neutral['storedSrgbSamplesIdenticalAcrossAdapters']
assert neutral['crossAdapterStoredSamples']['bgra8unorm-srgb']['differingBytes']==0 and neutral['crossAdapterResolved']['bgra8unorm-srgb']['differingSamples']==298
assert all(r['storedEncodedIntegerInputsExact']for r in neutral['encodedIntegerSampleProofs'])
assert neutral['originalNativeTestExecutions']==0 and neutral['productSourceChanged']is False and neutral['productCorrectionAdopted']is False
comparison=read(ROOT/port['targetPrecisionComparison']['receipt']);assert comparison['status']=='OUTPUT_PRECISION16TO32_DOES_NOT_CHANGE_FIRST_NODE_CASE'
assert all(r['target32ComparedWithTarget16']['differingPixels']==0 and r['target32ComparedWithOriginalGolden']['differingPixels']==155 for r in comparison['rows'])
arithmetic=read(ROOT/port['quantizationPrediction']['receipt']);assert arithmetic['status']=='CANONICAL_FINAL_SAMPLE_QUANTIZATION_PREDICTION_DOES_NOT_MATCH_COMPLETE_ORIGINAL_GOLDEN'
assert arithmetic['preservedInitialPredictionFailure']['actualCompleteMatch']is False and arithmetic['newNativeActors']==0
correspondence=read(ROOT/port['originalNodeCorrespondence']['receipt']);assert correspondence['status']=='ALL_FIRST_CASE_PIXEL_DELTAS_REPRODUCED_BY_INDEPENDENT_NEUTRAL_RESOLVE_TABLE'
assert correspondence['reconstructedOriginalNvidiaDifferentPixels']==0 and correspondence['originalNvidiaVersusIrisDifferentPixels']==294 and correspondence['maximumByteDelta']==1
assert correspondence['actualOriginalNodeMsaaSamplesReadBack']is False and correspondence['nativeGpuActorsAdded']==0 and correspondence['actualIrisOriginalCaseEqualsOriginalGolden']
assert correspondence['quantizeBeforeResolveCandidateDifferentPixels']==176 and correspondence['candidateNodeCrossAdapterDifferentPixels']==0
for data in [comparison,arithmetic,correspondence]:
 for p,h in data['hashes'].items():assert digest(p)==h,p
spec=read(ROOT/port['primarySpecificationContext']['receipt']);assert spec['deviceMaintenance10Availability']=='NOT_RUN'and spec['driverDefectClaim']is False
assert len(spec['sources'])==2
assert port['scopedAuditCaseCount']==15 and port['newDiagnosticActorCount']==10 and port['candidateOriginalBodyExecutions']==8 and port['candidateFullBodyPassCount']==port['candidateFullBodyFailCount']==4
assert port['diagnosticGpuContexts']==58 and port['neutralStoredSamplesAcrossEightFormats']==41120 and port['storedSampleF32Fields']==164480
assert port['currentProductOriginalExecutions']==0 and port['currentProductOriginalOutcomesChanged']is False and port['originalLedgerNativeProcessCountsChanged']is False
assert port['productSourceChanged']is port['productCorrectionAdopted']is False and port['originalOraclesTolerancesAndBudgetsChanged']is False
assert port['currentOriginalLedgerPortIdentity']==original['identity'] and port['actualPresentedFrames']==port['qualification']=='NOT_RUN'and port['formalAdmission']is False and port['StudioMemoryLeakRootCause']=='UNRESOLVED'
for name in ['prepare-r16-color-candidate-target32.py','run-r16-color-candidate-target32.py','check-r16-color-candidate-target32.py','private-color-msaa-quantization.rs','prepare-r16-color-msaa-quantization.py','run-r16-color-msaa-quantization.py','check-r16-color-msaa-quantization.py','capture-r16-gpu-msaa-resolve-format.py','check-r16-gpu-msaa-resolve-format.py','analyze-r16-node-msaa-resolve-correspondence.py','record-r16-color-resolve-order.py','verify-r16-color-resolve-order-record.py']:
 if name.endswith('.py'):ast.parse((ROOT/'scripts/engine'/name).read_text(encoding='utf8'),filename=name)
result=dict(status='PASS_RECORDED_NEUTRAL_RESOLVE_STAGE_DIFFERENCE_AND_PRESERVED_NODE_FAILURES_ONLY',mirrors=27,scopedEvidenceCases=15,newDiagnosticActors=10,candidateOriginalBodyExecutions=8,candidateFullBodyPassed=4,candidateFullBodyFailed=4,
 diagnosticGpuContexts=58,neutralCells=1285,storedSampleF32Fields=164480,neutralStoredSrgbSamplesIdentical=True,neutralSrgbResolveDifferentCells=298,originalNodeFirstCaseDifferentPixelsReproduced=294,
 actualOriginalSceneMsaaSampleReadback=False,immutablePathsVerified=len(cache),currentProductOriginalExecutions=0,originalSelected=112,originalPassed=109,originalFailed=3,currentSourceOriginalIdentities=37,formalProgress=33,
 productCorrectionAdopted=False,StudioMemoryLeakRootCause='UNRESOLVED',qualification='NOT_RUN',formalAdmission=False)
with(HERE/'post-write-verification.json').open('x',encoding='utf8')as f:json.dump(result,f,indent=2)
print(json.dumps(result))
