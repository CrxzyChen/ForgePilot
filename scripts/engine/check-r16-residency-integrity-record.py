"""Verify supplemental evidence recording without promoting any frozen gate."""
import ast
import copy
import hashlib
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[2]
HERE = Path(sys.argv[1]).resolve()


def read(path):
    return json.loads(Path(path).read_text(encoding='utf8'))


def digest(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


record = read(HERE / 'record.json')
port = record['port']
for path, expected in record['protectedHashes'].items():
    assert digest(ROOT / path) == expected, path
for path, expected in record['beforeDocumentHashes'].items():
    assert digest(HERE / Path(path).name) == expected
mirrors = read(HERE / 'mirror-inputs.json')
assert len(mirrors) == len(set(mirrors)) == 27
for path in mirrors:
    assert (ROOT / path).read_bytes() == (ROOT / 'public/engine-functional' / path).read_bytes(), path
for path in record['documents'][:2]:
    old, new = read(HERE / Path(path).name), read(ROOT / path)
    assert new['currentOriginalRustIgnoredExecutions'] == port
    assert new['currentR16ClosingAssembly']['originalRustIgnoredExecutionSupplement'] == port
    for d in (old, new):
        d.pop('currentOriginalRustIgnoredExecutions')
        d['currentR16ClosingAssembly'].pop('originalRustIgnoredExecutionSupplement')
    assert old == new, path
path = record['documents'][2]
old, new = read(HERE / Path(path).name), read(ROOT / path)
before = next(c for c in old['cases'] if c['id'] == 'P86-02-C3')
after = next(c for c in new['cases'] if c['id'] == 'P86-02-C3')
for key in ('gaps', 'evidencePointers', 'diagnosticPointers'):
    prior = before.get(key, [])
    assert after[key] == prior + record['acceptanceAppend'][key]
    if key in before:
        after[key] = copy.deepcopy(before[key])
    else:
        after.pop(key)
assert old == new
plan = read(ROOT / 'docs/design/ENGINE-FUNCTIONAL-PLAN.json')
assert plan['accepted'] == sum(t['status'] == 'PASSED' for r in plan['rounds'] for t in r['tasks']) == 33
r16 = next(r for r in plan['rounds'] if r['code'] == 'R16')
assert r16['accepted'] == 3
assert [t['status'] for t in r16['tasks']] == ['PASSED', 'PASSED', 'PASSED', 'ACTIVE', 'PLANNED', 'PLANNED']
assert all(r['accepted'] == 0 and all(t['status'] == 'PLANNED' for t in r['tasks']) for r in plan['rounds'] if r['code'] in ['R17', 'R18'])
assert read(ROOT / 'docs/testing/R17-CONSTRUCTION-WORK-ORDER-PROPOSAL.json')['ownerApproval'] is None
closing = read(ROOT / port['originalLedger'])
assert [c['status'] for c in closing['cases']] == ['FAIL'] * 4
ledger = closing['cases'][2]['details']['originalRustIgnores']
assert len(ledger) == 112
identities = {(i['target'], i['name']) for i in port['selectedOriginalIgnoredIdentities']}
assert len(identities) == port['selectedOriginalIgnoredIdentityCount'] == 57
assert identities <= {(i['target'], i['name']) for i in ledger}
assert port['remainingWithoutSelectedCurrentNamedExecution'] == 55
assert port['passedOriginalIgnoredIdentityCount'] == 55
assert port['failedOriginalIgnoredIdentities'] == [
    dict(target='player', name='animation_revision_test::animation_revision_closure_preserves_unaffected_resources'),
    dict(target='player', name='animation_node_residency_test::node_residency_pixels_work_and_validation')]
assert port['currentByteBoundOriginalIgnoredIdentityCount'] == 15 and port['priorSourceEpochOriginalIgnoredIdentityCount'] == 42
assert port['originalDefaultSuiteAndIgnoreAttributesUnchanged'] is True
assert port['qualification'] == 'NOT_RUN' and port['formalAdmission'] is False and port['physicalSecondOutput'] == 'DEFERRED_NOT_RUN'
assert read(ROOT / port['cacheResidencySupplement']['exactFitBudgetMeasurementProposal'])['ownerApproval'] is None
supplement = port['residencyIntegritySupplement']
assert [c['status'] for c in supplement['priorNativeOutcomes']] == ['PASS', 'PASS', 'FAIL', 'PASS', 'FAIL', 'FAIL']
assert [c['status'] for c in supplement['correctedFixtureNativeOutcomes']] == ['PASS', 'PASS']
assert [c['status'] for c in supplement['latestNativeOutcomes']] == ['PASS', 'PASS', 'FAIL', 'PASS', 'PASS', 'PASS']
assert supplement['scopedAuditCaseCount'] == 10 and supplement['detachedControlCount'] == 64
assert supplement['originalHistoricalTestBodyMacroAssertions'] == 48
assert supplement['historicalBodyMacroScope'] == 'SOURCE_PRESERVATION_ONLY_UNREACHED_FAILURE_BRANCHES_NOT_CLAIMED_EXECUTED'
assert supplement['pixelPairCount'] == len(supplement['exactRgbaComparisons']) == 22
assert supplement['hardwareAdapterContexts'] == 80 and supplement['diagnosticOnlyHardwareContexts'] == 3
assert supplement['originallyOmittedGlbFilesRestoredInFreshCopies'] == 26 and supplement['freshCompletionCopies'] == 74
assert supplement['nodeStrictBaselineChanged'] is False and supplement['addedPixelTolerance'] is False
assert supplement['productSourceChanged'] is False and supplement['productReleaseRebuilt'] is False
producer = read(ROOT / supplement['freshBasicSdkFixture'])
assert producer['ticks'] == 150 and producer['drawables'] == 640 and producer['selectedAnimatedDrawables'] == 128
assert producer['historicalProjectCopied'] is False and producer['nativePidAbsentAfterClose'] is True
assert producer['selections'] == dict(project='game-project/9', rendering='native-scene-render/1', animation='native-scene-animation/2', controller3='NOT_IMPLEMENTED_UNAVAILABLE')
assert producer['currentSdkTemplate']['id'] == 'core:game-sdk'
assert producer['currentSdkTemplate']['version'] == '2.0.0-preview.10'
assert read(ROOT / supplement['preservedProducerV1Failure'])['productRegression'] is False
classification = read(ROOT / supplement['nodeBaselineClassification'])
assert classification['status'] == 'DIAGNOSTIC_CLASSIFICATION_ONLY_STRICT_NATIVE_FAILURE_REMAINS'
assert classification['rootCause'] == 'UNRESOLVED' and classification['selectedOriginalIgnoredIdentityQualification'] == 'FAIL_PRESERVED_STRICT_RUN'
assert classification['warmValidationSharingFrameCacheAndInvalidationAssertions'] == 'NOT_EXECUTED_IN_THIS_DIAGNOSTIC'
assert [c['differingRgbaPixels'] for c in classification['observations']] == [294, 489, 489]
assert all(c['maximumAbsoluteChannelDelta'] == 1 and c['originalCenterF32BitsEqual'] for c in classification['observations'])
assert classification['observations'][0]['sameCurrentColdPixelsAsPreservedStrictFailure'] is True
assert len(classification['actualAdapterRaw']) == 3
assert record['launcherCorrection']['nativeProcessesStarted'] == 0 and record['launcherCorrection']['nativeTestFailure'] is False
amendment = port['layerResourceSourceEpoch']
source = (ROOT / amendment['source']).resolve()
before = ROOT / amendment['beforeSnapshot']
after = ROOT / amendment['afterSnapshot']
assert digest(before) == amendment['beforeSha256']
assert digest(after) == digest(source) == amendment['afterSha256']
mutable = (ROOT / amendment['mutableCargoTestBuildOutput']).resolve()
prior_executable = ROOT / amendment['priorExecutableSnapshot']
assert digest(prior_executable) == amendment['priorExecutableSha256']
assert digest(mutable) == amendment['currentTestExecutableSha256']
build = read(ROOT / port['motionMathSupplement']['freshTestBuildBinding'])
assert len(build['sourceHashes']) == 1682
assert digest(build['snapshot']) == build['sha256'] == amendment['currentTestExecutableSha256']
for path, expected in build['sourceHashes'].items():
    assert digest(path) == expected, path
bindings, prior_sources, prior_builds = {}, set(), set()


def bind_epoch(path, expected):
    actual = Path(path).resolve()
    key = (actual, expected)
    if key in bindings:
        return
    if actual == source and expected == amendment['beforeSha256']:
        assert digest(before) == expected
        prior_sources.add(actual)
    elif actual == mutable and expected == amendment['priorExecutableSha256']:
        assert digest(prior_executable) == expected
        prior_builds.add(actual)
    else:
        assert digest(actual) == expected, str(actual)
    bindings[key] = expected


audit_cases = controls = 0
assert len(port['receipts']) == 16
for path in port['receipts']:
    receipt = read(ROOT / path)
    assert digest(ROOT / path) == port['receiptSha256'][path]
    assert not receipt['failures'] and not receipt['skips'] and not receipt['changedInputs']
    assert all(c['status'] == 'PASS' for c in receipt['cases'])
    assert all(c['status'] == 'PASS' for c in receipt['controls'])
    assert receipt['formalAdmission'] is False and receipt['qualification'] == 'NOT_RUN'
    audit_cases += len(receipt['cases'])
    controls += len(receipt['controls'])
    for p, h in receipt['hashes'].items():
        bind_epoch(p, h)
for p, h in classification['hashes'].items():
    bind_epoch(p, h)
assert prior_sources == {source} and prior_builds == {mutable}
bind_epoch(mutable, amendment['currentTestExecutableSha256'])
conflicts = {}
for path, expected in bindings:
    conflicts.setdefault(path, set()).add(expected)
assert {p for p, h in conflicts.items() if len(h) > 1} == {source, mutable}
assert audit_cases == port['scopedAuditCases'] == 71
assert controls == port['detachedFalseExecutionRejections'] == 458
assert port['directOriginalHarnessCaseExecutions'] == 70
assert port['nestedOriginalReplayHelperExecutions'] == 4 and port['scopedNativeTestProcesses'] == 74
assert port['diagnosticOnlyOriginalHarnessExecutions'] == 1
assert port['directOriginalHarnessExecutionsEligibleForScopedOriginalOutcomes'] == 69
scripts = record['newPythonScripts']
assert len(scripts) == 7
for path in scripts:
    ast.parse((ROOT / path).read_text(encoding='utf8'), filename=path)
result = dict(status='PASS_RECORD_INTEGRITY_ONLY', mirrors=27, PythonSyntaxChecks=len(scripts),
    verifiedUniqueInputPaths=len(conflicts), verifiedUniquePathHashBindings=len(bindings),
    sourceAndExecutableEpochAliasesOnly=True, currentByteBoundOriginalIdentities=15, priorSourceEpochOriginalIdentities=42,
    selectedOriginalIdentities=57, latestSelectedNativePassed=55, unresolvedOriginalNativeFailures=2,
    originalCasesWithNoSelectedNamedExecution=55, directOriginalHarnessExecutions=70, diagnosticOnlyHarnessExecutions=1,
    originalEligibleHarnessExecutions=69, nestedHelpers=4, totalNativeTestProcesses=74,
    scopedAuditCases=audit_cases, detachedFalseExecutionControls=controls,
    freshCurrentSdkFixtureTicks=150, exactRgbaPairsInSupplement=22,
    originalMissingGlbFailuresPreservedAndFreshCompletionPassed=True,
    strictNodeBaselineFailurePreserved=True, nodePixelDifferenceCounts=[294, 489, 489], nodeRootCause='UNRESOLVED',
    criteriaBudgetOracleAndProductSourceUnchanged=True, original112IgnoreLedgerAndFourClosingFailuresPreserved=True,
    formalProgress=33, R17OwnerApproval=None, fixtureBudgetOwnerApproval=None,
    physicalSecondOutput='DEFERRED_NOT_RUN', qualification='NOT_RUN', formalAdmission=False)
with (HERE / 'post-write-verification.json').open('x', encoding='utf8') as stream:
    stream.write(json.dumps(result, indent=2) + '\n')
print(json.dumps(result))
