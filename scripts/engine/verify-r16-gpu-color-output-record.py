"""Check output-stage evidence and exact preservation of the original acceptance state."""
import ast
import copy
import hashlib
import json
from pathlib import Path
import struct

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))


def digest(p):
    with Path(p).open('rb') as stream: return hashlib.file_digest(stream, 'sha256').hexdigest()


record = read(HERE / 'record.json'); port = record['port']; original = record['unchangedOriginalLedgerPort']
for p, h in record['protectedHashes'].items(): assert digest(ROOT / p) == h, p
for p, h in record['beforeDocumentHashes'].items(): assert digest(HERE / Path(p).name) == h, p
for name in record['documents'][:2]:
    before, after = read(HERE / Path(name).name), read(ROOT / name)
    assert after['currentOriginalRustIgnoredExecutions'] == after['currentR16ClosingAssembly']['originalRustIgnoredExecutionSupplement'] == original
    assert after.pop('currentGpuColorOutputDiagnostic') == after['currentR16ClosingAssembly'].pop('gpuColorOutputDiagnostic') == port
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
for key in ['receipt', 'analysis', 'captureContract', 'preservedCompileFailure']: assert digest(ROOT / port[key]) == port[key + 'Sha256']
audit = read(ROOT / port['receipt']); analysis = read(ROOT / port['analysis']); policy = read(ROOT / port['captureContract'])
assert audit['status'] == 'PASS_EXACT_NEUTRAL_OUTPUT_CAPTURE_AUDIT_ONLY' and not audit['failures'] and not audit['skips'] and not audit['changedInputs']
assert len(audit['cases']) == port['scopedAuditCaseCount'] == 5 and all(c['status'] == 'PASS' for c in audit['cases'])
for p, h in audit['hashes'].items(): assert digest(p) == h, p
for p, h in analysis['engineSourceBindings'].items(): assert digest(p) == h, p
assert port['colors'] == 2045 and port['probeSampleCount'] == 1 and port['ordinaryEngineSampleCount'] == 4
assert port['floatFragmentOutputEqualsInputOnBothAdapters'] is True and port['outputStageDifferenceObserved'] is True
assert port['originalNativeTestExecutions'] == 0 and port['originalLedgerNativeProcessCountsChanged'] is False
assert port['productRebuilt'] is False and port['sourceAdmissionChanged'] is False and port['originalOraclesTolerancesAndBudgetsChanged'] is False
assert port['productCorrectionAdopted'] is False and port['actualEngineSceneContribution'] == 'NOT_MEASURED'
assert port['actualEngineSceneColorStageCause'] == 'NOT_PROVEN' and port['otherVertexFragmentTextureMsaaDifferences'] == 'NOT_ISOLATED'
assert port['StudioMemoryLeakRootCause'] == 'UNRESOLVED' and port['actualPresentedFrames'] == port['performanceQualification'] == port['qualification'] == 'NOT_RUN'
assert port['formalAdmission'] is False and port['allRawReadbacksComplete'] is True and port['diagnosticActorCount'] == 2
assert port['crossAdapter']['rgba32float']['differingBytes'] == 0
assert port['crossAdapter']['rgba8unorm']['differingBytes'] == 213 and port['crossAdapter']['rgba8unorm']['differingSamples'] == 145
for f in ['rgba8unorm-srgb', 'bgra8unorm-srgb']:
    assert port['crossAdapter'][f]['differingBytes'] == 1440 and port['crossAdapter'][f]['differingSamples'] == 616 and port['crossAdapter'][f]['maximumByteDelta'] == 1
assert all(c['differingBytes'] == 0 for c in port['rgbaBgraFormatAliasComparisons'].values())
assert port['groupBreakdown'] == analysis['groups'] and analysis['engineFacts']['ordinarySampleCount'] == 4
assert port['groupBreakdown']['bgra8unorm-srgb']['encoded-integer'] == dict(samples=256, differingSamples=0, differingChannels=0)
assert port['actors'] == audit['actors'] and len(port['actors']) == 2 and all(a['status'] == 'PASS' and a['exitCode'] == 0 for a in port['actors'])
assert digest(policy['executable']) == policy['executableSha256']
for a, selected in zip(port['actors'], policy['actors']):
    folder = Path(selected['folder']); assert read(folder / 'outcome.json') == a
    assert read(folder / 'started.json') == dict(pid=a['pid'], command=selected['command'])
    assert a['command'] == selected['command'] and a['selectedEnvironment'] == selected['environment']
    assert selected['expectedAdapter'] in a['actualReport']['adapter'] and 'backend: Vulkan' in a['actualReport']['adapter']
    assert len(a['actualReport']['formats']) == 4
failure = read(ROOT / port['preservedCompileFailure'])
assert failure['compilerExitCode'] == 1 and failure['nativeGpuActors'] == failure['originalTestExecutions'] == 0
assert failure['productChanged'] is False and failure['originalOraclesTolerancesAndBudgetsChanged'] is False
for p, h in failure['artifactHashes'].items(): assert digest(p) == h, p
assert digest(failure['originalImmutableProbeSnapshot']) == failure['originalImmutableProbeSha256']
old_policy = read(Path(failure['originalImmutableProbeSnapshot']).parent / 'precompile-contract.json'); alias_count = 0
for p, h in old_policy['inputs'].items():
    if p == failure['originalMutableProbeSource'] and h == failure['originalImmutableProbeSha256']:
        assert digest(failure['originalImmutableProbeSnapshot']) == h; alias_count += 1
    else: assert digest(p) == h, p
assert alias_count == 1
scripts = ['capture-r16-gpu-color-output.py', 'check-r16-gpu-color-output.py', 'record-r16-gpu-color-output.py', 'verify-r16-gpu-color-output-record.py']
for p in scripts: ast.parse((ROOT / 'scripts/engine' / p).read_text(encoding='utf8'), filename=p)
result = dict(status='PASS_RECORDED_OUTPUT_STAGE_DIAGNOSTIC_ONLY', mirrors=27, scopedEvidenceCases=5,
    immutableInputBindings=len(audit['hashes']), diagnosticGpuActors=2, originalNativeTestExecutions=0,
    standaloneCompilerFailurePreserved=True, explicitPriorProbeSourceAliases=1, all2045FloatOutputsBitExact=True,
    ordinaryUnormDifferentSamples=145, srgbDifferentSamples=616, maximumEightBitChannelDelta=1,
    selectedOriginalLedgerIdentities=112, selectedPassed=109, selectedFailed=3, currentSourceOriginalIdentities=37,
    formalProgress=33, actualEngineSceneContribution='NOT_MEASURED', productCorrectionAdopted=False,
    StudioMemoryLeakRootCause='UNRESOLVED', R17OwnerApproval=None, exactFitBudgetOwnerApproval=None,
    qualification='NOT_RUN', formalAdmission=False)
with (HERE / 'post-write-verification.json').open('x', encoding='utf8') as stream: json.dump(result, stream, indent=2)
print(json.dumps(result))
