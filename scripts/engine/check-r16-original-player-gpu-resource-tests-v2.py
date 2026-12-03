"""Reconstruct original GPU resource evidence and audit exact original execution."""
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


for path, expected in policy['inputs'].items():
    bind(path, expected)
bind(config, digest(config))
receipt = json.loads(Path(policy['receipt']).read_text(encoding='utf8'))
assert receipt['status'] == 'PASS_FOUR_ORIGINAL_GPU_RESOURCE_IDENTITIES_SCOPE'
assert len(receipt['cases']) == 4 and all(c['status'] == 'PASS' for c in receipt['cases'])
assert receipt['changedInputs'] == receipt['failures'] == receipt['skips'] == []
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
assert len(selected) == 4 and sorted(row['assertions'] for row in selected) == [5, 6, 9, 14]
assert all(row['beforeHash'] == row['afterHash'] for row in selected)
static = subprocess.run(['node', '--input-type=module', '-e',
    "import {retainedRustAssertions} from './scripts/engine/rust-preservation.ts'; const ids=JSON.parse(process.argv[1]); console.log(JSON.stringify(retainedRustAssertions().proof.filter(p=>ids.includes(p.originId))));",
    json.dumps(policy['originalAssertionIds'])], cwd=ROOT, capture_output=True, text=True, encoding='utf8', check=True, timeout=30)
assert json.loads(static.stdout) == selected
tree = ast.parse(Path(policy['runner']).read_text(encoding='utf8'))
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
    assert hardware_adapters(case['actualAdapterRaw'])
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
    assert not hardware_adapters(rows)
    controls.append(dict(id=key, status='PASS'))

pool = json.loads((out / 'case-0/native/recovery-close.json').read_text(encoding='utf8'))
assert type(pool['queued']) is int and pool['queued'] == 0
assert type(pool['active']) is int and pool['active'] == 0
assert type(pool['pruned_cancelled']) is int and pool['pruned_cancelled'] >= 1
msaa_case = receipt['cases'][1]
text = (Path(msaa_case['artifactDirectory']) / 'stdout.txt').read_text(encoding='utf8')
paths = re.findall(r'^(?:test ' + re.escape(msaa_case['id']) + r' \.\.\. )?MSAA resize/capture evidence: (.+)$', text, re.MULTILINE)
assert len(paths) == 1
msaa = Path(paths[0]).resolve()
assert msaa.is_relative_to(out / 'case-1/temp')
images = []
for width, height in [(128, 128), (257, 129), (64, 256)]:
    path = msaa / f'{width}-{height}.png'
    assert str(path) in receipt['artifactHashes']
    with Image.open(path) as image:
        assert image.size == (width, height)
        raw = image.convert('RGBA').tobytes()
    red = sum(raw[i] > 240 and raw[i + 1] < 5 for i in range(0, len(raw), 4))
    green = sum(raw[i + 1] > 240 and raw[i] < 5 for i in range(0, len(raw), 4))
    assert red > 0 and green > 0
    images.append(dict(path=str(path), size=[width, height], redPixels=red, greenPixels=green))
mixed = json.loads((out / 'case-2/native/mixed-budget/result.json').read_text(encoding='utf8'))
assert mixed['status'] == 'PASS' and mixed['qualification'] == 'NOT_RUN'
assert type(mixed['meshBytes']) is int and mixed['meshBytes'] > 0
assert type(mixed['textureBytes']) is int and mixed['textureBytes'] == 128
assert type(mixed['combinedBytes']) is int and mixed['combinedBytes'] == mixed['meshBytes'] + 128
assert mixed['bothLoadOrders'] is True and mixed['rejectedBeforePublication'] is True and mixed['releaseToZero'] is True
aggregate = json.loads((out / 'case-3/native/budget/result.json').read_text(encoding='utf8'))
assert aggregate['status'] == 'PASS' and aggregate['qualification'] == 'NOT_RUN'
assert type(aggregate['singleModelBytes']) is int and aggregate['singleModelBytes'] > 0
assert aggregate['rejectedAt'] == aggregate['singleModelBytes'] * 2 - 1
assert aggregate['acceptedAt'] == aggregate['singleModelBytes'] * 2
for path, expected in hashes.items():
    assert digest(path) == expected, path
result = dict(identity=policy['identity'], status='PASS_FOUR_CURRENT_ORIGINAL_GPU_RESOURCE_IDENTITIES_ONLY',
    cases=[dict(id='current-build-binding-original-identities-preserved-assertions', status='PASS'),
           dict(id='four-exact-native-hardware-GPU-invocations', status='PASS'),
           dict(id='original-MSAA-pixels-recovery-pool-and-injected-budgets', status='PASS'),
           dict(id='twenty-seven-false-execution-or-adapter-rejections', status='PASS')],
    preservedAuditFailure=str(out / 'audit-v1-failure.json'), nativeRepeatedForAuditCorrection=False,
    receipt=policy['receipt'], originalAssertions=selected, recoveryPool=pool, msaaImages=images,
    mixedBudget=mixed, aggregateBudget=aggregate,
    actualAdapterRaw=[row for c in receipt['cases'] for row in c['actualAdapterRaw']],
    selectedOriginalIgnoredIdentities=[dict(target='player', name=c['id']) for c in receipt['cases']],
    originalDefaultSuiteIgnoredCount=112, historicalIgnoreLedgerPreserved=True,
    controls=controls, hashes=hashes, changedInputs=[], failures=[], skips=[],
    scope=contract['scope'], formalAdmission=False, qualification='NOT_RUN')
path = Path(policy['output'])
assert not path.exists()
path.write_bytes((json.dumps(result, indent=2) + '\n').encode('utf8'))
print(json.dumps(dict(status=result['status'], receipt=str(path), originalCases=4, cases=4,
    controls=len(controls), images=[{k:v for k,v in row.items() if k!='path'} for row in images])))
