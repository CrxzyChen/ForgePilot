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
out = Path(sys.argv[1]).resolve(); assert out.is_relative_to(ROOT / 'artifacts/engine-functional/r16-morph-float-scene')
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
assert receipt['status'] == 'PASS_FOUR_PRIVATE_SCENE_CAPTURE_ACTORS_ONLY' and not receipt['changedInputs']
assert receipt['originalTestExecutions'] == 0 and receipt['productSourceChanged'] is False and receipt['originalOraclesTolerancesAndBudgetsChanged'] is False
assert len(receipt['actors']) == 4 and policy['currentProductSourceInputCount'] == 1682
change = read(out / 'private-source-change.json'); before = Path(change['beforeSnapshot']).read_bytes().decode('utf8'); expected = before
assert digest(change['originalMain']) == change['originalMainSha256'] == digest(change['beforeSnapshot'])
assert len(change['edits']) == 7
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
    assert actor['selectedEnvironment'] == {**expected_gpu['environment'], 'R16_PRIVATE_FLOAT32': '1' if actor['mode'] == 'float32' else '0', 'AIGAME_ANIMATION_PROFILE': '1', 'WGPU_BACKEND': 'vulkan', 'TEMP': str(folder), 'TMP': str(folder)}
    actual = [s for s in (folder / 'stderr.txt').read_text(encoding='utf8').splitlines() if s.startswith('animation-profile-adapter ')]
    assert actor['actualAdapterRaw'] == actual and len(actual) == 5 and all(expected_gpu['expectedAdapter'] in s and 'backend: Vulkan' in s for s in actual)
    assert actor['actualReport'] == read(folder / 'stdout.txt')
    assert [f['name'] for f in actor['actualReport']['frames']] == names
    assert all(f['width'] == 640 and f['height'] == 480 and f['sampleCount'] == 4 for f in actor['actualReport']['frames'])
old_nv = ROOT / 'artifacts/engine-functional/r16-original-player-animation-modes-tests/prepared-ff1493rz/case-1'
old_iris = ROOT / 'artifacts/engine-functional/r16-morph-gpu-isolation/prepared-e_7yb8f2'
baseline_pairs = []
for gpu, old in [('nvidia', old_nv), ('iris', old_iris)]:
    for name in names:
        prior = old / ('native-' + name + '.png')
        if not prior.exists():
            assert gpu == 'nvidia' and name == 'expression-jaw-open'; continue
        current = out / (gpu + '-srgb8') / (name + '.png'); bind(prior, digest(prior))
        a, b = Image.open(current).convert('RGBA'), Image.open(prior).convert('RGBA')
        assert a.size == b.size == (640, 480) and a.tobytes() == b.tobytes()
        baseline_pairs.append(dict(gpu=gpu, name=name, prior=str(prior), current=str(current), fullRgbaEqual=True))
assert len(baseline_pairs) == 9


def encode(value, alpha=False):
    value = max(0.0, min(1.0, value))
    if not alpha: value = value * 12.92 if value <= 0.0031308 else 1.055 * value ** (1 / 2.4) - 0.055
    return min(255, max(0, math.floor(value * 255 + 0.5)))


assert sys.byteorder == 'little' and array('f').itemsize == 4
measurements = []
for name in names:
    files = {gpu: out / (gpu + '-float32') / (name + '.rgba32float.raw') for gpu in ['nvidia', 'iris']}
    raw = {gpu: p.read_bytes() for gpu, p in files.items()}; assert all(len(v) == 640 * 480 * 16 for v in raw.values())
    values = {}; encoded = {}; actual_png = {}
    for gpu in raw:
        values[gpu] = array('f'); values[gpu].frombytes(raw[gpu]); assert len(values[gpu]) == 640 * 480 * 4
        assert all(math.isfinite(v) for v in values[gpu]), gpu + '/' + name + ': nonfinite float scene output'
        encoded[gpu] = bytes(encode(v, i % 4 == 3) for i, v in enumerate(values[gpu]))
        image = Image.open(out / (gpu + '-srgb8') / (name + '.png')).convert('RGBA'); assert image.size == (640, 480)
        actual_png[gpu] = image.tobytes()
    exact_float_pixels = actual_different_pixels = same_float_actual_different = 0
    for i in range(640 * 480):
        exact = raw['nvidia'][i * 16:i * 16 + 16] == raw['iris'][i * 16:i * 16 + 16]
        different = actual_png['nvidia'][i * 4:i * 4 + 4] != actual_png['iris'][i * 4:i * 4 + 4]
        exact_float_pixels += exact; actual_different_pixels += different; same_float_actual_different += exact and different
    fields = dict(bitExactFloatPixels=exact_float_pixels, actual8BitCrossAdapterDifferentPixels=actual_different_pixels,
        equalFloatResolveButDifferent8BitPixels=same_float_actual_different,
        maximumFloatAbsoluteDifference=max(abs(a - b) for a, b in zip(values['nvidia'], values['iris'])),
        meanFloatAbsoluteDifference=sum(abs(a - b) for a, b in zip(values['nvidia'], values['iris'])) / len(values['nvidia']),
        cpuEncodedFloatResolveDifferentChannels=sum(a != b for a, b in zip(encoded['nvidia'], encoded['iris'])),
        cpuEncodedFloatResolveMaximumByteDelta=max(abs(a - b) for a, b in zip(encoded['nvidia'], encoded['iris'])),
        cpuEncodedFloatResolveVersusActual8Bit={gpu: dict(differingChannels=sum(a != b for a, b in zip(encoded[gpu], actual_png[gpu])),
            meanAbsoluteChannelDifference=sum(abs(a - b) for a, b in zip(encoded[gpu], actual_png[gpu])) / len(encoded[gpu])) for gpu in raw})
    measurements.append(dict(name=name, **fields))
result = dict(identity='r16-private-morph-float-scene-audit/1', status='PASS_PRIVATE_FLOAT_SCENE_MEASUREMENT_AUDIT_ONLY',
    cases=[dict(id=k, status='PASS') for k in ['current-source-copy-and-bounded-private-instrumentation', 'original-neutral-scene-and-three-expressions',
        'four-terminal-owned-gpu-format-actors', 'nine-exact-original-native-image-reproductions', 'complete-four-sample-finite-float-readbacks', 'independent-float-and-eight-bit-image-measurements']],
    hashes=hashes, changedInputs=[], failures=[], skips=[], actors=receipt['actors'], privateSourceChange=change,
    originalSceneResourcesCopied=12, originalNativeTestExecutions=0, originalNativeImagePairs=baseline_pairs,
    frameCount=20, floatSceneFrames=10, fullFloatFields=640 * 480 * 4 * 10, actualLoggedGpuContexts=20,
    measurements=measurements, originalOraclesTolerancesAndBudgetsChanged=False, productSourceChanged=False,
    extraPrivateDeviceFeatures=['TEXTURE_ADAPTER_SPECIFIC_FORMAT_FEATURES', 'FLOAT32_BLENDABLE'],
    perSampleStoragePrecisionAndResolveChanged=True,
    cpuFloat32ResolveEncoding='DIAGNOSTIC_REFERENCE_NOT_EQUIVALENT_TO_PER_SAMPLE_EIGHT_BIT_STORAGE',
    originalSceneSpecificOutputStageContribution='MEASURED_CONTROLLED_ALTERNATIVE_FORMAT_NOT_FINAL_CAUSAL_PROOF',
    defaultOriginalMorphOutcome='FAIL', defaultOriginalNodeOutcome='FAIL', exactFitBudgetOutcome='FAIL',
    originalNvidiaJawAssertionAfterSmileFailure='NOT_REACHED', historicalWebglAdapterProvenance='UNKNOWN',
    StudioMemoryLeakRootCause='UNRESOLVED', actualPresentedFrames='NOT_RUN', publicProjectSdkAdmission=False,
    qualification='NOT_RUN', formalAdmission=False,
    scope='Private source copy and four-sample alternative float32 target;same original geometry,resource hashes,animation states,lighting,WGSL and blending. '
          'Paired8bit mode with the same extra format features exactly reproduces9available original native captures. '
          'Float target changes per-sample quantization/resolve and may affect driver compilation; equal resolved float values do not prove equal individual8bit-sample intermediates. '
          'CPU-encoded float resolve is an analytical reference,not a replacement oracle or product path. No original assertion/native process/default-case promotion or StudioGPU/RSS qualification.')
with (out / 'audit-result.json').open('x', encoding='utf8') as stream: json.dump(result, stream, indent=2)
print(json.dumps(dict(status=result['status'], cases=6, frames=20, actualGpuContexts=20, originalNativeImagePairs=9, measurements=measurements)), flush=True)
