"""Audit original frame pressure, hierarchy reuse and nonblocking GPU scenarios."""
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
        and re.search(r'device_type: (DiscreteGpu|IntegratedGpu)', row) for row in rows)


for path, expected in policy['inputs'].items():
    bind(path, expected)
bind(config, digest(config))
receipt = json.loads(Path(policy['receipt']).read_text(encoding='utf8'))
assert receipt['status'] == 'PASS_FOUR_ORIGINAL_FRAME_CASES_ONLY'
assert len(receipt['cases']) == 4 and all(row['status'] == 'PASS' for row in receipt['cases'])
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
assert len(selected) == 4 and sorted(r['assertions'] for r in selected) == [5, 5, 8, 10]
assert all(r['beforeHash'] == r['afterHash'] for r in selected)
static = subprocess.run(['node', '--input-type=module', '-e',
    "import {retainedRustAssertions} from './scripts/engine/rust-preservation.ts'; const ids=JSON.parse(process.argv[1]); console.log(JSON.stringify(retainedRustAssertions().proof.filter(p=>ids.includes(p.originId))));",
    json.dumps(policy['originalAssertionIds'])], cwd=ROOT, capture_output=True, text=True, encoding='utf8', check=True, timeout=30)
assert json.loads(static.stdout) == selected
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
    assert case['actualAdapterRaw'] == [line for line in stderr.splitlines() if line.startswith('animation-profile-adapter ')]
    assert item['hardwareGpu'] is (index >= 2)
    assert case['hardwareAdapterAccepted'] is True
    if item['hardwareGpu']:
        assert hardware(case['actualAdapterRaw'])
        assert len(case['actualAdapterRaw']) == (12 if index == 2 else 38)
    else:
        assert case['actualAdapterRaw'] == []
    assert type(case['pid']) is int and case['pid'] > 0 and case['exitCode'] == 0
    assert case['timedOut'] is False and case['processMetadata'] == 'RECORDED_BY_DURABLE_COLLECTOR'
    bind(out / f'case-{index}.json', receipt['artifactHashes'][str(out / f'case-{index}.json')])
    bind(out / f'case-{index}-started.json', receipt['artifactHashes'][str(out / f'case-{index}-started.json')])
    assert json.loads((out / f'case-{index}.json').read_text(encoding='utf8')) == case
    started = json.loads((out / f'case-{index}-started.json').read_text(encoding='utf8'))
    assert started == dict(id=name, pid=case['pid'], command=case['command'])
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


def data(path):
    path = out / path
    bind(path, receipt['artifactHashes'][str(path)])
    return json.loads(path.read_text(encoding='utf8'))


def pixels(path):
    path = out / path
    bind(path, receipt['artifactHashes'][str(path)])
    with Image.open(path) as image:
        assert image.size == (1280, 720)
        return image.convert('RGBA').tobytes()


provenance = json.loads((out / 'fixture-provenance.json').read_text(encoding='utf8'))
assert provenance['projection'] == 'ABSOLUTE_ROOT_RELOCATION_ONLY_ALL_OTHER_JSON_VALUES_IDENTICAL'
assert provenance['noHistoricalProjectSdkAdmission'] is True
for row in provenance['resourceCopies']:
    bind(row['source'], row['sha256'])
    bind(row['copy'], row['sha256'])
for label in ('frameBatch', 'nonblocking'):
    row = provenance[label]
    original = json.loads(Path(row['original']).read_text(encoding='utf8'))
    current = json.loads(Path(row['copy']).read_text(encoding='utf8'))
    if label == 'frameBatch':
        assert current['root'] == row['newRoot']
        current['root'] = row['oldRoot']
    else:
        assert len(current['frames']) == len(original['frames']) == 19
        assert sum(f['transparent'] is True for f in current['frames']) == 1
        inverse = {r['newRoot']: r['oldRoot'] for r in row['rootRelocations']}
        for frame in current['frames']:
            frame['root'] = inverse[frame['root']]
    assert current == original
pressure = data('case-0/native/pressure.json')
assert len(pressure) == 6
assert [r['case'] for r in pressure] == ['unchanged', 'changed', 'missing', 'reread-changed', 'entry-boundary', 'entry-overflow']
assert all(r['passed'] is True for r in pressure)
for row in pressure[:4]:
    assert type(row['retainedBytes']) is int and row['retainedBytes'] == 64 * 1024 * 1024
    assert type(row['inventoryEntries']) is int and row['inventoryEntries'] == 2
assert pressure[0]['verifyError'] is None and pressure[0]['repeatRejected'] is False
assert pressure[1]['verifyError'] == pressure[3]['verifyError'] == 'Animation dependency changed during frame preparation'
assert pressure[3]['repeatRejected'] is True
assert isinstance(pressure[2]['verifyError'], str) and pressure[2]['verifyError']
for row in pressure[4:]:
    assert type(row['inventoryEntries']) is int and row['inventoryEntries'] == 1024
assert pressure[4]['readError'] is None and pressure[4]['verifyError'] is None
assert pressure[5]['readError'] == pressure[5]['verifyError'] == 'ANIMATION_FRAME_DEPENDENCY_BUDGET_EXCEEDED'
hierarchy = data('case-2/native/native-result.json')
assert hierarchy['status'] == 'PASS' and hierarchy['pixelsExact'] is True
expected = [dict(materials=m, tick=t, cache=enabled, evaluated=2 if enabled else 2*m,
                 reused=2*(m-1) if enabled else 0) for m in (1, 4, 8) for t in (0, 30) for enabled in (False, True)]
assert hierarchy['records'] == expected
for row in hierarchy['records']:
    assert type(row['cache']) is bool
    assert all(type(row[k]) is int for k in ('materials', 'tick', 'evaluated', 'reused'))
pairs = []
reference_masks = {}
visible = []
for materials in (1, 4, 8):
    for tick in (0, 30):
        paths = [f'case-2/native/materials-{materials}-tick-{tick}-cache-{str(enabled).lower()}.png' for enabled in (False, True)]
        raw = pixels(paths[0])
        assert raw == pixels(paths[1])
        mask = bytes(raw[i+2] > 80 for i in range(0, len(raw), 4))
        counts = [sum(sum(mask[y*1280 + side*640:y*1280 + (side+1)*640]) for y in range(720)) for side in (0, 1)]
        assert all(count > 10000 for count in counts)
        visible.append(dict(materials=materials, tick=tick, left=counts[0], right=counts[1]))
        if materials == 1:
            reference_masks[tick] = mask
        else:
            assert mask == reference_masks[tick]
        pairs.append(dict(first=paths[0], second=paths[1], size=[1280, 720], differingRgbaPixels=0))
assert reference_masks[0] != reference_masks[30]
nonblocking = data('case-3/native/native-result.json')
assert nonblocking['status'] == 'PASS' and nonblocking['pixelsExact'] is True and nonblocking['boundsEncloseGpuExtrema'] is True
assert len(nonblocking['records']) == 38
fixture = json.loads(Path(provenance['nonblocking']['copy']).read_text(encoding='utf8'))
for index, frame in enumerate(fixture['frames']):
    for offset, force in enumerate((True, False)):
        row = nonblocking['records'][2*index + offset]
        assert row['case'] == index and type(row['case']) is int
        assert row['mode'] == frame['mode'] and row['transparent'] is frame['transparent'] and row['forceExact'] is force
        assert type(row['boundsMaps']) is type(row['boundsWaits']) is int
        if force or frame['transparent']:
            assert row['boundsMaps'] > 0 and row['boundsWaits'] > 0
        else:
            assert row['boundsMaps'] == row['boundsWaits'] == 0
    first = f'case-3/native/frame-{index}-exact-true.png'
    second = f'case-3/native/frame-{index}-exact-false.png'
    assert pixels(first) == pixels(second)
    pairs.append(dict(first=first, second=second, mode=frame['mode'], transparent=frame['transparent'],
                      size=[1280, 720], differingRgbaPixels=0))
for path, expected_hash in hashes.items():
    assert digest(path) == expected_hash, path
result = dict(identity=policy['identity'], status='PASS_FOUR_CURRENT_ORIGINAL_FRAME_IDENTITIES_ONLY',
    cases=[dict(id='current-build-four-original-ignored-identities-and28-preserved-macros', status='PASS'),
           dict(id='four-exact-processes-two-CPU-two-GPU-with50-hardware-renderer-contexts', status='PASS'),
           dict(id='six-original-read-pressure-cases-and-root-relocation-only', status='PASS'),
           dict(id='12-hierarchy-records-six-pixel-pairs-and-material-independent-visible-masks', status='PASS'),
           dict(id='38-bounds-records19-exact-pixel-pairs-opaque-no-map-wait-transparent-preserved', status='PASS'),
           dict(id='27-false-execution-or-adapter-rejections', status='PASS')],
    receipt=policy['receipt'], originalAssertions=selected, pressure=pressure, hierarchy=hierarchy,
    hierarchyVisiblePixels=visible, nonblocking=nonblocking, pixelPairs=pairs,
    modelIntegrityMetrics='ORIGINAL_BOUND_TEST_ASSERTIONS_ONLY_NOT_SEPARATELY_EXPORTED',
    resourceCopies=len(provenance['resourceCopies']), rootProjection=provenance['projection'],
    actualAdapterRaw=[row for c in receipt['cases'] for row in c['actualAdapterRaw']],
    selectedOriginalIgnoredIdentities=[dict(target='player', name=c['id']) for c in receipt['cases']],
    controls=controls, hashes=hashes, changedInputs=[], failures=[], skips=[], scope=contract['scope'],
    originalDefaultSuiteIgnoredCount=112, historicalIgnoreLedgerPreserved=True, formalAdmission=False, qualification='NOT_RUN')
output = Path(policy['output'])
assert not output.exists()
output.write_text(json.dumps(result, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(status=result['status'], receipt=str(output), nativeCases=4, auditCases=6,
                     controls=len(controls), originalMacros=28, hardwareRendererContexts=50, pixelPairs=len(pairs))))
