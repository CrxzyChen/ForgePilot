"""Verify the exact captures and characterize output differences without changing any oracle."""
import hashlib
import json
import math
from pathlib import Path
import struct
import sys

ROOT = Path(__file__).resolve().parents[2]
out = Path(sys.argv[1]).resolve()
assert out.is_relative_to(ROOT / 'artifacts/engine-functional/r16-gpu-msaa-color-output')
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))
policy = read(out / 'capture-contract.json'); receipt = read(out / 'result.json'); hashes = {}


def digest(p):
    with Path(p).open('rb') as stream: return hashlib.file_digest(stream, 'sha256').hexdigest()


for key in ['hashes', 'artifactHashes']:
    for p, h in receipt[key].items():
        assert digest(p) == h, p
        assert p not in hashes or hashes[p] == h; hashes[p] = h
hashes[str(out / 'result.json')] = digest(out / 'result.json')
assert receipt['status'] == 'PASS_TWO_NEUTRAL_GPU_MSAA_OUTPUT_CAPTURES_ONLY' and not receipt['changedInputs']
assert receipt['originalTestExecutions'] == 0 and receipt['productRebuilt'] is False and receipt['originalOraclesTolerancesAndBudgetsChanged'] is False
assert len(receipt['actors']) == len(policy['actors']) == 2 and policy['colors'] == 2045
assert read(out / 'compiler-outcome.json')['exitCode'] == 0 and not read(out / 'compiler-outcome.json')['timedOut']
assert digest(policy['executable']) == policy['executableSha256']
fixture = read(out / 'colors.json'); assert len(fixture['colors']) == 2045 and len({c['id'] for c in fixture['colors']}) == 2045
bits = b''.join(struct.pack('<I', v) for row in fixture['colors'] for v in row['rgbaF32Bits'])
arrays = {}; format_names = ['rgba32float', 'rgba8unorm', 'rgba8unorm-srgb', 'bgra8unorm-srgb']
for observed, actor in zip(receipt['actors'], policy['actors']):
    folder = Path(actor['folder']); report = observed['actualReport']; name = actor['name']
    assert observed == read(folder / 'outcome.json') and observed['status'] == 'PASS' and observed['exitCode'] == 0 and not observed['timedOut']
    assert type(observed['pid']) is int and observed['pid'] > 0
    assert read(folder / 'started.json') == dict(pid=observed['pid'], command=actor['command'])
    assert observed['command'] == actor['command'] and observed['selectedEnvironment'] == actor['environment']
    assert report == read(folder / 'stdout.txt') and actor['expectedAdapter'] in report['adapter'] and 'backend: Vulkan' in report['adapter']
    assert ('device_type: DiscreteGpu' if name == 'nvidia' else 'device_type: IntegratedGpu') in report['adapter']
    assert [r['name'] for r in report['formats']] == format_names and report['colors'] == 2045
    assert 'TEXTURE_ADAPTER_SPECIFIC_FORMAT_FEATURES' in report['requiredFeatures']
    caps={c['format']:c for c in report['formatCapabilities']}
    assert all(caps[f]['fourSamples'] and caps[f]['resolve'] for f in ['Rgba32Float','Rgba8Unorm','Rgba8UnormSrgb','Bgra8UnormSrgb'])
    arrays[name] = {}
    for row in report['formats']:
        stride = 16 if row['name'] == 'rgba32float' else 4
        raw = (folder / (row['name'] + '.raw')).read_bytes()
        assert len(raw) == row['rawBytes'] == 2045 * stride and row['width'] == 2045 and row['height'] == 1
        assert row['rowPitch'] == math.ceil(2045 * stride / 256) * 256 and row['sampleCount'] == 4 and row['blend'] is False
        if row['name'] == 'rgba32float': assert raw == bits and row['inputFloatBitsExact'] is True
        if row['name'] == 'bgra8unorm-srgb': raw = bytes(v for i in range(0, len(raw), 4) for v in [raw[i + 2], raw[i + 1], raw[i], raw[i + 3]])
        arrays[name][row['name']] = raw
assert receipt['actors'][0]['actualReport']['shader'] == receipt['actors'][1]['actualReport']['shader']


def compare(left, right, stride):
    assert len(left) == len(right)
    delta = [abs(a - b) for a, b in zip(left, right)]
    return dict(differingBytes=sum(d > 0 for d in delta), maximumByteDelta=max(delta),
                differingSamples=sum(left[i:i + stride] != right[i:i + stride] for i in range(0, len(left), stride)),
                changedSampleIndices=[i // stride for i in range(0, len(left), stride) if left[i:i + stride] != right[i:i + stride]],
                absoluteByteDeltaHistogram=[delta.count(i) for i in range(max(delta) + 1)])


cross = {name: compare(arrays['nvidia'][name], arrays['iris'][name], 16 if name == 'rgba32float' else 4) for name in format_names}
aliases = {name: compare(arrays[name]['rgba8unorm-srgb'], arrays[name]['bgra8unorm-srgb'], 4) for name in arrays}
changed = []
for i in cross['bgra8unorm-srgb']['changedSampleIndices']:
    changed.append(dict(index=i, id=fixture['colors'][i]['id'], rgbaF32Bits=fixture['colors'][i]['rgbaF32Bits'],
        nvidia=list(arrays['nvidia']['bgra8unorm-srgb'][i * 4:i * 4 + 4]), iris=list(arrays['iris']['bgra8unorm-srgb'][i * 4:i * 4 + 4])))
assert cross['rgba32float']['differingBytes'] == 0
result = dict(identity='r16-gpu-msaa-color-output-audit/1', status='PASS_EXACT_NEUTRAL_MSAA_OUTPUT_CAPTURE_AUDIT_ONLY',
    cases=[dict(id=k, status='PASS') for k in ['same-bit-input-and-standalone-dependencies', 'two-terminal-owned-hardware-actors',
                                            'all-four-formats-and-complete-raw-readbacks', 'float-fragment-output-bit-exact', 'independent-format-and-cross-adapter-comparison']],
    hashes=hashes, changedInputs=[], failures=[], skips=[], actors=receipt['actors'], colors=2045, crossAdapter=cross,
    rgbaBgraFormatAliasComparisons=aliases, changedBgraSrgbSamples=changed, floatFragmentOutputEqualsInputOnBothAdapters=True,
    outputStageDifferenceObserved=cross['bgra8unorm-srgb']['differingBytes'] > 0, originalNativeTestExecutions=0,
    productRebuilt=False, sourceAdmissionChanged=False, originalOraclesTolerancesAndBudgetsChanged=False,
    actualEngineSceneColorStageCause='NOT_PROVEN', otherVertexFragmentTextureMsaaDifferences='NOT_ISOLATED',
    StudioMemoryLeakRootCause='UNRESOLVED', actualPresentedFrames='NOT_RUN', performanceQualification='NOT_RUN',
    qualification='NOT_RUN', formalAdmission=False,
    scope='Constant storage f32 output only: no texture,lighting,animation or blending;four-sample resolve targets. '
          'Offscreen color output may differ across actual GPU/driver combinations. Does not prove which stages cause original scene-image errors, '
          'a particular driver defect,original baseline hardware identity,or Studio GPU/RSS qualification. Original failures and oracles remain.')
with (out / 'audit-result.json').open('x', encoding='utf8') as stream: json.dump(result, stream, indent=2)
print(json.dumps(dict(status=result['status'], colors=2045, crossAdapter={k: {a: b for a, b in v.items() if a not in ['changedSampleIndices', 'absoluteByteDeltaHistogram']} for k, v in cross.items()},
    rgbaBgraFormatAliases={k: v['differingBytes'] for k, v in aliases.items()}, outputStageDifferenceObserved=result['outputStageDifferenceObserved'])))
