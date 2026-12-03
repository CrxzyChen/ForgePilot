"""Audit original GPU skin, shadow and sprite outputs without broad qualification."""
import ast
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys
from PIL import Image, __version__ as pillow_version

ROOT = Path(__file__).resolve().parents[2]
config = Path(sys.argv[1]).resolve()
policy = json.loads(config.read_text(encoding='utf8'))
hashes = {}
assert policy['PillowVersion'] == pillow_version


def digest(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def bind(path, expected):
    path = str((ROOT / path).resolve())
    assert digest(path) == expected, path
    hashes[path] = expected


def hardware(rows):
    return isinstance(rows, list) and bool(rows) and all(isinstance(row, str)
        and re.search(r'device_type: (DiscreteGpu|IntegratedGpu)(?:,| })', row) for row in rows)


for path, expected in policy['inputs'].items():
    bind(path, expected)
bind(config, digest(config))
receipt = json.loads(Path(policy['receipt']).read_text(encoding='utf8'))
assert receipt['status'] == 'PASS_SIX_ORIGINAL_RENDER_PIPELINE_IDENTITIES_ONLY'
assert len(receipt['cases']) == 6 and all(row['status'] == 'PASS' for row in receipt['cases'])
assert receipt['changedInputs'] == [] and receipt['formalAdmission'] is False
assert receipt['qualification'] == 'NOT_RUN' and receipt['productRebuilt'] is False
for key in ('hashes', 'artifactHashes'):
    for path, expected in receipt[key].items():
        bind(path, expected)
out = Path(policy['receipt']).parent
contract = json.loads((out / 'contract.json').read_text(encoding='utf8'))
assert [c['id'] for c in receipt['cases']] == [c['id'] for c in contract['cases']]
binding = json.loads(Path(contract['testBuildBinding']).read_text(encoding='utf8'))
assert binding['snapshot'] == contract['testExecutable'] and binding['sha256'] == contract['testExecutableSha256']
bind(binding['snapshot'], binding['sha256'])
assert all(contract['inputs'][path] == expected for path, expected in binding['sourceHashes'].items())
ledger = json.loads((ROOT / contract['originalLedger']).read_text(encoding='utf8'))['cases'][2]['details']['originalRustIgnores']
assert len(ledger) == 112
for case in receipt['cases']:
    assert sum(row['target'] == 'player' and row['name'] == case['id'] for row in ledger) == 1
proof = json.loads(Path(policy['assertions']).read_text(encoding='utf8'))
selected = [row for row in proof['proof'] if row['originId'] in policy['originalAssertionIds']]
assert len(selected) == 4 and sorted(r['assertions'] for r in selected) == [2, 4, 4, 14]
assert all(r['beforeHash'] == r['afterHash'] for r in selected)
static = subprocess.run(['node', '--input-type=module', '-e',
    "import {retainedRustAssertions} from './scripts/engine/rust-preservation.ts'; const ids=JSON.parse(process.argv[1]); console.log(JSON.stringify(retainedRustAssertions().proof.filter(p=>ids.includes(p.originId))));",
    json.dumps(policy['originalAssertionIds'])], cwd=ROOT, capture_output=True, text=True, encoding='utf8', check=True, timeout=30)
assert json.loads(static.stdout) == selected
# The two R15 sprite tests are not members of the historical 677-case proof.
assert policy['R15TestSourceBindingOnly'] == ['crates/player/src/native_sprite_gpu_tests.rs']
for path in policy['R15TestSourceBindingOnly']:
    key = str((ROOT / path).resolve())
    assert binding['sourceHashes'][key] == contract['inputs'][key]
tree = ast.parse(Path(policy['runner']).read_text(encoding='utf8'))
predicate = next(n.value for n in ast.walk(tree) if isinstance(n, ast.Assign) and len(n.targets) == 1
    and isinstance(n.targets[0], ast.Name) and n.targets[0].id == 'passed')
code = compile(ast.Expression(predicate), policy['runner'], 'eval')
controls = []
for index, (case, item) in enumerate(zip(receipt['cases'], contract['cases'])):
    name = case['id']
    folder = Path(case['artifactDirectory'])
    text = (folder / 'stdout.txt').read_text(encoding='utf8')
    stderr = (folder / 'stderr.txt').read_text(encoding='utf8')
    assert case['selectedEnvironment'] == item['environment']
    assert case['command'] == [contract['testExecutable'], '--exact', name, '--ignored', '--nocapture', '--test-threads=1']
    assert case['adapterLog'] == item['adapterLog']
    if item['adapterLog'] == 'SKIN_STDOUT':
        actual = ['skin adapter: ' + row for row in re.findall(r'(?:^|\.\.\. )skin adapter: ([^\r\n]+)', text, re.M)]
        assert case['actualAdapterRaw'] == actual and len(actual) == 1
        assert all(re.fullmatch(r'skin adapter: .+ (Vulkan|Dx12|Gl|Metal) (DiscreteGpu|IntegratedGpu)', row) for row in actual)
        assert 'PASS real GPU skinning: 4161 vertices' in text
        assert case['nativeOutputRoots'] == []
    else:
        assert case['actualAdapterRaw'] == [line for line in stderr.splitlines() if line.startswith('animation-profile-adapter ')]
        assert len(case['actualAdapterRaw']) == (2 if index == 5 else 1)
        assert hardware(case['actualAdapterRaw'])
        assert len(case['nativeOutputRoots']) == 1
    assert case['hardwareAdapterAccepted'] is True
    assert type(case['pid']) is int and case['pid'] > 0 and case['exitCode'] == 0
    assert case['timedOut'] is False and case['processMetadata'] == 'RECORDED_BY_DURABLE_COLLECTOR'
    bind(out / f'case-{index}.json', receipt['artifactHashes'][str(out / f'case-{index}.json')])
    bind(out / f'case-{index}-started.json', receipt['artifactHashes'][str(out / f'case-{index}-started.json')])
    bind(out / f'case-{index}-resumed.json', receipt['artifactHashes'][str(out / f'case-{index}-resumed.json')])
    assert json.loads((out / f'case-{index}.json').read_text(encoding='utf8')) == case
    started = json.loads((out / f'case-{index}-started.json').read_text(encoding='utf8'))
    fixed = str(ROOT / 'artifacts' / f"p48-native-skin-{case['pid']}") if index == 1 else None
    assert started == dict(id=name, pid=case['pid'], command=case['command'], createdSuspended=True, fixedOutput=fixed, fixedOutputAlreadyExists=False)
    assert json.loads((out / f'case-{index}-resumed.json').read_text(encoding='utf8')) == dict(pid=case['pid'], ntstatus=0)
    check = lambda value, exit_code=0: bool(eval(code, dict(re=re, text=value, name=name, exit_code=exit_code)))
    assert check(text, case['exitCode'])
    for key, value, exit_code in [
        ('zero-test-success', text.replace('running 1 test', 'running 0 tests'), 0),
        ('wrong-original-identity', text.replace(name, 'wrong_original_case'), 0),
        ('duplicate-original-identity', text + 'test ' + name + ' ... ok\n', 0),
        ('failed-test-count', text.replace('1 passed; 0 failed', '0 passed; 1 failed'), 0),
        ('ignored-not-executed', text.replace('0 ignored', '1 ignored'), 0),
        ('positive-stdout-nonzero-exit', text, 71),
    ]:
        assert not check(value, exit_code)
        controls.append(dict(case=name, id=key, status='PASS'))
for key, rows in [('no-adapter', []), ('CPU-adapter', ['device_type: Cpu']), ('unknown-adapter', ['adapter unknown'])]:
    assert not hardware(rows)
    controls.append(dict(id=key, status='PASS'))


def skin_hardware(rows):
    return bool(rows) and all(re.fullmatch(r'skin adapter: .+ (Vulkan|Dx12|Gl|Metal) (DiscreteGpu|IntegratedGpu)', row) for row in rows)


for key, rows in [('no-skin-adapter', []), ('CPU-skin-adapter', ['skin adapter: software Vulkan Cpu']), ('malformed-skin-adapter', ['skin adapter: DiscreteGpu'])]:
    assert not skin_hardware(rows)
    controls.append(dict(id=key, status='PASS'))


def output(index):
    case = receipt['cases'][index]
    item = contract['cases'][index]
    path = Path(case['nativeOutputRoots'][0]).resolve()
    text = (Path(case['artifactDirectory']) / 'stdout.txt').read_text(encoding='utf8')
    match = re.search(r'(?:^|\.\.\. )' + re.escape(item['outputMarker']) + r'([^\r\n]+)', text, re.M)
    assert match and Path(match.group(1).split('; darkened pixels:')[0]).resolve() == path
    if index == 1:
        assert path == ROOT / 'artifacts' / f"p48-native-skin-{case['pid']}"
    elif index in (2, 3):
        assert path.parent == Path(item['environment']['TEMP']).resolve()
        assert re.fullmatch(re.escape(item['outputPrefix']) + str(case['pid']) + r'-\d+', path.name)
    else:
        assert path.parent == ROOT / item['outputParent']
        assert re.fullmatch('run-' + str(case['pid']) + r'-\d+', path.name)
    return path


def pixels(path, size):
    bind(path, receipt['artifactHashes'][str(path)])
    with Image.open(path) as image:
        assert image.size == size
        return image.convert('RGBA').tobytes()


def data(path):
    bind(path, receipt['artifactHashes'][str(path)])
    return json.loads(path.read_text(encoding='utf8'))


comparisons = []
skin = output(1)
skin_images = []
for tick in (0, 30, 60):
    a, b = skin / f'gpu-{tick}.png', skin / f'cpu-{tick}.png'
    actual, expected = pixels(a, (256, 256)), pixels(b, (256, 256))
    channels = sum(abs(x-y) > 2 for x, y in zip(actual, expected))
    assert channels < 100
    comparisons.append(dict(first=str(a), second=str(b), comparison='ORIGINAL_RGBA_CHANNEL_DELTA_GT_TWO_COUNT_LT100',
                            channelsOverTwo=channels, size=[256, 256]))
    skin_images.append(actual)
deformed = sum(skin_images[0][i:i+4] != skin_images[2][i:i+4] for i in range(0, len(skin_images[0]), 4))
assert deformed > 1000
depth = output(2)
depth_samples = []
for name, expected in [('opaque', [128, 128]), ('mask', [128, 255]), ('factor-hidden', [255, 255]),
                       ('back-culled', [255, 255]), ('mirror-back', [255, 255])]:
    raw = pixels(depth / f'{name}.png', (256, 256))
    samples = [list(raw[4*(128*256+x):4*(128*256+x)+4]) for x in (80, 176)]
    assert samples == [[v, v, v, 255] for v in expected]
    depth_samples.append(dict(name=name, left=samples[0], right=samples[1]))
receiver = output(3)
receiver_images = {name: pixels(receiver / f'{name}.png', (256, 256))
                   for name in ('off', 'on', 'ambient-off', 'ambient-on', 'off-again')}
darkened = sum(receiver_images['off'][i] - receiver_images['on'][i] > 20 for i in range(0, 256*256*4, 4))
assert darkened > 500
text = (Path(receipt['cases'][3]['artifactDirectory']) / 'stdout.txt').read_text(encoding='utf8')
reported_darkened = re.findall(r'; darkened pixels: (\d+)', text)
assert reported_darkened == [str(darkened)]
for a, b in [('ambient-off', 'ambient-on'), ('off', 'off-again')]:
    assert receiver_images[a] == receiver_images[b]
    comparisons.append(dict(first=str(receiver / f'{a}.png'), second=str(receiver / f'{b}.png'),
                            comparison='EXACT_RGBA_BYTES', differingRgbaPixels=0, size=[256, 256]))
atlas_root = output(4)
atlas = data(atlas_root / 'result.json')
assert atlas['status'] == 'PASS'
assert atlas['invalidDecodedBounds'] == 'REJECTED_NO_CAPTURE'
assert atlas['sourceAdmission'] == 'UNAVAILABLE' and atlas['full64SpriteFixture'] == atlas['performanceQualification'] == 'NOT_RUN'
assert [r['name'] for r in atlas['samples']] == ['one-pixel', 'legacy-normalized', 'full-affine']
for row in atlas['samples']:
    path = atlas_root / (row['name'] + '.png')
    assert Path(row['capture']).resolve() == path and row['actualGpu'] is True
    raw = pixels(path, (128, 128))
    offset = 4*(64*128+64)
    center = list(raw[offset:offset+4])
    assert center == row['center']
    if row['name'] == 'legacy-normalized':
        assert center[0] < 4 and center[2] > 240
    else:
        assert center[0] > 240 and center[1] < 4 and center[2] < 4
assert not (atlas_root / 'invalid-must-not-exist.png').exists()
sprite_root = output(5)
sprites = data(sprite_root / 'result.json')
assert sprites['status'] == 'PASS' and type(sprites['sprites']) is int and sprites['sprites'] == 64
assert sprites['qualification'] == 'PRIVATE_CACHE_NOT_FULL_FRAME_PERFORMANCE'
for key, expected in [('cold', (128, 0, 128, 5120)), ('stable', (128, 0, 128, 5120)),
                      ('changed', (128, 0, 130, 5200)), ('released', (128, 128, 130, 5200)),
                      ('rebuilt', (128, 0, 128, 5120))]:
    row = sprites[key]
    assert set(row) == {'bufferAllocations', 'bufferReleases', 'outputUploads', 'outputBytes'}
    assert all(type(row[k]) is int for k in row)
    assert tuple(row[k] for k in ('bufferAllocations', 'bufferReleases', 'outputUploads', 'outputBytes')) == expected
assert type(sprites['unchangedTextureReadsAndUploads']) is int and sprites['unchangedTextureReadsAndUploads'] == 0
sprite_images = {name: pixels(sprite_root / f'{name}.png', (128, 128)) for name in ('cold', 'stable', 'changed', 'rebuilt')}
assert sprite_images['cold'] == sprite_images['stable']
assert sprite_images['changed'] == sprite_images['rebuilt']
assert sprite_images['changed'] != sprite_images['stable']
for a, b in [('cold', 'stable'), ('changed', 'rebuilt')]:
    comparisons.append(dict(first=str(sprite_root / f'{a}.png'), second=str(sprite_root / f'{b}.png'),
                            comparison='EXACT_RGBA_BYTES', differingRgbaPixels=0, size=[128, 128]))
for path, expected in hashes.items():
    assert digest(path) == expected, path
result = dict(identity=policy['identity'], status='PASS_SIX_CURRENT_ORIGINAL_SKIN_SHADOW_SPRITE_IDENTITIES_ONLY',
    cases=[dict(id='current-build-six-original-ignore-identities-24-historical-macros-R15-source-bound', status='PASS'),
           dict(id='six-durable-processes-seven-hardware-adapters-original-output-ownership', status='PASS'),
           dict(id='original4161-vertex-analytic-assertions-and-three-rendered-skin-reference-pairs', status='PASS'),
           dict(id='original-depth-sample-captures-and-direct-light-only-shadow-output', status='PASS'),
           dict(id='original-pixel-atlas-affine-invalid-bounds-and64-sprite-lifecycle-output', status='PASS'),
           dict(id='42-false-execution-or-adapter-rejections', status='PASS')],
    receipt=policy['receipt'], originalAssertions=selected, R15TestSourceBindingOnly=policy['R15TestSourceBindingOnly'],
    R15AssertionMacroCount='NOT_CLAIMED_FROM_HISTORICAL_677_PROOF',
    analyticSkinReadback='ORIGINAL_BOUND_14_MACRO_ASSERTIONS_4161_VERTICES_THREE_TICKS_NO_SEPARATE_RAW_READBACK_EXPORT',
    skinVisibleDeformationPixels=deformed, depthSamples=depth_samples,
    depthFloatReadback='ORIGINAL_BOUND_ASSERTIONS_ONLY_PNG_IS_QUANTIZED_NOT_FLOAT_TOLERANCE_MEASUREMENT',
    receiverDarkenedPixels=darkened, atlas=atlas, spriteInstances=sprites, imageComparisons=comparisons,
    originalSpriteTextureCounterScope='PRODUCER_LITERAL_ZERO_AND_STATIC_RESOURCE_WORK_ASSERTIONS_TEXTURE_WORK_NOT_SEPARATELY_EXPORTED',
    actualAdapterRaw=[row for c in receipt['cases'] for row in c['actualAdapterRaw']],
    selectedOriginalIgnoredIdentities=[dict(target='player', name=c['id']) for c in receipt['cases']],
    controls=controls, hashes=hashes, changedInputs=[], failures=[], skips=[], scope=contract['scope'],
    originalDefaultSuiteIgnoredCount=112, historicalIgnoreLedgerPreserved=True, formalAdmission=False, qualification='NOT_RUN')
output_path = Path(policy['output'])
assert not output_path.exists()
output_path.write_text(json.dumps(result, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(status=result['status'], receipt=str(output_path), nativeCases=6, auditCases=6,
                     controls=len(controls), originalHistoricalMacros=24, hardwareAdapters=7, imageComparisons=len(comparisons))))
