"""Audit five passes and one preserved failure without promoting the mixed batch."""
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
assert policy['PillowVersion'] == pillow_version
hashes = {}


def digest(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def bind(path, expected):
    path = str((ROOT / path).resolve())
    assert digest(path) == expected, path
    hashes[path] = expected


def hardware_adapters(rows):
    return isinstance(rows, list) and bool(rows) and all(isinstance(row, str)
        and re.search(r'device_type: (DiscreteGpu|IntegratedGpu)', row) for row in rows)


def exact_integer(value, expected):
    assert type(value) is int and value == expected


def work_triplet(row, expected):
    for key in ('read_attempts', 'decoded_models', 'gpu_uploads'):
        exact_integer(row[key], expected)


for path, expected in policy['inputs'].items():
    bind(path, expected)
bind(config, digest(config))
receipt = json.loads(Path(policy['receipt']).read_text(encoding='utf8'))
assert receipt['status'] == 'MIXED_FIVE_PASS_ONE_FAILED_ORIGINAL_CACHE_RESIDENCY_IDENTITIES'
assert len(receipt['cases']) == 6
assert [c['status'] for c in receipt['cases']] == ['PASS', 'PASS', 'PASS', 'FAIL', 'PASS', 'PASS']
assert receipt['changedInputs'] == receipt['skips'] == []
assert receipt['failures'] == [receipt['cases'][3]['id']]
assert receipt['metadataLimitation'] == 'FIRST_FOUR_PIDS_AND_NATIVE_EXIT_CODES_NOT_PERSISTED_BY_V1'
assert receipt['formalAdmission'] is False and receipt['qualification'] == 'NOT_RUN'
assert receipt['currentTestExecutableReused'] and receipt['productRebuilt'] is False
for key in ('hashes', 'artifactHashes'):
    for path, expected in receipt[key].items():
        bind(path, expected)
out = Path(policy['receipt']).parent
contract = json.loads((out / 'contract.json').read_text(encoding='utf8'))
assert [c['id'] for c in receipt['cases']] == [c['id'] for c in contract['cases']]
bind(contract['testExecutable'], contract['testExecutableSha256'])
binding = json.loads(Path(contract['testBuildBinding']).read_text(encoding='utf8'))
assert binding['snapshot'] == contract['testExecutable'] and binding['sha256'] == contract['testExecutableSha256']
assert all(contract['inputs'][path] == expected for path, expected in binding['sourceHashes'].items())
ledger = json.loads((ROOT / contract['originalLedger']).read_text(encoding='utf8'))['cases'][2]['details']['originalRustIgnores']
assert len(ledger) == 112
for case in receipt['cases']:
    assert sum(row['target'] == 'player' and row['name'] == case['id'] for row in ledger) == 1
proof = json.loads(Path(policy['assertions']).read_text(encoding='utf8'))
selected = [row for row in proof['proof'] if row['originId'] in policy['originalAssertionIds']]
assert len(selected) == 6 and sorted(row['assertions'] for row in selected) == [6, 16, 17, 24, 28, 28]
assert all(row['beforeHash'] == row['afterHash'] for row in selected)
static = subprocess.run(['node', '--input-type=module', '-e',
    "import {retainedRustAssertions} from './scripts/engine/rust-preservation.ts'; const ids=JSON.parse(process.argv[1]); console.log(JSON.stringify(retainedRustAssertions().proof.filter(p=>ids.includes(p.originId))));",
    json.dumps(policy['originalAssertionIds'])], cwd=ROOT, capture_output=True, text=True, encoding='utf8', check=True, timeout=30)
assert json.loads(static.stdout) == selected
tree = ast.parse(Path(policy['runner']).read_text(encoding='utf8'))
# V1 aborts only after recording stdout/stderr and asserting the actual child outcome.
assert any(isinstance(n, ast.Assert) and isinstance(n.test, ast.Name) and n.test.id == 'passed' for n in ast.walk(tree))
continuation = json.loads((out / 'continuation-result.json').read_text(encoding='utf8'))
assert continuation['status'] == 'PASS_TWO_ORIGINAL_CONTINUATION_CASES_ONLY'
assert continuation['cases'] == receipt['cases'][4:]
for index in range(4):
    assert receipt['cases'][index]['pid'] is None and receipt['cases'][index]['exitCode'] is None
    assert receipt['cases'][index]['processMetadata'] == 'NOT_PERSISTED_BY_V1'
    assert receipt['cases'][index]['exitCodeInference'] == (0 if index < 3 else None)
for case in receipt['cases'][4:]:
    assert type(case['pid']) is int and case['pid'] > 0
    assert case['exitCode'] == 0 and case['timedOut'] is False
    assert case['processMetadata'] == 'RECORDED_BY_CONTINUATION_COLLECTOR'
predicate = next(n.value for n in ast.walk(tree) if isinstance(n, ast.Assign) and len(n.targets) == 1
    and isinstance(n.targets[0], ast.Name) and n.targets[0].id == 'passed')
code = compile(ast.Expression(predicate), policy['runner'], 'eval')
controls = []
for case, item in zip(receipt['cases'], contract['cases']):
    name = case['id']
    folder = Path(case['artifactDirectory'])
    text = (folder / 'stdout.txt').read_text(encoding='utf8')
    stderr = (folder / 'stderr.txt').read_text(encoding='utf8')
    assert case['selectedEnvironment'] == item['environment']
    assert case['command'] == [contract['testExecutable'], '--exact', name, '--ignored', '--nocapture', '--test-threads=1']
    assert case['actualAdapterRaw'] == [line for line in stderr.splitlines() if line.startswith('animation-profile-adapter ')]
    if item['hardwareGpu']:
        assert hardware_adapters(case['actualAdapterRaw'])
    else:
        assert case['actualAdapterRaw'] == []
    check = lambda value, exit_code=0: bool(eval(code, dict(re=re, text=value, name=name, exit_code=exit_code)))
    if case['status'] == 'FAIL':
        def failed(value):
            return (value.count('running 1 test') == 1
                and value.count('test ' + name + ' ... FAILED') == 1
                and re.search(r'test result: FAILED\. 0 passed; 1 failed; 0 ignored; 0 measured; \d+ filtered out;', value))
        assert failed(text) and not check(text, 0)
        assert 'STATIC_RESOURCE_GPU_BUDGET_EXCEEDED' in stderr
        assert 'animation_revision_test.rs:94:26' in stderr
        for key, value in [('zero-test-failure', text.replace('running 1 test', 'running 0 tests')),
            ('wrong-failed-identity', text.replace(name, 'wrong_original_case')),
            ('duplicate-failed-identity', text + 'test ' + name + ' ... FAILED\n'),
            ('wrong-failed-count', text.replace('0 passed; 1 failed', '1 passed; 0 failed')),
            ('ignored-failure', text.replace('0 ignored', '1 ignored'))]:
            assert not failed(value)
            controls.append(dict(case=name, id=key, status='PASS'))
        continue
    actual_or_inferred_exit = case['exitCode'] if case['exitCode'] is not None else case['exitCodeInference']
    assert check(text, actual_or_inferred_exit)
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
    assert not hardware_adapters(rows)
    controls.append(dict(id=key, status='PASS'))


def native(path):
    path = out / path
    assert str(path) in receipt['artifactHashes']
    return json.loads(path.read_text(encoding='utf8'))


def pixels(path):
    path = out / path
    assert str(path) in receipt['artifactHashes']
    with Image.open(path) as image:
        size = image.size
        raw = image.convert('RGBA').tobytes()
    return size, raw


accounting = native('case-1/native/gpu-accounting.json')
assert accounting['result'] == 'PASS'
assert type(accounting['prototypePayloadBytes']) is int and accounting['prototypePayloadBytes'] > 0
exact_integer(accounting['twoActorsUniquePayloadBytes'], accounting['prototypePayloadBytes'])
exact_integer(accounting['sharedTextureAllocations'], 2)
exact_integer(accounting['releasePayloadBytes'], 0)
exact_integer(accounting['mixedStandaloneTextureBytes'], 16)
for key in ('dynamicBufferIsolated', 'budgetRejectedBeforeUpload', 'unusedPrototypeReclaimed'):
    assert accounting[key] is True
owned = native('case-1/native/selected-owned-skin-parity.json')
assert owned['result'] == 'PASS'
exact_integer(owned['actualGpuComparisons'], 5)
exact_integer(owned['invalidInputsRejected'], 5)
for key in ('exactGpuBounds', 'firstValidationPreserved', 'arcOwnersImmutableWhileCached',
            'entryAndBytePressureUncached', 'frameOwnersReleased', 'originalCaseIdentityAndIgnorePreserved'):
    assert owned[key] is True

source = native('case-2/native/gpu-result.json')
assert source['result'] == 'PASS'
for key, expected in {'actors': 2, 'materialsPerActor': 4, 'width': 1280, 'height': 720,
    'cachedFrames': 18, 'warmParses': 0, 'coldParses': 2, 'residentHits': 16, 'pixelDifference': 0,
    'coldModelDecodes': 8, 'warmModelDecodes': 0, 'residentModelHits': 64,
    'coldStaticUploads': 8, 'warmStaticUploads': 0, 'staticPrototypeHits': 136,
    'uncachedStaticUploads': 16, 'prototypeCountPerCachedFrame': 4,
    'recoveryGeneration': 2, 'recoveryUploads': 4, 'recoveryPixelDifference': 0,
    'releaseEntries': 0, 'releaseSourceBytes': 0}.items():
    exact_integer(source[key], expected)
assert source['releaseModels'] == [0, 0, 0] and all(type(v) is int for v in source['releaseModels'])
for key in ('invalidInstanceRejected', 'changedSourceRejected', 'changedModelRejected',
            'drawBoundsIsolated', 'payloadDeduplicated'):
    assert source[key] is True
pixel_pairs = []
for tick in (0, 30):
    first = f'case-2/native/cached-{tick}.png'
    second = f'case-2/native/reference-{tick}.png'
    a, b = pixels(first), pixels(second)
    assert a[0] == b[0] == (1280, 720) and a[1] == b[1]
    pixel_pairs.append(dict(first=first, second=second, size=[1280, 720], differingRgbaPixels=0))
# Confirm the actual recovery filename from the unchanged original test source.
recovered = [path for path in (out / 'case-2/native').glob('*.png') if 'recover' in path.name]
assert len(recovered) == 1
recovery_pair = pixels(recovered[0].relative_to(out))
assert recovery_pair == pixels('case-2/native/cached-0.png')
pixel_pairs.append(dict(first='case-2/native/cached-0.png', second=recovered[0].relative_to(out).as_posix(),
                        size=[1280, 720], differingRgbaPixels=0))

# The ordinary branch finished before the exact-fit branch failed. Do not create a missing closure receipt.
assert not (out / 'case-3/native/closure.json').exists()
assert sorted(p.name for p in (out / 'case-3/native').glob('exact-fit-*.png')) == ['exact-fit-reference.png']
ordinary_work = native('case-3/native/ordinary-work.json')
for key, expected in {'budget': 402653184, 'gpuUploads': 5, 'modelDecodes': 5,
                      'payload': 92224, 'sourceParses': 1}.items():
    exact_integer(ordinary_work[key], expected)
base = pixels('case-3/native/ordinary-reference.png')
assert base[0] == (1280, 720)
candidates = sorted(p for p in (out / 'case-3/native').glob('ordinary-*.png') if not p.name.endswith('-reference.png'))
assert len(candidates) == 4
for path in candidates:
    assert pixels(path.relative_to(out)) == base
    pixel_pairs.append(dict(first='case-3/native/ordinary-reference.png', second=path.relative_to(out).as_posix(),
                            size=[1280, 720], differingRgbaPixels=0))
closure = dict(status='FAIL_EXACT_FIT_ORIGINAL_ASSET_ONLY_LIMIT', ordinaryWork=ordinary_work,
    ordinaryPixelPairs=4, exactFitRevisedFrame='FAILED_BEFORE_CAPTURE', completeClosureReceipt='NOT_WRITTEN',
    exactFitTotalChargedBytes='NOT_EXPORTED', qualification='NOT_RUN')

texture = native('case-4/native/texture-async/result.json')
assert texture['status'] == 'PASS' and texture['qualification'] == 'NOT_RUN'
exact_integer(texture['residentBytes'], 0)
exact_integer(texture['work']['gpu_uploads'], 2)
size, raw = pixels('case-4/native/texture-async/sprites.png')
assert size == (256, 256)
for x, y in [(64, 128), (192, 128)]:
    offset = 4 * (y * 256 + x)
    assert list(raw[offset:offset + 4]) == [20, 180, 100, 255]

embedded = native('case-5/native/glb-image/result.json')
assert embedded['status'] == 'PASS' and embedded['qualification'] == 'NOT_RUN'
work_triplet(embedded['cold'], 1)
work_triplet(embedded['warm'], 1)
exact_integer(embedded['remainingMeshes'], 0)
size, raw = pixels('case-5/native/glb-image/green.png')
assert size == (256, 256)
green = sum(raw[i+1] > min(raw[i]+30,255) and raw[i+1] > min(raw[i+2]+30,255)
            for i in range(0,len(raw),4))
assert type(embedded['greenPixels']) is int and embedded['greenPixels'] == green > 100
for path, expected in hashes.items():
    assert digest(path) == expected, path
result = dict(identity=policy['identity'], status='PASS_EVIDENCE_AUDIT_OF_FIVE_NATIVE_PASSES_AND_ONE_NATIVE_FAILURE',
    cases=[dict(id='current-build-binding-original-identities-preserved-assertions', status='PASS'),
           dict(id='six-original-outcomes-five-pass-one-fail-with-missing-v1-process-metadata-explicit', status='PASS'),
           dict(id='source-and-ordinary-revision-pixels-with-exact-fit-failure-preserved', status='PASS'),
           dict(id='actual-background-texture-and-embedded-image-reconstruction', status='PASS'),
           dict(id='thirty-eight-false-outcome-or-adapter-rejections', status='PASS')],
    receipt=policy['receipt'], originalAssertions=selected, gpuAccounting=accounting,
    selectedOwnedSkinParity=owned, sourceResidency=source, revisionClosure=closure,
    textureAsync=texture, embeddedImage=embedded, reconstructedGreenPixels=green, pixelPairs=pixel_pairs,
    actualAdapterRaw=[row for c in receipt['cases'] for row in c['actualAdapterRaw']],
    selectedOriginalIgnoredIdentities=[dict(target='player', name=c['id']) for c in receipt['cases']],
    originalDefaultSuiteIgnoredCount=112, historicalIgnoreLedgerPreserved=True,
    nativeOutcomes=[dict(id=c['id'], status=c['status']) for c in receipt['cases']],
    nativeFailurePreserved=receipt['failures'], metadataLimitation=receipt['metadataLimitation'],
    controls=controls, hashes=hashes, changedInputs=[], failures=[], skips=[],
    scope=contract['scope'], formalAdmission=False, qualification='NOT_RUN')
path = Path(policy['output'])
assert not path.exists()
path.write_bytes((json.dumps(result, indent=2) + '\n').encode('utf8'))
print(json.dumps(dict(status=result['status'], receipt=str(path), originalCases=6, nativePassed=5, nativeFailed=1, cases=5,
                     controls=len(controls), originalMacroAssertions=119, pixelPairs=len(pixel_pairs))))

