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
    assert after.pop('currentColorCandidateOriginalBodies') == after['currentR16ClosingAssembly'].pop('colorCandidateOriginalBodies') == port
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
audit=read(ROOT/port['originalBodyAudit']['receipt']);assert audit['status']=='PASS_PRIVATE_ORIGINAL_BODY_OUTCOME_AUDIT_ONLY'
assert len(audit['cases'])==port['scopedAuditCaseCount']==5 and all(c['status']=='PASS'for c in audit['cases'])
assert not audit['changedInputs'] and not audit['failures'] and not audit['skips']
for p,h in audit['hashes'].items():assert digest(p)==h,p
assert port['originalBodyOutcomes']==audit['outcomes'] and [o['nativeStatus']for o in audit['outcomes']]==['PASS','FAIL','PASS','FAIL']
assert len(audit['actors'])==port['diagnosticActorCount']==port['candidateOriginalBodyExecutions']==4
assert audit['candidateCompleteNativePassCount']==port['candidateFullBodyPassCount']==2 and port['candidateFullBodyFailCount']==2
assert port['diagnosticGpuContexts']==audit['diagnosticGpuContexts']==28
for a in audit['actors']:assert a['exitCode'] in [0,101] and not a['timedOut'] and a['hardwareAdapterAccepted'] and a['currentProductOriginalExecution'] is False
for o in audit['outcomes']:
    if o['case']=='morph':assert o['completeOriginalBodyPassed'] and len(o['measurements'])==5 and o['gpuContexts']==13
    else:assert not o['completeOriginalBodyPassed'] and o['gpuContexts']==1 and o['measurements'][0]['differingPixels']==155 and o['measurements'][0]['maximumByteDelta']==1 and ':68:13:'in o['failureLocation'][0]
assert port['compiledPlayerTestIdentities']==audit['originalTestIdentities']==412 and port['compiledPlayerIgnoredIdentities']==audit['originalIgnoredIdentities']==110
assert port['sourceWideLexical677NotReclassifiedAsCompiled'] and port['global112OriginalSelectedLedgerPreserved']
scope=read(ROOT/port['inventoryScopeCorrection']['receipt']);assert scope['namedNativeActorsBeforeCorrection']==0 and scope['compiledTests']==412 and scope['compiledIgnored']==110
for p,h in scope['hashes'].items():assert digest(p)==h,p
failed=read(ROOT/port['preservedCompileFailure']['receipt']);assert failed['nativeTestActors']==0 and failed['status']=='PRESERVED_PRE_NATIVE_COMPILE_FAILURE'
for p,h in failed['hashes'].items():assert digest(p)==h,p
node=read(ROOT/port['nodeOutputClassification']['receipt']);assert node['candidateCrossAdapterDifferentPixels']==0 and node['glbTextureUploadCounts']=={'nvidia':0,'iris':0} and node['goldenDifferentPixels']==155 and node['maximumByteDelta']==1
for p,h in node['hashes'].items():assert digest(p)==h,p
assert port['completeNodeWarmWorkValidationAndReleaseAfterGoldenCheck']=='NOT_REACHED'
assert port['productAdoptionDecision']=='NOT_ADOPTED_GLOBAL_FLOAT16_OUTPUT_REGRESSES_NODE_GOLDEN_EQUALITY'
assert port['currentProductOriginalExecutions']==audit['currentProductOriginalExecutions']==0 and port['currentProductOriginalOutcomesChanged']is False and port['originalLedgerNativeProcessCountsChanged']is False
assert port['productSourceChanged']is port['productCorrectionAdopted']is False and port['originalOraclesTolerancesAndBudgetsChanged']is False
assert port['currentOriginalLedgerPortIdentity']==original['identity'] and port['actualPresentedFrames']==port['qualification']=='NOT_RUN' and port['formalAdmission']is False and port['StudioMemoryLeakRootCause']=='UNRESOLVED'
for name in ['prepare-r16-color-candidate-native.py','prepare-r16-color-candidate-native-v2.py','run-r16-color-candidate-native.py','run-r16-color-candidate-native-v2.py','check-r16-color-candidate-native.py','check-r16-color-candidate-native-v2.py','record-r16-color-candidate-native.py','verify-r16-color-candidate-native-record.py']:
    ast.parse((ROOT/'scripts/engine'/name).read_text(encoding='utf8'),filename=name)
result=dict(status='PASS_RECORDED_PRIVATE_COMPLETE_MORPH_AND_NODE_FAILURE_EVIDENCE_ONLY',mirrors=27,scopedEvidenceCases=5,diagnosticOriginalBodyActors=4,candidateFullBodyPassed=2,candidateFullBodyFailed=2,
    diagnosticGpuContexts=28,compiledPlayerTests=412,compiledPlayerIgnores=110,immutablePathsVerified=len(cache),currentProductOriginalExecutions=0,originalSelected=112,originalPassed=109,originalFailed=3,
    currentSourceOriginalIdentities=37,formalProgress=33,productCorrectionAdopted=False,globalFloat16OutputRejected=True,StudioMemoryLeakRootCause='UNRESOLVED',qualification='NOT_RUN',formalAdmission=False)
with(HERE/'post-write-verification.json').open('x',encoding='utf8')as f:json.dump(result,f,indent=2)
print(json.dumps(result))
