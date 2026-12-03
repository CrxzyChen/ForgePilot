"""Verify real original test execution and reconstruct native GPU geometry."""
import ast
import copy
import hashlib
import json
import math
from pathlib import Path
import re
import subprocess
import sys
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
config_path = Path(sys.argv[1]).resolve()
policy = json.loads(config_path.read_text(encoding='utf8'))
hashes = {}


def digest(p):
    with Path(p).open('rb') as stream: return hashlib.file_digest(stream, 'sha256').hexdigest()


def bind(p, expected):
    p = str((ROOT / p).resolve()); assert digest(p) == expected, p; hashes[p] = expected


def validate_gpu(reported, reconstructed, adapter, dimensions):
    assert dimensions == [(256, 256), (256, 256)]
    assert len(reconstructed['foreground']) == 2 and all(type(v) is int and v >= 400 for v in reconstructed['foreground'])
    assert type(reported['union']) is int and type(reported['intersection']) is int
    assert type(reported['iou']) in (int, float) and math.isfinite(reported['iou'])
    assert reported['union'] == reconstructed['union'] > 0
    assert reported['intersection'] == reconstructed['intersection']
    assert reported['iou'] == reconstructed['iou'] >= .995
    assert reported['status'] == 'PASS' and reported['qualification'] == 'NOT_RUN'
    assert len(adapter) == 1 and re.search(r'device_type: (DiscreteGpu|IntegratedGpu)', adapter[0])
    assert 'device_type: Cpu' not in adapter[0]


for p, h in policy['inputs'].items(): bind(p, h)
bind(config_path, digest(config_path))
receipt = json.loads((ROOT / policy['receipt']).read_text(encoding='utf8'))
assert receipt['status'] == 'PASS_FOUR_ORIGINAL_IGNORED_PLAYER_IDENTITIES_SCOPE'
assert len(receipt['cases']) == 4 and all(c['status'] == 'PASS' for c in receipt['cases'])
assert receipt['changedInputs'] == receipt['failures'] == receipt['skips'] == []
assert receipt['currentTestExecutableReused'] and receipt['productRebuilt'] is False
for field in ['hashes', 'artifactHashes']:
    for p, h in receipt[field].items(): bind(p, h)
out = (ROOT / policy['receipt']).parent
contract = json.loads((out / 'contract.json').read_text(encoding='utf8'))
assert [c['id'] for c in contract['cases']] == [c['id'] for c in receipt['cases']]
assert receipt['reference'] == json.loads((out / 'reference-stdout.txt').read_text(encoding='utf8'))
assert receipt['reference'] == dict(status='PASS_CURRENT_TS_EXACT_FIXTURE_REFERENCES', blendCases=10,
                                  blendInvalid=3, reductionCases=4, qualityCases=5, noHistoricalProjectSdkAdmission=True)
assert contract['cases'][0]['environment']['AIGAME_ANIMATION_PROFILE'] == '1'
bind(contract['testExecutable'], contract['testExecutableSha256'])
base_binding = json.loads(Path(contract['testBuildBinding']).read_text(encoding='utf8'))
assert base_binding['snapshot'] == contract['testExecutable'] and base_binding['sha256'] == contract['testExecutableSha256']
assert all(contract['inputs'][p] == h for p, h in base_binding['sourceHashes'].items())
old = json.loads((ROOT / contract['originalLedger']).read_text(encoding='utf8'))['cases'][2]['details']['originalRustIgnores']
assert len(old) == 112
for case in receipt['cases']: assert sum(x['target'] == 'player' and x['name'] == case['id'] for x in old) == 1
proof = json.loads((ROOT / policy['assertions']).read_text(encoding='utf8'))
selected = [row for row in proof['proof'] if row['originId'] in policy['originalAssertionIds']]
assert len(selected) == 4 and sorted(row['assertions'] for row in selected) == [2, 4, 4, 9]
assert all(row['beforeHash'] == row['afterHash'] for row in selected)
static = subprocess.run(['node', '--input-type=module', '-e',
    "import {retainedRustAssertions} from './scripts/engine/rust-preservation.ts'; const ids=JSON.parse(process.argv[1]); console.log(JSON.stringify(retainedRustAssertions().proof.filter(p=>ids.includes(p.originId))));",
    json.dumps(policy['originalAssertionIds'])], cwd=ROOT, capture_output=True, text=True, encoding='utf8', check=True, timeout=30)
assert json.loads(static.stdout) == selected
tree = ast.parse((ROOT / policy['runner']).read_text(encoding='utf8'))
predicate = next(n.value for n in ast.walk(tree) if isinstance(n, ast.Assign)
                 and len(n.targets) == 1 and isinstance(n.targets[0], ast.Name) and n.targets[0].id == 'passed')
code = compile(ast.Expression(predicate), policy['runner'], 'eval')
controls = []
for case in receipt['cases']:
    name = case['id']; folder = Path(case['artifactDirectory']); text = (folder / 'stdout.txt').read_text(encoding='utf8')
    assert case['command'] == [contract['testExecutable'], '--exact', name, '--ignored', '--nocapture', '--test-threads=1']
    check = lambda s, exit_code=0: bool(eval(code, dict(re=re, text=s, name=name, exit_code=exit_code)))
    assert check(text, case['exitCode'])
    for key, changed, exit_code in [
        ('zero-test-success', text.replace('running 1 test', 'running 0 tests'), 0),
        ('wrong-original-identity', text.replace(name, 'wrong_original_case'), 0),
        ('duplicate-original-identity', text + 'test ' + name + ' ... ok\n', 0),
        ('failed-test-count', text.replace('1 passed; 0 failed', '0 passed; 1 failed'), 0),
        ('ignored-not-executed', text.replace('0 ignored', '1 ignored'), 0),
        ('positive-stdout-nonzero-exit', text, 71),
    ]:
        assert not check(changed, exit_code); controls.append(dict(case=name, id=key, status='PASS'))
pixels, masks, dimensions = [], [], []
for name in ['reference', 'affine']:
    with Image.open(out / 'gpu' / (name + '.png')) as loaded:
        im = loaded.convert('RGBA'); dimensions.append(im.size); rows = list(im.getdata()); pixels.append(rows)
    background = rows[0]
    masks.append([sum(abs(p[i] - background[i]) for i in range(3)) > 24 for p in rows])
intersection = sum(a and b for a, b in zip(*masks)); union = sum(a or b for a, b in zip(*masks))
reconstructed = dict(foreground=[sum(mask) for mask in masks], intersection=intersection, union=union,
                     iou=intersection / union, differingRgbaPixels=sum(a != b for a, b in zip(*pixels)))
reported = json.loads((out / 'gpu/gpu-result.json').read_text(encoding='utf8'))
adapter = receipt['cases'][0]['actualAdapterRaw']
validate_gpu(reported, reconstructed, adapter, dimensions)
for key, mutate in [
    ('bool-IoU', lambda value: value.update(iou=True)),
    ('nonfinite-IoU', lambda value: value.update(iou=float('nan'))),
    ('false-union', lambda value: value.update(union=1)),
    ('false-intersection', lambda value: value.update(intersection=1)),
    ('false-IoU', lambda value: value.update(iou=.998)),
]:
    changed = copy.deepcopy(reported); mutate(changed)
    try: validate_gpu(changed, reconstructed, adapter, dimensions)
    except AssertionError: controls.append(dict(id=key, status='PASS'))
    else: raise AssertionError(key)
for key, changed_adapter, changed_dimensions in [
    ('CPU-is-not-hardware-GPU', ['device_type: Cpu'], dimensions),
    ('unidentified-adapter', [], dimensions),
    ('missing-second-GPU-image', adapter, dimensions[:1]),
]:
    try: validate_gpu(reported, reconstructed, changed_adapter, changed_dimensions)
    except AssertionError: controls.append(dict(id=key, status='PASS'))
    else: raise AssertionError(key)
assert json.loads((out / 'fixture-reduction/native-derive-result.json').read_text(encoding='utf8')) == dict(
    passed=True, cases=4, sharedParity=True, inputUnchanged=True, invalidRejected=True)
assert json.loads((out / 'fixture-quality/native-quality-result.json').read_text(encoding='utf8')) == dict(
    passed=True, cases=5, sharedErrorParity=True, budgetAndMissingModelRejected=True)
for p, h in hashes.items(): assert digest(p) == h, p
result = dict(identity=policy['identity'], status='PASS_FOUR_CURRENT_ORIGINAL_IGNORED_IDENTITIES_ONLY',
              cases=[dict(id='current-build-binding-original-identities-and-preserved-assertions', status='PASS'),
                     dict(id='four-one-pass-zero-fail-zero-ignore-native-invocations', status='PASS'),
                     dict(id='current-TS-exact-neutral-reference-parity', status='PASS'),
                     dict(id='actual-native-hardware-GPU-geometry-reconstruction', status='PASS'),
                     dict(id='thirty-two-false-execution-or-GPU-admission-rejections', status='PASS')],
              receipt=policy['receipt'], originalAssertions=selected, geometry=reconstructed,
              actualAdapterRaw=adapter, originalReference=receipt['reference'],
              selectedOriginalIgnoredIdentities=[dict(target='player', name=c['id']) for c in receipt['cases']],
              originalDefaultSuiteIgnoredCount=112, historicalIgnoreLedgerPreserved=True,
              controls=controls, hashes=hashes, changedInputs=[], failures=[], skips=[],
              StudioGpuQualification='NOT_RUN', scope=contract['scope'], formalAdmission=False, qualification='NOT_RUN')
path = Path(policy['output']); assert not path.exists()
path.write_bytes((json.dumps(result, indent=2) + '\n').encode('utf8'))
print(json.dumps(dict(status=result['status'], receipt=str(path), originalCases=4, cases=5,
                     controls=len(controls), GPUgeometry=reconstructed)))
