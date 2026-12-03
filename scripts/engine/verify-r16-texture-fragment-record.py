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
        mirror_key = {'currentGpuTextureSamplingDiagnostic': 'gpuTextureSamplingDiagnostic', 'currentMorphFragmentIsolationDiagnostic': 'morphFragmentIsolationDiagnostic'}[key]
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
audits = {}
for key, port in ports.items():
    for field in ['receipt', 'nativeReceipt', 'captureContract']: assert digest(ROOT / port[field]) == port[field + 'Sha256']
    a = read(ROOT / port['receipt']); audits[key] = a
    assert not a['failures'] and not a['skips'] and not a['changedInputs']
    assert len(a['cases']) == port['scopedAuditCaseCount'] and all(c['status'] == 'PASS' for c in a['cases'])
    for p, h in a['hashes'].items(): assert digest(p) == h, p
    assert port['originalNativeTestExecutions'] == 0 and port['originalLedgerNativeProcessCountsChanged'] is False
    assert port['productSourceChanged'] is False and port['productCorrectionAdopted'] is False and port['originalOraclesTolerancesAndBudgetsChanged'] is False
    assert port['actualPresentedFrames'] == port['qualification'] == 'NOT_RUN' and port['formalAdmission'] is False
    assert port['StudioMemoryLeakRootCause'] == 'UNRESOLVED' and port['currentOriginalLedgerPortIdentity'] == original['identity']
t = ports['currentGpuTextureSamplingDiagnostic']; ta = audits['currentGpuTextureSamplingDiagnostic']
assert ta['status'] == 'PASS_EXACT_TEXTURE_SAMPLING_MEASUREMENT_AUDIT_ONLY'
assert t['crossAdapter'] == ta['crossAdapter'] and t['colors'] == 260 and t['sampleCount'] == 4
assert t['frames'] == ta['frames'] == 20 and t['fullFloatFields'] == ta['fullFloatFields'] == 20800
for mode in ['load', 'nearest-center', 'linear-center']:
    assert t['crossAdapter']['unorm-' + mode]['bitDifferentFields'] == 0
    d = t['crossAdapter']['srgb-' + mode]
    assert d['bitDifferentTexels'] == 259 and d['bitDifferentFields'] == d['numericallyDifferentFields'] == 774
    assert d['maximumAbsoluteDifference'] == 0.0038446784019470215 and d['alphaDifferentFields'] == 0
assert t['originalPaletteIntegerLoadMeasurements'] == ta['originalPaletteMeasurements']['srgb-load']
assert len(t['originalPaletteIntegerLoadMeasurements']) == 4 and all(r['nvidia'] != r['iris'] for r in t['originalPaletteIntegerLoadMeasurements'])
assert t['intraAdapterTextureLoadVersusCenterSample'] == ta['intraAdapterTextureLoadVersusCenterSample']
assert all(r['bitEqual'] for gpu in t['intraAdapterTextureLoadVersusCenterSample'].values() for source in gpu.values() for r in source.values())
assert t['sourceSrgbIntegerLoadDifferenceObserved'] == ta['sourceSrgbIntegerLoadDifferenceObserved'] is True
assert t['cpuReferenceIsOriginalOracle'] == ta['cpuReferenceIsOriginalOracle'] is False
s = ports['currentMorphFragmentIsolationDiagnostic']; sa = audits['currentMorphFragmentIsolationDiagnostic']
assert sa['status'] == 'PASS_PRIVATE_FRAGMENT_ISOLATION_MEASUREMENT_AUDIT_ONLY'
assert s['measurements'] == sa['measurements'] and len(s['measurements']) == 5
assert s['priorOriginalFloatControlPairs'] == len(sa['priorOriginalFloatControlPairs']) == 10
assert all(p['fullFloatBitsEqual'] for p in sa['priorOriginalFloatControlPairs'])
assert s['frameCount'] == sa['frameCount'] == 30 and s['actualLoggedGpuContexts'] == sa['actualLoggedGpuContexts'] == 30
assert s['fullFloatFields'] == sa['fullFloatFields'] == 36864000 and s['originalSceneResourcesCopied'] == sa['originalSceneResourcesCopied'] == 12
assert s['alternativeFloatTargetAndPrivateFragmentIsolation'] == sa['alternativeFloatTargetAndPrivateFragmentIsolation'] is True
assert s['quantitativePerStageCausalAttribution'] == sa['quantitativePerStageCausalAttribution'] == 'NOT_ESTABLISHED'
assert sa['defaultOriginalMorphOutcome'] == sa['defaultOriginalNodeOutcome'] == sa['exactFitBudgetOutcome'] == 'FAIL'
for r in s['measurements']:
    assert r['originalDifferentPixels'] == sum(r[k] for k in ['originalDifferentPixelsWithDifferentCoverage',
        'originalDifferentPixelsWithSameCoverageAndDifferentTexture', 'originalDifferentPixelsWithSameCoverageAndEqualTexture'])
for a in ta['actors'] + sa['actors']: assert a['status'] == 'PASS' and a['exitCode'] == 0 and not a['timedOut']
for r in sa['privateSourceChange']['generatedShaderVariants']:
    assert digest(r['source']) == r['sourceSha256'] and digest(r['generated']) == r['sha256']
scripts = ['capture-r16-gpu-texture-sampling.py', 'check-r16-gpu-texture-sampling.py',
    'prepare-r16-morph-fragment-isolation.py', 'run-r16-morph-fragment-isolation.py', 'check-r16-morph-fragment-isolation.py',
    'record-r16-texture-fragment-diagnostics.py', 'verify-r16-texture-fragment-record.py']
for p in scripts: ast.parse((ROOT / 'scripts/engine' / p).read_text(encoding='utf8'), filename=p)
result = dict(status='PASS_RECORDED_TEXTURE_AND_FRAGMENT_DIAGNOSTICS_ONLY', mirrors=27,
    scopedEvidenceCases=12, diagnosticActors=8, originalNativeTestExecutions=0, immutablePathsVerified=len(hash_cache),
    textureFrames=20, fragmentFrames=30, priorOriginalFloatControlPairs=10, sourceSrgbLoadDifferentTexels=259,
    unormLoadFloatBitsExact=True, originalSelected=112, originalPassed=109, originalFailed=3, currentSourceOriginalIdentities=37,
    formalProgress=33, quantitativePerStageCausalAttribution='NOT_ESTABLISHED', productCorrectionAdopted=False,
    StudioMemoryLeakRootCause='UNRESOLVED', qualification='NOT_RUN', formalAdmission=False)
with (HERE / 'post-write-verification.json').open('x', encoding='utf8') as stream: json.dump(result, stream, indent=2)
print(json.dumps(result))
