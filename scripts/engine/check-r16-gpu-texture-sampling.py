"""Audit byte-bound texture-only measurements; CPU transfer is diagnostic, not an oracle."""
import hashlib
import json
import math
from pathlib import Path
import struct
import sys
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
out = Path(sys.argv[1]).resolve(); assert out.is_relative_to(ROOT / 'artifacts/engine-functional/r16-gpu-texture-sampling')
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))
policy = read(out / 'capture-contract.json'); receipt = read(out / 'result.json'); hashes = {}


def digest(p):
    with Path(p).open('rb') as stream: return hashlib.file_digest(stream, 'sha256').hexdigest()


for key in ['hashes', 'artifactHashes']:
    for p, h in receipt[key].items():
        assert digest(p) == h, p
        assert p not in hashes or hashes[p] == h; hashes[p] = h
hashes[str(out / 'result.json')] = digest(out / 'result.json')
assert receipt['status'] == 'PASS_TWO_NEUTRAL_GPU_TEXTURE_SAMPLING_CAPTURES_ONLY' and not receipt['changedInputs']
assert receipt['originalTestExecutions'] == 0 and receipt['productRebuilt'] is False and receipt['originalOraclesTolerancesAndBudgetsChanged'] is False
assert len(receipt['actors']) == len(policy['actors']) == 2 and policy['colors'] == 260
assert read(out / 'compiler-outcome.json')['exitCode'] == 0 and not read(out / 'compiler-outcome.json')['timedOut']
assert digest(policy['executable']) == policy['executableSha256']
fixture = read(out / 'colors.json'); colors = fixture['colors']; assert len(colors) == len({c['id'] for c in colors}) == 260
for i, row in enumerate(colors[:256]): assert row == dict(id=f'byte-ramp:{i}', rgbaU8=[i, (i * 17) % 256, (i * 37) % 256, i])
assert digest(fixture['originalPalette']) == fixture['originalPaletteSha256']
image = Image.open(fixture['originalPalette']).convert('RGBA'); assert image.size == (4, 1)
assert [row['rgbaU8'] for row in colors[-4:]] == [list(p) for p in image.getdata()]
modes = ['load', 'nearest-center', 'linear-center', 'linear-quarter', 'linear-half']
names = [f'{source}-{mode}' for source in ['unorm', 'srgb'] for mode in modes]; arrays = {}; raws = {}
for observed, actor in zip(receipt['actors'], policy['actors']):
    folder = Path(actor['folder']); report = observed['actualReport']; gpu = actor['name']
    assert observed == read(folder / 'outcome.json') and observed['status'] == 'PASS' and observed['exitCode'] == 0 and not observed['timedOut']
    assert type(observed['pid']) is int and observed['pid'] > 0
    assert read(folder / 'started.json') == dict(pid=observed['pid'], command=actor['command'])
    assert observed['command'] == actor['command'] and observed['selectedEnvironment'] == actor['environment']
    assert report == read(folder / 'stdout.txt') and actor['expectedAdapter'] in report['adapter'] and 'backend: Vulkan' in report['adapter']
    assert ('device_type: DiscreteGpu' if gpu == 'nvidia' else 'device_type: IntegratedGpu') in report['adapter']
    assert report['colors'] == 260 and [r['name'] for r in report['formats']] == names
    assert 'TEXTURE_ADAPTER_SPECIFIC_FORMAT_FEATURES' in report['requiredFeatures']
    arrays[gpu] = {}; raws[gpu] = {}
    for row in report['formats']:
        raw = (folder / (row['name'] + '.raw')).read_bytes(); values = struct.unpack('<1040f', raw)
        assert len(raw) == row['rawBytes'] == 4160 and row['width'] == 260 and row['height'] == 1
        assert row['rowPitch'] == 4352 and row['sampleCount'] == 4 and row['blend'] is False and row['format'] == 'Rgba32Float'
        assert all(math.isfinite(v) and 0 <= v <= 1 for v in values)
        arrays[gpu][row['name']] = values; raws[gpu][row['name']] = raw
assert receipt['actors'][0]['actualReport']['shader'] == receipt['actors'][1]['actualReport']['shader']


def decode(value):
    v = value / 255
    return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4


comparisons = {}; palette_rows = {}
for name in names:
    a, b = arrays['nvidia'][name], arrays['iris'][name]
    ra, rb = raws['nvidia'][name], raws['iris'][name]
    comparisons[name] = dict(bitDifferentTexels=sum(ra[i:i + 16] != rb[i:i + 16] for i in range(0, 4160, 16)),
        bitDifferentFields=sum(ra[i:i + 4] != rb[i:i + 4] for i in range(0, 4160, 4)),
        numericallyDifferentFields=sum(x != y for x, y in zip(a, b)),
        maximumAbsoluteDifference=max(abs(x - y) for x, y in zip(a, b)),
        meanAbsoluteDifference=sum(abs(x - y) for x, y in zip(a, b)) / 1040,
        alphaDifferentFields=sum(a[i] != b[i] for i in range(3, 1040, 4)))
    palette_rows[name] = [dict(id=colors[i]['id'], rgbaU8=colors[i]['rgbaU8'],
        nvidia=list(a[i * 4:i * 4 + 4]), iris=list(b[i * 4:i * 4 + 4])) for i in range(256, 260)]
cpu = {}
for gpu in arrays:
    cpu[gpu] = {}
    for source in ['unorm', 'srgb']:
        expected = [decode(v) if source == 'srgb' and channel != 3 else v / 255 for row in colors for channel, v in enumerate(row['rgbaU8'])]
        actual = arrays[gpu][source + '-load']
        cpu[gpu][source] = dict(maximumAbsoluteDifference=max(abs(a - b) for a, b in zip(actual, expected)),
            meanAbsoluteDifference=sum(abs(a - b) for a, b in zip(actual, expected)) / 1040)
intra = {gpu: {source: {mode: dict(bitEqual=raws[gpu][source + '-load'] == raws[gpu][source + '-' + mode],
    maximumAbsoluteDifference=max(abs(a - b) for a, b in zip(arrays[gpu][source + '-load'], arrays[gpu][source + '-' + mode])))
    for mode in ['nearest-center', 'linear-center']} for source in ['unorm', 'srgb']} for gpu in arrays}
result = dict(identity='r16-neutral-gpu-texture-sampling-audit/1', status='PASS_EXACT_TEXTURE_SAMPLING_MEASUREMENT_AUDIT_ONLY',
    cases=[dict(id=k, status='PASS') for k in ['byte-identical-neutral-and-original-palette-inputs', 'exact-current-standalone-dependencies',
        'two-terminal-owned-hardware-actors', 'twenty-complete-finite-four-sample-float-readbacks', 'independent-texture-load-and-filter-measurements']],
    hashes=hashes, changedInputs=[], failures=[], skips=[], actors=receipt['actors'], colors=260,
    frames=20, fullFloatFields=20800, sampleCount=4, crossAdapter=comparisons, originalPaletteMeasurements=palette_rows,
    intraAdapterTextureLoadVersusCenterSample=intra, cpuStandardTransferReference=cpu,
    cpuReferenceIsOriginalOracle=False, sourceSrgbIntegerLoadDifferenceObserved=comparisons['srgb-load']['numericallyDifferentFields'] > 0,
    originalNativeTestExecutions=0, productRebuilt=False, productCorrectionAdopted=False, originalOraclesTolerancesAndBudgetsChanged=False,
    originalSceneSpecificTextureContribution='NOT_CAUSALLY_ISOLATED', shaderLightingArithmeticAndRasterContribution='NOT_ISOLATED',
    StudioMemoryLeakRootCause='UNRESOLVED', actualPresentedFrames='NOT_RUN', qualification='NOT_RUN', formalAdmission=False,
    scope='Integer textureLoad isolates byte-source conversion without UV interpolation or lighting. '
        'Nearest/linear sampling measurements include driver filtering and coordinate arithmetic. '
        'Original four palette texels included byte-for-byte;does not reproduce full original scene,identify historical baseline hardware,prove driver defect,change image tolerance or qualify StudioGPU/RSS.')
with (out / 'audit-result.json').open('x', encoding='utf8') as stream: json.dump(result, stream, indent=2)
print(json.dumps(dict(status=result['status'], colors=260, frames=20, crossAdapter=comparisons,
    originalPaletteIntegerLoad=palette_rows['srgb-load'], intraAdapterTextureLoadVersusCenterSample=intra)))
