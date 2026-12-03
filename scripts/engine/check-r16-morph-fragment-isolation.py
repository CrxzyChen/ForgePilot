"""Audit private source changes, reproduced PNG baselines and complete float scene data."""
from array import array
import copy
import hashlib
import json
import math
from pathlib import Path
import sys
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
out = Path(sys.argv[1]).resolve(); assert out.is_relative_to(ROOT / 'artifacts/engine-functional/r16-morph-fragment-isolation')
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))
policy = read(out / 'capture-contract.json'); receipt = read(out / 'result.json'); hashes = {}


def digest(p):
    with Path(p).open('rb') as stream: return hashlib.file_digest(stream, 'sha256').hexdigest()


def bind(p, h):
    p = str(Path(p).resolve()); assert digest(p) == h, p
    assert p not in hashes or hashes[p] == h; hashes[p] = h


for key in ['hashes', 'artifactHashes']:
    for p, h in receipt[key].items(): bind(p, h)
bind(out / 'result.json', digest(out / 'result.json'))
assert receipt['status'] == 'PASS_SIX_PRIVATE_FRAGMENT_ISOLATION_ACTORS_ONLY' and not receipt['changedInputs']
assert receipt['originalTestExecutions'] == 0 and receipt['productSourceChanged'] is False and receipt['originalOraclesTolerancesAndBudgetsChanged'] is False
assert len(receipt['actors']) == 6 and policy['currentProductSourceInputCount'] == 1682
change = read(out / 'private-source-change.json'); before = Path(change['beforeSnapshot']).read_bytes().decode('utf8'); expected = before
assert digest(change['originalMain']) == change['originalMainSha256'] == digest(change['beforeSnapshot'])
assert len(change['edits']) == 8
for edit in change['edits']:
    assert expected.count(edit['before']) == 1; expected = expected.replace(edit['before'], edit['after'])
expected += change['appendedEntrypoint']
assert expected.encode('utf8') == Path(change['diagnosticMain']).read_bytes() and digest(change['diagnosticMain']) == change['diagnosticMainSha256']
for item in policy['copiedCurrentSource']:
    assert digest(item['source']) == item['sha256'] and digest(item['copy']) == item['copySha256']
    assert item['copy'] == change['diagnosticMain'] or item['sha256'] == item['copySha256']
assert policy['productSourceChanged'] is False and policy['compilerProfile'] == dict(optLevel=3, debugAssertions=True, overflowChecks=True, debuginfo=0)
binding = read(policy['currentProductTestBinding']); assert len(binding['sourceHashes']) == 1682
for p, h in binding['sourceHashes'].items(): assert policy['inputs'][p] == h and digest(p) == h
fixture = read(policy['fixture']); original = read(policy['originalMorphFixture']); base = original['snapshot']
names = ['rest', 'morph-motion', 'expression-blink', 'expression-smile', 'expression-jaw-open']
assert [f['name'] for f in fixture['frames']] == names
assert fixture['frames'][0]['snapshot'] == base
expected = copy.deepcopy(base); expected['tick'] = original['peakTick']; assert fixture['frames'][1]['snapshot'] == expected
morph = read(Path(fixture['root']) / base['payload']['drawables'][0]['morph']['morphPath'])
for frame, target in zip(fixture['frames'][2:], morph['targets']):
    expected = copy.deepcopy(base); expected['payload']['drawables'][0]['morph']['weights'] = {target['id']: 1}
    assert frame['snapshot'] == expected and frame['name'] == 'expression-' + target['name'].replace(' ', '-').lower()
assert len(policy['neutralResourceCopies']) == 12
for item in policy['neutralResourceCopies']: bind(item['source'], item['sha256']); bind(item['copy'], item['sha256'])
for actor in receipt['actors']:
    folder = out / (actor['gpu'] + '-' + actor['mode']); expected_gpu = next(a for a in policy['actors'] if a['name'] == actor['gpu'])
    assert actor == read(folder / 'outcome.json') and actor['status'] == 'PASS' and actor['exitCode'] == 0 and not actor['timedOut']
    assert type(actor['pid']) is int and actor['pid'] > 0 and actor['originalTestExecutions'] == 0
    assert read(folder / 'started.json') == dict(pid=actor['pid'], command=actor['command'])
    assert actor['command'] == [policy['executable'], policy['fixture'], str(folder)]
    assert actor['selectedEnvironment'] == {**expected_gpu['environment'], 'R16_PRIVATE_FLOAT32': '1', 'R16_PRIVATE_FRAGMENT': actor['mode'], 'AIGAME_ANIMATION_PROFILE': '1', 'WGPU_BACKEND': 'vulkan', 'TEMP': str(folder), 'TMP': str(folder)}
    actual = [s for s in (folder / 'stderr.txt').read_text(encoding='utf8').splitlines() if s.startswith('animation-profile-adapter ')]
    assert actor['actualAdapterRaw'] == actual and len(actual) == 5 and all(expected_gpu['expectedAdapter'] in s and 'backend: Vulkan' in s for s in actual)
    assert actor['actualReport'] == read(folder / 'stdout.txt')
    assert [f['name'] for f in actor['actualReport']['frames']] == names
    assert all(f['width'] == 640 and f['height'] == 480 and f['sampleCount'] == 4 for f in actor['actualReport']['frames'])
assert [a['gpu'] + '/' + a['mode'] for a in receipt['actors']] == [g + '/' + m for g in ['nvidia', 'iris'] for m in ['original', 'texture-only', 'coverage-only']]
assert policy['generatedShaderVariants'] == change['generatedShaderVariants'] and len(policy['generatedShaderVariants']) == 2
for row in policy['generatedShaderVariants']:
    source = Path(row['source']).read_bytes().decode('utf8'); generated = Path(row['generated']).read_bytes().decode('utf8')
    bind(row['source'], row['sourceSha256']); bind(row['generated'], row['sha256'])
    start = source.index('fn fs_main('); opening = source.index('{', start); end = opening + 1; depth = 1
    while depth:
        if source[end] == '{': depth += 1
        elif source[end] == '}': depth -= 1
        end += 1
    assert source[opening + 1:end - 1] == row['originalBody']
    assert generated == source[:opening + 1] + row['replacementBody'] + source[end - 1:]
    expected = '\n  return textureSample(material_texture, material_sampler, input.uv);\n' if row['mode'] == 'texture-only' else '\n  return vec4<f32>(1.0,1.0,1.0,1.0);\n'
    assert row['mode'] in ['texture-only', 'coverage-only'] and row['replacementBody'].replace('\r\n', '\n') == expected
prior = ROOT / 'artifacts/engine-functional/r16-morph-float-scene/prepared-nuxnsd_4'
prior_audit = read(prior / 'audit-result.json'); assert prior_audit['status'] == 'PASS_PRIVATE_FLOAT_SCENE_MEASUREMENT_AUDIT_ONLY'
bind(prior / 'audit-result.json', digest(prior / 'audit-result.json'))
control_pairs = []; measurements = []; finite_fields = 0
assert sys.byteorder == 'little' and array('f').itemsize == 4
for name in names:
    raws = {}; floats = {}
    for gpu in ['nvidia', 'iris']:
        for mode in ['original', 'texture-only', 'coverage-only']:
            p = out / (gpu + '-' + mode) / (name + '.rgba32float.raw'); raw = p.read_bytes()
            assert len(raw) == 4915200
            values = array('f'); values.frombytes(raw); assert all(math.isfinite(v) for v in values)
            assert len(values) == 1228800; finite_fields += len(values)
            raws[gpu, mode] = raw; floats[gpu, mode] = values
        old = prior / (gpu + '-float32') / (name + '.rgba32float.raw'); bind(old, digest(old))
        assert old.read_bytes() == raws[gpu, 'original']
        control_pairs.append(dict(gpu=gpu, name=name, prior=str(old), current=str(out / (gpu + '-original') / (name + '.rgba32float.raw')), fullFloatBitsEqual=True))
    counts = dict(originalDifferentPixels=0, textureOnlyDifferentPixels=0, coverageOnlyDifferentPixels=0,
        originalDifferentPixelsWithDifferentCoverage=0, originalDifferentPixelsWithSameCoverageAndDifferentTexture=0,
        originalDifferentPixelsWithSameCoverageAndEqualTexture=0, fullyCoveredPixelsOnBothAdapters=0)
    one = b'\x00\x00\x80\x3f' * 4
    for i in range(307200):
        b, e = i * 16, i * 16 + 16
        original_diff = raws['nvidia', 'original'][b:e] != raws['iris', 'original'][b:e]
        texture_diff = raws['nvidia', 'texture-only'][b:e] != raws['iris', 'texture-only'][b:e]
        coverage_diff = raws['nvidia', 'coverage-only'][b:e] != raws['iris', 'coverage-only'][b:e]
        counts['originalDifferentPixels'] += original_diff; counts['textureOnlyDifferentPixels'] += texture_diff
        counts['coverageOnlyDifferentPixels'] += coverage_diff
        counts['fullyCoveredPixelsOnBothAdapters'] += raws['nvidia', 'coverage-only'][b:e] == raws['iris', 'coverage-only'][b:e] == one
        counts['originalDifferentPixelsWithDifferentCoverage'] += original_diff and coverage_diff
        counts['originalDifferentPixelsWithSameCoverageAndDifferentTexture'] += original_diff and not coverage_diff and texture_diff
        counts['originalDifferentPixelsWithSameCoverageAndEqualTexture'] += original_diff and not coverage_diff and not texture_diff
    assert counts['originalDifferentPixels'] == sum(counts[k] for k in ['originalDifferentPixelsWithDifferentCoverage',
        'originalDifferentPixelsWithSameCoverageAndDifferentTexture', 'originalDifferentPixelsWithSameCoverageAndEqualTexture'])
    maxima = {mode: max(abs(a - b) for a, b in zip(floats['nvidia', mode], floats['iris', mode])) for mode in ['original', 'texture-only', 'coverage-only']}
    prior_measurement = next(m for m in prior_audit['measurements'] if m['name'] == name)
    assert maxima['original'] == prior_measurement['maximumFloatAbsoluteDifference']
    measurements.append(dict(name=name, **counts, maximumFloatAbsoluteDifference= maxima))
assert len(control_pairs) == 10 and finite_fields == 36864000
result = dict(identity='r16-private-morph-fragment-isolation-audit/1', status='PASS_PRIVATE_FRAGMENT_ISOLATION_MEASUREMENT_AUDIT_ONLY',
    cases=[dict(id=k, status='PASS') for k in ['current-source-and-bounded-private-instrumentation', 'original-neutral-scene-and-three-expressions',
        'two-exactly-derived-fragment-bodies-only', 'six-terminal-owned-gpu-actors', 'ten-exact-prior-original-float-controls',
        'thirty-complete-four-sample-finite-readbacks', 'independent-coverage-texture-and-original-pixel-partitions']],
    hashes=hashes, changedInputs=[], failures=[], skips=[], actors=receipt['actors'], privateSourceChange=change,
    originalSceneResourcesCopied=12, originalNativeTestExecutions=0, frameCount=30, fullFloatFields=finite_fields,
    actualLoggedGpuContexts=30, priorOriginalFloatControlPairs=control_pairs, measurements=measurements,
    sourceAdmissionChanged=False, productSourceChanged=False, productCorrectionAdopted=False, originalOraclesTolerancesAndBudgetsChanged=False,
    alternativeFloatTargetAndPrivateFragmentIsolation=True, defaultOriginalMorphOutcome='FAIL', defaultOriginalNodeOutcome='FAIL', exactFitBudgetOutcome='FAIL',
    quantitativePerStageCausalAttribution='NOT_ESTABLISHED', historicalWebglAdapterProvenance='UNKNOWN',
    StudioMemoryLeakRootCause='UNRESOLVED', actualPresentedFrames='NOT_RUN', qualification='NOT_RUN', formalAdmission=False,
    scope='Only private offscreenFloat32 copy. Original mode reproduces10prior raw captures exactly. '
        'Texture-only replaces fs_main body with material textureSample;coverage-only replaces it with constantRGBA1. '
        'Original geometry,vertex/deformation code,camera,resource bytes and4sample pipeline retained. '
        'Changed shader bodies can affect driver compilation;pixel partition is measured correspondence,not a percentage attribution of original error. '
        'No original assertion relaxation/native-test promotion,product change,presented-frame/StudioGPU/RSS or performance qualification.')
with (out / 'audit-result.json').open('x', encoding='utf8') as stream: json.dump(result, stream, indent=2)
print(json.dumps(dict(status=result['status'], frames=30, originalFloatControlPairs=10, measurements=measurements)))
