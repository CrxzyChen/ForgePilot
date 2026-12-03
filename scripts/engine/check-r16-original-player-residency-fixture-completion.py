"""Audit two unchanged original tests after restoring omitted neutral GLB files."""
import ast
import copy
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
config = Path(sys.argv[1]).resolve()
policy = json.loads(config.read_text(encoding='utf8'))
hashes = {}


def read(path):
    return json.loads(Path(path).read_text(encoding='utf8'))


def digest(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def bind(path, expected):
    path = str((ROOT / path).resolve())
    assert digest(path) == expected, path
    assert path not in hashes or hashes[path] == expected
    hashes[path] = expected


def rgba(path):
    with Image.open(path) as image:
        return image.convert('RGBA').copy()


def pixels(first, second):
    a, b = rgba(first), rgba(second)
    assert a.size == b.size and a.tobytes() == b.tobytes(), (first, second)
    return dict(first=str(first), second=str(second), size=list(a.size), differingRgbaPixels=0)


for path, expected in policy['inputs'].items():
    bind(path, expected)
bind(config, digest(config))
receipt = read(policy['receipt'])
out = Path(policy['receipt']).parent
contract = read(out / 'contract.json')
bind(policy['receipt'], digest(policy['receipt']))
for key in ('hashes', 'artifactHashes'):
    for path, expected in receipt[key].items():
        bind(path, expected)
assert len(receipt['cases']) == 2 and not receipt['skips'] and not receipt['changedInputs']
assert receipt['formalAdmission'] is False and receipt['qualification'] == 'NOT_RUN'
assert receipt['productRebuilt'] is False and receipt['currentTestExecutableReused'] is True
binding = read(contract['testBuildBinding'])
assert len(binding['sourceHashes']) == 1682
assert binding['snapshot'] == contract['testExecutable'] and binding['sha256'] == contract['testExecutableSha256']
assert all(contract['inputs'][p] == h for p, h in binding['sourceHashes'].items())
ledger = read(ROOT / contract['originalLedger'])['cases'][2]['details']['originalRustIgnores']
assert len(ledger) == 112
assert [c['id'] for c in receipt['cases']] == [c['id'] for c in contract['cases']]
assert all(sum(r['target'] == 'player' and r['name'] == c['id'] for r in ledger) == 1 for c in receipt['cases'])
proof = read(policy['assertions'])
selected = [r for r in proof['proof'] if r['originId'] in contract['originalAssertionIds']]
assert len(selected) == 2 and sum(r['assertions'] for r in selected) == 12
assert all(r['beforeHash'] == r['afterHash'] for r in selected)
static = subprocess.run(['node', '--input-type=module', '-e',
    "import {retainedRustAssertions} from './scripts/engine/rust-preservation.ts'; const ids=JSON.parse(process.argv[1]);console.log(JSON.stringify(retainedRustAssertions().proof.filter(p=>ids.includes(p.originId))));",
    json.dumps(contract['originalAssertionIds'])], cwd=ROOT, capture_output=True, text=True, encoding='utf8', check=True, timeout=30)
assert json.loads(static.stdout) == selected
previous = read(contract['preservedFailedReceipt'])
assert [c['status'] for c in previous['cases']] == ['PASS', 'PASS', 'FAIL', 'PASS', 'FAIL', 'FAIL']
for index in (4, 5):
    assert previous['cases'][index]['exitCode'] == 101 and previous['cases'][index]['changedInputs'] == []
    error = (Path(previous['cases'][index]['artifactDirectory']) / 'stderr.txt').read_text(encoding='utf8')
    assert 'MODEL_RESOURCE_READ_FAILED: mesh part-0.glb' in error
provenance = read(out / 'fixture-provenance.json')
assert provenance['historicalProjectSdkAdmission'] is False and provenance['missingRootGlbCopies'] == 26
for row in provenance['copies']:
    bind(row['source'], row['sha256'])
    bind(row['copy'], row['sha256'])
    if row['originallyOmitted']:
        assert not Path(row['priorMissingCopy']).exists()
        assert row['sha256'] == row['originalReportedHash']
original, relocated = read(provenance['playbackSource']), read(contract['playbackFixture'])
reconstructed = copy.deepcopy(relocated)
assert len(original['frames']) == len(relocated['frames']) == 12
for a, b in zip(original['frames'], reconstructed['frames']):
    b['root'] = a['root']
assert reconstructed == original
reference = subprocess.run(['node', contract['referenceDriver'], str(out / 'contract.json')], cwd=ROOT,
                           capture_output=True, text=True, encoding='utf8', check=True, timeout=60)
assert json.loads(reference.stdout) == contract['expectedReference']
assert json.loads((out / 'reference-stdout.txt').read_text()) == contract['expectedReference']
tree = ast.parse(Path(policy['runner']).read_text(encoding='utf8'))
predicate = next(n.value for n in ast.walk(tree) if isinstance(n, ast.Assign) and len(n.targets) == 1
                 and isinstance(n.targets[0], ast.Name) and n.targets[0].id == 'passed')
code = compile(ast.Expression(predicate), policy['runner'], 'eval')
controls = []
for index, (case, item) in enumerate(zip(receipt['cases'], contract['cases'])):
    name = case['id']
    assert read(out / f'case-{index}-started.json') == dict(id=name, pid=case['pid'], command=case['command'])
    assert read(out / f'case-{index}.json') == case
    assert type(case['pid']) is int and case['pid'] > 0 and case['timedOut'] is False
    assert case['selectedEnvironment'] == item['environment'] and case['processMetadata'] == 'RECORDED_BY_DURABLE_COLLECTOR'
    assert case['command'] == [contract['testExecutable'], '--exact', name, '--ignored', '--nocapture', '--test-threads=1']
    text = (Path(case['artifactDirectory']) / 'stdout.txt').read_text(encoding='utf8')
    check = lambda value, exit_code=0: bool(eval(code, dict(re=re, text=value, name=name, exit_code=exit_code)))
    assert check(text, case['exitCode']) and case['nativeHarnessStatus'] == case['status'] == 'PASS'
    for key, value, exit_code in [('zero-tests', text.replace('running 1 test', 'running 0 tests'), 0),
        ('wrong-identity', text.replace(name, 'wrong_original_case'), 0),
        ('duplicate-identity', text + 'test ' + name + ' ... ok\n', 0),
        ('failed-count', text.replace('1 passed; 0 failed', '0 passed; 1 failed'), 0),
        ('ignored', text.replace('0 ignored', '1 ignored'), 0), ('nonzero-exit', text, 71)]:
        assert not check(value, exit_code)
        controls.append(dict(case=name, id=key, status='PASS'))
    raw = (Path(case['artifactDirectory']) / 'stderr.txt').read_text(encoding='utf8')
    adapter = [line for line in raw.splitlines() if line.startswith('animation-profile-adapter ')]
    accept = lambda lines: bool(lines) and all(re.search(r'device_type: (DiscreteGpu|IntegratedGpu)', s) for s in lines)
    assert adapter == case['actualAdapterRaw'] and accept(adapter) and case['hardwareAdapterAccepted'] is True
    for key, lines in [('missing-adapter', []), ('cpu-adapter', [s.replace('DiscreteGpu', 'Cpu').replace('IntegratedGpu', 'Cpu') for s in adapter]),
                       ('virtual-adapter', [s.replace('DiscreteGpu', 'VirtualGpu').replace('IntegratedGpu', 'VirtualGpu') for s in adapter])]:
        assert not accept(lines)
        controls.append(dict(case=name, id=key, status='PASS'))
assert receipt['failures'] == [] and receipt['status'] == 'PASS_TWO_ORIGINAL_FIXTURE_COMPLETION_IDENTITIES_ONLY'
pairs = []
native = out / 'case-0/native'
for materials in [1, 4, 8]:
    for tick in [0, 30]:
        pairs.append(pixels(native / f'm{materials}-t{tick}-old.png', native / f'm{materials}-t{tick}-new.png'))
assert not (native / 'invalid.png').exists() and not (native / 'changed.png').exists()
native = out / 'case-1/native'
data, frames = read(native / 'native-result.json'), read(contract['playbackFixture'])['frames']
assert data['status'] == 'PASS' and len(data['records']) == 24 and data['referencePoseTolerance'] == 1e-12 and data['pixelsExact'] is True
visible = []
for i, frame in enumerate(frames):
    a, b = data['records'][2 * i:2 * i + 2]
    m = frame['materials']
    assert a == dict(mode=frame['mode'], tick=frame['tick'], materials=m, cache=False, prepared=2 * m, reused=0)
    assert b == dict(mode=frame['mode'], tick=frame['tick'], materials=m, cache=True, prepared=2, reused=2 * (m - 1))
    first, second = native / f'frame-{i}-cache-false.png', native / f'frame-{i}-cache-true.png'
    pairs.append(pixels(first, second))
    image = rgba(first)
    assert image.size == (1280, 720)
    counts = [0, 0]
    for index, pixel in enumerate(image.get_flattened_data()):
        if pixel[2] > 80:
            counts[int(index % 1280 >= 640)] += 1
    assert min(counts) > 10000
    visible.append(dict(frame=i, bluePixels=counts))
for path, expected in hashes.items():
    assert digest(path) == expected, path
result = dict(identity=policy['identity'], status='PASS_TWO_CURRENT_ORIGINAL_FIXTURE_COMPLETION_IDENTITIES_ONLY',
    cases=[dict(id=name, status='PASS') for name in ['current-build-and-unchanged-original-body-assertions',
        'preserved-missing-file-failures-and-byte-identical-resource-completion', 'two-terminal-native-and-real-adapter-contexts',
        'eighteen-exact-pixel-pairs-and-current-reference-playback', 'false-execution-and-hardware-context-rejections']],
    selectedOriginalIgnoredIdentities=[dict(target='player', name=c['id']) for c in receipt['cases']],
    nativeOutcomes=receipt['cases'], originalAssertions=selected, originalHistoricalTestBodyMacroAssertions=12,
    nativeFailures=[], preservedPriorNativeFailures=[previous['cases'][i]['id'] for i in [4, 5]],
    fixtureProvenance=str(out / 'fixture-provenance.json'), originalReference=contract['expectedReference'],
    bindingIdentity=dict(pixelPairs=6, malformedBindingsRejected=24, samePathSourceChangesRejected=6,
                         metrics='ORIGINAL_BOUND_ASSERTIONS_NO_SEPARATE_ERROR_CODE_EXPORT'),
    playback=dict(records=data['records'], visible=visible, referencePoseTolerance=1e-12),
    imageComparisons=pairs, actualAdapterRaw=[s for c in receipt['cases'] for s in c['actualAdapterRaw']],
    receipt=policy['receipt'], originalDefaultSuiteIgnoredCount=112, historicalIgnoreLedgerPreserved=True,
    controls=controls, hashes=hashes, changedInputs=[], failures=[], skips=[],
    scope=contract['scope'], formalAdmission=False, qualification='NOT_RUN')
with Path(policy['output']).open('x', encoding='utf8') as stream:
    stream.write(json.dumps(result, indent=2) + '\n')
print(json.dumps(dict(status=result['status'], originalCases=2, auditCases=5, controls=len(controls),
                     hardwareContexts=len(result['actualAdapterRaw']), pixelPairs=len(pairs))))
