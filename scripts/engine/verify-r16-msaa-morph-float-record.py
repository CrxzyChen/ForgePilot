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
        mirror_key = {'currentGpuMsaaColorOutputDiagnostic': 'gpuMsaaColorOutputDiagnostic', 'currentMorphFloatSceneDiagnostic': 'morphFloatSceneDiagnostic'}[key]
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
audits = {}; receipts = {}
for key, port in ports.items():
    for field in ['receipt', 'nativeReceipt', 'captureContract']: assert digest(ROOT / port[field]) == port[field + 'Sha256']
    a = read(ROOT / port['receipt']); audits[key] = a; receipts[key] = read(ROOT / port['nativeReceipt'])
    assert not a['failures'] and not a['skips'] and not a['changedInputs']
    assert len(a['cases']) == port['scopedAuditCaseCount'] and all(c['status'] == 'PASS' for c in a['cases'])
    for p, h in a['hashes'].items(): assert digest(p) == h, p
    assert port['originalNativeTestExecutions'] == 0 and port['originalLedgerNativeProcessCountsChanged'] is False
    assert port['productSourceChanged'] is False and port['productCorrectionAdopted'] is False and port['originalOraclesTolerancesAndBudgetsChanged'] is False
    assert port['actualPresentedFrames'] == port['qualification'] == 'NOT_RUN' and port['formalAdmission'] is False
    assert port['StudioMemoryLeakRootCause'] == 'UNRESOLVED' and port['currentOriginalLedgerPortIdentity'] == original['identity']
m = ports['currentGpuMsaaColorOutputDiagnostic']; ma = audits['currentGpuMsaaColorOutputDiagnostic']
assert ma['status'] == 'PASS_EXACT_NEUTRAL_MSAA_OUTPUT_CAPTURE_AUDIT_ONLY'
assert m['colors'] == 2045 and m['probeSampleCount'] == m['ordinaryEngineSampleCount'] == 4
assert ma['floatFragmentOutputEqualsInputOnBothAdapters'] == m['floatFragmentOutputEqualsInputOnBothAdapters'] is True
assert ma['outputStageDifferenceObserved'] == m['outputStageDifferenceObserved'] is True
assert m['crossAdapter'] == {k: {f: v[f] for f in ['differingBytes', 'differingSamples', 'maximumByteDelta']} for k, v in ma['crossAdapter'].items()}
assert m['crossAdapter']['rgba32float'] == dict(differingBytes=0, differingSamples=0, maximumByteDelta=0)
assert m['crossAdapter']['rgba8unorm'] == dict(differingBytes=213, differingSamples=145, maximumByteDelta=1)
for f in ['rgba8unorm-srgb', 'bgra8unorm-srgb']: assert m['crossAdapter'][f] == dict(differingBytes=1440, differingSamples=616, maximumByteDelta=1)
assert m['rgbaBgraFormatAliasComparisons'] == ma['rgbaBgraFormatAliasComparisons']
assert all(v['differingBytes'] == 0 for v in m['rgbaBgraFormatAliasComparisons'].values())
for a in ma['actors']:
    assert a['status'] == 'PASS' and a['exitCode'] == 0 and not a['timedOut']
    f = next(r for r in a['actualReport']['formatCapabilities'] if r['format'] == 'Rgba32Float')
    assert f['fourSamples'] and f['resolve'] and f['blendable']
s = ports['currentMorphFloatSceneDiagnostic']; sa = audits['currentMorphFloatSceneDiagnostic']
assert sa['status'] == 'PASS_PRIVATE_FLOAT_SCENE_MEASUREMENT_AUDIT_ONLY'
assert s['measurements'] == sa['measurements'] and s['diagnosticActorCount'] == 4
assert s['frameCount'] == sa['frameCount'] == 20 and s['actualLoggedGpuContexts'] == sa['actualLoggedGpuContexts'] == 20
assert s['floatSceneFrames'] == sa['floatSceneFrames'] == 10 and s['fullFloatFields'] == sa['fullFloatFields'] == 12288000
assert s['originalNativeImagePairs'] == len(sa['originalNativeImagePairs']) == 9
assert s['originalSceneResourcesCopied'] == sa['originalSceneResourcesCopied'] == 12
assert s['perSampleStoragePrecisionAndResolveChanged'] == sa['perSampleStoragePrecisionAndResolveChanged'] is True
assert s['cpuFloat32ResolveEncoding'] == sa['cpuFloat32ResolveEncoding'] == 'DIAGNOSTIC_REFERENCE_NOT_EQUIVALENT_TO_PER_SAMPLE_EIGHT_BIT_STORAGE'
assert all(r['maximumFloatAbsoluteDifference'] > 0 and r['equalFloatResolveButDifferent8BitPixels'] == 0 for r in s['measurements'])
assert s['eightBitOutputConversionAloneDoesNotExplainSceneDifference'] is True
smile = next(r for r in s['measurements'] if r['name'] == 'expression-smile')
assert smile['actual8BitCrossAdapterDifferentPixels'] == 20235 and smile['maximumFloatAbsoluteDifference'] == 0.026050269603729248
assert sa['originalNvidiaJawAssertionAfterSmileFailure'] == s['originalNvidiaJawAssertionAfterSmileFailure'] == 'NOT_REACHED'
assert sa['defaultOriginalMorphOutcome'] == sa['defaultOriginalNodeOutcome'] == sa['exactFitBudgetOutcome'] == 'FAIL'
policy = read(ROOT / s['captureContract']); command = read(Path(ROOT / s['captureContract']).parent / 'compiler-started.json')['command']
native_dirs = policy['nativeSearchDirectories']; assert len(native_dirs) == 5
assert sorted(command[i + 1][7:] for i, v in enumerate(command[:-1]) if v == '-L' and command[i + 1].startswith('native=')) == native_dirs
for row in policy['existingNativeBuildInputs']:
    assert int.from_bytes(bytes.fromhex(Path(row['marker']).read_text(encoding='ascii')), 'little') == row['fingerprint']
    for p, h in row['files'].items(): assert digest(p) == h, p
    lines = Path(row['output']).read_text(encoding='utf8').splitlines()
    for p in row['nativeSearchDirectories']: assert any(l.endswith(p) or l.endswith(p.replace('/', '\\')) for l in lines), p
assert any((Path(p) / 'windows.0.52.0.lib').is_file() for p in native_dirs)
for preserved in s['preservedCompileFailures']:
    p = ROOT / preserved['receipt']; assert digest(p) == preserved['receiptSha256']; failure = read(p)
    assert failure['compilerExitCode'] == 1 and failure['nativeGpuActors'] == failure['originalTestExecutions'] == 0
    assert failure['compilerTimedOut'] is False and failure['productChanged'] is False and failure['originalOraclesTolerancesAndBudgetsChanged'] is False
    for path, h in failure['artifactHashes'].items(): assert digest(path) == h, path
    for field in ['originalPreparationScript', 'correctedPreparationScript']: assert digest(failure[field]) == failure[field + 'Sha256']
    for path, h in read(p.parent / 'precompile-contract.json')['inputs'].items(): assert digest(path) == h, path
scripts = ['capture-r16-gpu-msaa-color-output.py', 'check-r16-gpu-msaa-color-output.py',
    'prepare-r16-morph-float-scene.py', 'prepare-r16-morph-float-scene-v2.py', 'prepare-r16-morph-float-scene-v3.py',
    'run-r16-morph-float-scene.py', 'check-r16-morph-float-scene.py',
    'record-r16-msaa-morph-float-diagnostics.py', 'verify-r16-msaa-morph-float-record.py']
for p in scripts: ast.parse((ROOT / 'scripts/engine' / p).read_text(encoding='utf8'), filename=p)
result = dict(status='PASS_RECORDED_MSAA_AND_SCENE_FLOAT_DIAGNOSTICS_ONLY', mirrors=27,
    scopedEvidenceCases=11, diagnosticActors=6, originalNativeTestExecutions=0, immutablePathsVerified=len(hash_cache),
    floatSceneFrames=10, originalNativeImagePairs=9, fullFloatFields=12288000, preservedPrivateBuildFailures=2,
    originalSelected=112, originalPassed=109, originalFailed=3, currentSourceOriginalIdentities=37,
    formalProgress=33, eightBitOutputConversionAloneDoesNotExplainSceneDifference=True,
    productCorrectionAdopted=False, StudioMemoryLeakRootCause='UNRESOLVED', qualification='NOT_RUN', formalAdmission=False)
with (HERE / 'post-write-verification.json').open('x', encoding='utf8') as stream: json.dump(result, stream, indent=2)
print(json.dumps(result))
