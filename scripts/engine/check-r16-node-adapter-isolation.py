"""Audit unchanged strict node assertions on Iris; never erase NVIDIA's failure."""
import ast
import copy
import hashlib
import json
from pathlib import Path
import re
import struct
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


def bits(value):
    if isinstance(value, dict):
        return {k: bits(v) for k, v in value.items()}
    if isinstance(value, list):
        return [bits(v) for v in value]
    assert type(value) in (int, float)
    return struct.unpack('<I', struct.pack('<f', value))[0]


def compare(first, second):
    with Image.open(first) as a, Image.open(second) as b:
        a, b = a.convert('RGBA'), b.convert('RGBA')
        assert a.size == b.size == (1280, 720)
        different = max_delta = 0
        for x, y in zip(a.get_flattened_data(), b.get_flattened_data()):
            if x != y:
                different += 1
                max_delta = max(max_delta, max(abs(xx - yy) for xx, yy in zip(x, y)))
    return dict(first=str(first), second=str(second), size=[1280, 720], differingRgbaPixels=different, maximumAbsoluteChannelDelta=max_delta)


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
assert len(receipt['cases']) == 1 and not receipt['changedInputs'] and not receipt['skips']
assert receipt['formalAdmission'] is False and receipt['qualification'] == 'NOT_RUN'
assert receipt['productRebuilt'] is False and receipt['currentTestExecutableReused'] is True
build = read(contract['testBuildBinding'])
assert len(build['sourceHashes']) == 1682
assert build['snapshot'] == contract['testExecutable'] and build['sha256'] == contract['testExecutableSha256']
assert all(contract['inputs'][p] == h for p, h in build['sourceHashes'].items())
ledger = read(ROOT / contract['originalLedger'])['cases'][2]['details']['originalRustIgnores']
assert len(ledger) == 112 and sum(c['target'] == 'player' and c['name'] == contract['cases'][0]['id'] for c in ledger) == 1
proof = read(policy['assertions'])
selected = [r for r in proof['proof'] if r['originId'] == contract['originalAssertionId']]
assert len(selected) == 1 and selected[0]['assertions'] == 25 and selected[0]['beforeHash'] == selected[0]['afterHash']
static = subprocess.run(['node', '--input-type=module', '-e',
    "import {retainedRustAssertions} from './scripts/engine/rust-preservation.ts'; console.log(JSON.stringify(retainedRustAssertions().proof.filter(p=>p.originId===process.argv[1])));",
    contract['originalAssertionId']], cwd=ROOT, capture_output=True, text=True, encoding='utf8', check=True, timeout=30)
assert json.loads(static.stdout) == selected
projection = read(out / 'fixture-projection.json')
before, after = read(projection['source']), read(projection['copy'])
reconstructed = copy.deepcopy(after)
assert len(before) == len(after) == 3
for a, b in zip(before, reconstructed):
    b['root'] = a['root']
assert reconstructed == before
for row in projection['copies']:
    bind(row['source'], row['sha256'])
    bind(row['copy'], row['sha256'])
original_nvidia = read(contract['preservedNvidiaReceipt'])['cases'][2]
assert original_nvidia['status'] == 'FAIL' and original_nvidia['exitCode'] == 101
assert 'NVIDIA' in original_nvidia['actualAdapterRaw'][0] and 'backend: Vulkan' in original_nvidia['actualAdapterRaw'][0]
assert contract['qualification'] == 'DIAGNOSTIC_GPU_VARIABLE_ONLY_NO_DEFAULT_CASE_ADMISSION'
case = receipt['cases'][0]
assert case['id'] == contract['cases'][0]['id'] and case == read(out / 'case-0.json')
assert type(case['pid']) is int and case['pid'] > 0 and case['timedOut'] is False
assert case['command'] == [contract['testExecutable'], '--exact', case['id'], '--ignored', '--nocapture', '--test-threads=1']
assert case['selectedEnvironment'] == contract['cases'][0]['environment']
assert case['selectedEnvironment']['AIGAME_NODE_RESIDENCY_BASELINE'] == contract['baseline']
assert case['selectedEnvironment']['VK_DRIVER_FILES'] == read(Path(contract['devicePreflight']).parent / 'contract.json')['environment']['VK_DRIVER_FILES']
assert read(out / 'case-0-started.json') == dict(id=case['id'], pid=case['pid'], command=case['command'])
text = (out / 'case-0/stdout.txt').read_text(encoding='utf8')
raw = (out / 'case-0/stderr.txt').read_text(encoding='utf8')
tree = ast.parse(Path(policy['runner']).read_text(encoding='utf8'))
predicate = next(n.value for n in ast.walk(tree) if isinstance(n, ast.Assign) and len(n.targets) == 1
                 and isinstance(n.targets[0], ast.Name) and n.targets[0].id == 'passed')
code = compile(ast.Expression(predicate), policy['runner'], 'eval')
name = case['id']
check = lambda value, exit_code=0: bool(eval(code, dict(re=re, text=value, name=name, exit_code=exit_code)))
native_pass = check(text, case['exitCode'])
assert case['nativeHarnessStatus'] == ('PASS' if native_pass else 'FAIL')
if native_pass:
    variants = [('zero-tests', text.replace('running 1 test', 'running 0 tests'), 0),
        ('wrong-identity', text.replace(name, 'wrong_original_case'), 0),
        ('duplicate-identity', text + 'test ' + name + ' ... ok\n', 0),
        ('failed-count', text.replace('1 passed; 0 failed', '0 passed; 1 failed'), 0),
        ('ignored', text.replace('0 ignored', '1 ignored'), 0), ('nonzero-exit', text, 71)]
else:
    check = lambda value, exit_code=101: bool(exit_code != 0 and value.count('running 1 test') == 1
        and value.count('test ' + name + ' ... ') == 1
        and re.search(r'test result: FAILED\. 0 passed; 1 failed; 0 ignored; 0 measured; \d+ filtered out;', value))
    assert check(text, case['exitCode']) and raw.strip()
    variants = [('zero-tests-failure', text.replace('running 1 test', 'running 0 tests'), 101),
        ('wrong-identity-failure', text.replace(name, 'wrong_original_case'), 101),
        ('duplicate-identity-failure', text + 'test ' + name + ' ... FAILED\n', 101),
        ('zero-failed-count', text.replace('0 passed; 1 failed', '0 passed; 0 failed'), 101),
        ('ignored-failure', text.replace('0 ignored', '1 ignored'), 101), ('zero-exit-failure', text, 0)]
controls = []
for key, value, exit_code in variants:
    assert not check(value, exit_code)
    controls.append(dict(id=key, status='PASS'))
adapter = [s for s in raw.splitlines() if s.startswith('animation-profile-adapter ')]
accept = lambda lines: bool(lines) and all('Iris' in s and 'device_type: IntegratedGpu' in s and 'backend: Vulkan' in s for s in lines)
assert adapter == case['actualAdapterRaw'] and accept(adapter) and case['hardwareAdapterAccepted'] is True
for key, lines in [('missing-adapter', []), ('wrong-gpu', [s.replace('Iris', 'Other') for s in adapter]),
                   ('cpu-adapter', [s.replace('IntegratedGpu', 'Cpu') for s in adapter]), ('wrong-backend', [s.replace('Vulkan', 'Dx12') for s in adapter])]:
    assert not accept(lines)
    controls.append(dict(id=key, status='PASS'))
assert case['status'] == ('PASS' if native_pass else 'FAIL')
assert receipt['failures'] == ([] if native_pass else [name])
assert receipt['status'] == ('PASS_STRICT_NODE_ADAPTER_ISOLATION_ONLY' if native_pass else 'FAIL_STRICT_NODE_ADAPTER_ISOLATION_ONLY')
pairs, cross_gpu = [], []
node_rows = None
if native_pass:
    assert len(adapter) == 3
    node_rows, old_rows = read(out / 'case-0/native/node.json'), read(Path(contract['baseline']) / 'node.json')
    assert len(node_rows) == len(old_rows) == 3
    for index, (row, original) in enumerate(zip(node_rows, old_rows)):
        assert row['case'] == index and row['work'] == dict(sourceParses=1, modelDecodes=1, gpuUploads=1) and row['releasePayload'] == 0
        assert bits(row['centers']) == bits(original['centers'])
        p = compare(out / f'case-0/native/case-{index}.png', Path(contract['baseline']) / f'case-{index}.png')
        assert p['differingRgbaPixels'] == 0
        pairs.append(p)
        cross_gpu.append(compare(out / f'case-0/native/case-{index}.png', Path(contract['nvidiaColdDiagnostic']) / f'case-0/native/case-{index}.png'))
        assert not (out / f'case-0/native/rejected-{index}.png').exists()
else:
    for index in range(3):
        current = out / f'case-0/native/case-{index}.png'
        if current.exists():
            pairs.append(compare(current, Path(contract['baseline']) / f'case-{index}.png'))
            cross_gpu.append(compare(current, Path(contract['nvidiaColdDiagnostic']) / f'case-0/native/case-{index}.png'))
for p, h in hashes.items():
    assert digest(p) == h, p
result = dict(identity=policy['identity'], status='PASS_EVIDENCE_AUDIT_STRICT_NODE_ADAPTER_DIAGNOSTIC_ONLY',
    cases=[dict(id=name, status='PASS') for name in ['current-build-unchanged-original-node-assertions',
        'original-fixture-root-projection-and-preserved-nvidia-failure', 'strict-native-terminal-result-and-installed-iris-vulkan',
        'available-baseline-and-cross-adapter-pixel-observations', 'false-execution-and-wrong-device-rejections']],
    receipt=policy['receipt'], nativeOutcomes=[case], nativeFailures=receipt['failures'],
    originalAssertions=selected, originalHistoricalTestBodyMacroAssertions=25,
    unchangedStrictBaselineEnvironmentPresent=True, baselineComparisons=pairs, crossAdapterComparisons=cross_gpu,
    nodeRows=node_rows, actualAdapterRaw=adapter, controls=controls, hashes=hashes,
    changedInputs=[], failures=[], skips=[], formalAdmission=False, qualification='NOT_RUN',
    originalDefaultSuiteIgnoredCount=112, selectedDefaultNvidiaCaseQualification='FAIL_PRESERVED',
    originalNvidiaFailureErased=False, addedPixelTolerance=False, oracleChanged=False,
    historicalBaselineAdapterProvenance='NOT_RECORDED_NO_HISTORICAL_DEVICE_CLAIM',
    conclusion='IRIS_STRICT_ORIGINAL_ASSERTIONS_PASS_NVIDIA_FAILURE_PRESERVED' if native_pass else 'IRIS_STRICT_ORIGINAL_ASSERTIONS_ALSO_FAIL_NVIDIA_FAILURE_PRESERVED',
    memoryLeakRootCause='UNRESOLVED', historicalProjectSdkAdmission=False, scope=contract['scope'])
with Path(policy['output']).open('x', encoding='utf8') as stream:
    stream.write(json.dumps(result, indent=2) + '\n')
print(json.dumps(dict(status=result['status'], nativeStatus=case['status'], controls=len(controls),
    baselinePixelDifferences=[p['differingRgbaPixels'] for p in pairs], crossAdapterPixelDifferences=[p['differingRgbaPixels'] for p in cross_gpu], conclusion=result['conclusion'])))
