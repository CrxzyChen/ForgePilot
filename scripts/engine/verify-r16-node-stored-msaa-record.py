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
    assert after.pop('currentNodeStoredMsaaDiagnostic') == after['currentR16ClosingAssembly'].pop('nodeStoredMsaaDiagnostic') == port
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
refs = [r for r in port.values() if isinstance(r, dict) and 'receipt' in r]; assert len(refs) == 5
for r in refs: assert digest(ROOT / r['receipt']) == r['receiptSha256']


scene_audits=[]
for key,identity in [('actualVulkanSceneAudit','r16-actual-native-node-stored-msaa-audit/1'),('actualDx12SceneAudit','r16-actual-native-node-dx12-stored-msaa-audit/1')]:
 a=read(ROOT/port[key]['receipt']);assert a['identity']==identity and a['status']=='PASS_ACTUAL_NATIVE_STORED_SAMPLE_OUTCOME_AUDIT_ONLY'
 assert len(a['cases'])==5 and all(c['status']=='PASS'for c in a['cases']) and not a['failures'] and not a['skips'] and not a['changedInputs']
 for p,h in a['hashes'].items():assert digest(p)==h,p
 assert [r['nativeStatus']for r in a['outcomes']]==['FAIL','PASS'] and len(a['actors'])==2 and a['diagnosticGpuContexts']==4
 assert a['actualFirstNativeSceneStoredSampleReadbacks']==2 and a['storedRgbaSamples']==7372800 and a['storedSampleBytes']==29491200
 assert a['crossAdapterStoredSampleDifferentBytes']==0 and a['crossAdapterResolvedDifferentPixels']==294 and a['actualFirstNodeResolveStageDifferenceIsolated']
 assert a['outcomes'][0]['nativeGoldenDifferentPixels']==294 and a['outcomes'][1]['nativeGoldenDifferentPixels']==0
 for r in a['outcomes']:assert r['previousOriginalFirstCaseControlDifferentPixels']==r['unknownStoredColorPixels']==0 and r['storedSamplesBytes']==14745600
 assert a['currentProductOriginalExecutions']==0 and a['productSourceChanged']is False and a['productCorrectionAdopted']is False
 assert a['originalTestIdentities']==412 and a['originalIgnoredIdentities']==110 and a['driverDefectClaim']is False
 scene_audits.append(a)
assert all(r['neutralResolveTablePredictionDifferentPixels']==0 for r in scene_audits[0]['outcomes'])
assert all(r['neutralVulkanResolveTablePredictionDifferentPixels']==0 for r in scene_audits[1]['outcomes'])
assert scene_audits[1]['selectedBackend']=='Dx12'and all(r['storedSamplesComparedWithVulkanDifferentBytes']==r['resolvedImageComparedWithVulkanDifferentPixels']==0 for r in scene_audits[1]['backendComparisonsWithActualVulkan'])
deterministic=read(ROOT/port['deterministicResolveCandidateAudit']['receipt']);assert deterministic['status']=='PASS_PRIVATE_ORIGINAL_BODY_OUTCOME_AUDIT_ONLY'
source_only=read(ROOT/port['sourceOnlyHalfNativeOutputAudit']['receipt']);assert source_only['status']=='PASS_PRIVATE_ORIGINAL_BODY_OUTCOME_AUDIT_ONLY'
for a in [deterministic,source_only]:
 for p,h in a['hashes'].items():assert digest(p)==h,p
 assert len(a['cases'])==5 and all(c['status']=='PASS'for c in a['cases']) and not a['failures'] and not a['skips'] and not a['changedInputs']
 assert a['currentProductOriginalExecutions']==0 and a['productSourceChanged']is False and a['productCorrectionAdopted']is False and a['originalOraclesTolerancesAndBudgetsChanged']is False
assert [r['nativeStatus']for r in deterministic['outcomes']]==['PASS','FAIL','PASS','FAIL']and deterministic['diagnosticGpuContexts']==28
assert all(r['measurements'][0]['differingPixels']==155 for r in deterministic['outcomes']if r['case']=='node')
assert [r['nativeStatus']for r in source_only['outcomes']]==['PASS','FAIL']and source_only['diagnosticGpuContexts']==25
assert source_only['outcomes'][0]['measurements'][3]['mean']==0.0996923828125
assert source_only['outcomes'][1]['measurements'][3]['mean']==0.10103190104166666
assert len(source_only['outcomes'][1]['measurements'])==4 and ':537:17:'in source_only['outcomes'][1]['failureLocation'][0]
screen=read(ROOT/port['predeclaredAnalyticPrecisionScreen']['receipt']);assert screen['status']=='ALL37_PREDECLARED_ANALYTICAL_HYPOTHESES_RECORDED'
assert len(screen['variants'])==37 and all(r['comparisons']['iris']['differingCells']>0 for r in screen['variants'])and screen['nativeActors']==0
for p,h in screen['hashes'].items():assert digest(p)==h,p
assert screen['actualDriverDecodePrecisionProven']is False and screen['actualGpuHypothesisImplementations']=='NOT_RUN'
assert screen['rankedByIris'][0]['differingCells']==165 and screen['productCorrectionAdopted']is False
assert port['scopedAuditCaseCount']==20 and port['newPrivateOriginalBodyActors']==10 and port['nativeBodyPassCount']==port['nativeBodyFailCount']==5
assert port['diagnosticGpuContexts']==61 and port['actualStoredSceneSampleReadbacks']==4 and port['actualStoredRgbaSamples']==14745600 and port['storedSampleBytes']==58982400
assert port['currentProductOriginalExecutions']==0 and port['currentProductOriginalOutcomesChanged']is False and port['originalLedgerNativeProcessCountsChanged']is False
assert port['productSourceChanged']is port['productCorrectionAdopted']is False and port['originalOraclesTolerancesAndBudgetsChanged']is False
assert port['currentOriginalLedgerPortIdentity']==original['identity']and port['qualification']==port['actualPresentedFrames']=='NOT_RUN'and port['formalAdmission']is False and port['StudioMemoryLeakRootCause']=='UNRESOLVED'
for n in ['prepare-r16-node-stored-msaa.py','run-r16-node-stored-msaa.py','check-r16-node-stored-msaa.py','prepare-r16-node-dx12-stored-msaa.py','run-r16-node-dx12-stored-msaa.py','check-r16-node-dx12-stored-msaa.py','analyze-r16-resolve-precision-screen.py','prepare-r16-color-deterministic-resolve.py','run-r16-color-deterministic-resolve.py','check-r16-color-deterministic-resolve.py','prepare-r16-color-source16-native.py','run-r16-color-source16-native.py','check-r16-color-source16-native.py','record-r16-node-stored-msaa.py','verify-r16-node-stored-msaa-record.py']:
 ast.parse((ROOT/'scripts/engine'/n).read_text(encoding='utf8'),filename=n)
result=dict(status='PASS_RECORDED_ACTUAL_NODE_MSAA_RESOLVE_GPU_DIFFERENCE_AND_REJECTED_CANDIDATES_ONLY',mirrors=27,scopedEvidenceCases=20,newPrivateOriginalBodyActors=10,nativeBodyPassed=5,nativeBodyFailed=5,
 diagnosticGpuContexts=61,actualFirstSceneSampleReadbacks=4,actualStoredRgbaSamples=14745600,storedSampleBytes=58982400,actualStoredSamplesEqualAcrossGpus=True,resolvedDifferentPixels=294,
 currentVulkanDx12SceneBytesEqualWithinGpu=True,actualFirstNodeResolveStageDifferenceIsolated=True,rejectedAnalyticPrecisionHypotheses=37,
 immutablePathsVerified=len(cache),currentProductOriginalExecutions=0,originalSelected=112,originalPassed=109,originalFailed=3,currentSourceOriginalIdentities=37,formalProgress=33,
 productCorrectionAdopted=False,StudioMemoryLeakRootCause='UNRESOLVED',qualification='NOT_RUN',formalAdmission=False)
with(HERE/'post-write-verification.json').open('x',encoding='utf8')as f:json.dump(result,f,indent=2)
print(json.dumps(result))
