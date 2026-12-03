"""Audit unchanged bound instance tests and same-key old-scene cancellation."""
import ast
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[2]
config = Path(sys.argv[1]).resolve()
policy = json.loads(config.read_text(encoding='utf8'))
hashes = {}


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
assert receipt['status'] == 'PASS_THREE_ORIGINAL_NATIVE_CASES_ONLY'
assert len(receipt['cases']) == 3 and all(row['status'] == 'PASS' for row in receipt['cases'])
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
assert len(selected) == 1 and selected[0]['assertions'] == 12
assert selected[0]['beforeHash'] == selected[0]['afterHash']
static = subprocess.run(['node', '--input-type=module', '-e',
    "import {retainedRustAssertions} from './scripts/engine/rust-preservation.ts'; const ids=JSON.parse(process.argv[1]); console.log(JSON.stringify(retainedRustAssertions().proof.filter(p=>ids.includes(p.originId))));",
    json.dumps(policy['originalAssertionIds'])], cwd=ROOT, capture_output=True, text=True, encoding='utf8', check=True, timeout=30)
assert json.loads(static.stdout) == selected
# The two R15 tests are in the 112-ignore ledger but are not members of the historical 677-case proof.
assert policy['R15TestSourceBindingOnly'] == ['crates/player/src/native_mesh_instances.rs', 'crates/player/src/native_primitive_instances.rs']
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
    assert case['actualAdapterRaw'] == [line for line in stderr.splitlines() if line.startswith('animation-profile-adapter ')]
    assert hardware(case['actualAdapterRaw']) and case['hardwareAdapterAccepted'] is True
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
native_path = out / 'case-2/native/identical-key-result.json'
bind(native_path, receipt['artifactHashes'][str(native_path)])
native = json.loads(native_path.read_text(encoding='utf8'))
assert native['status'] == 'PASS'
for key in ('work', 'textureWork'):
    assert type(native[key]['gpu_uploads']) is int and native[key]['gpu_uploads'] == 1
for key in ('lane', 'textureLane'):
    for name in ('cancelled', 'delivered', 'discarded'):
        assert type(native[key][name]) is int and native[key][name] == 1
for path, expected in hashes.items():
    assert digest(path) == expected, path
result = dict(identity=policy['identity'], status='PASS_THREE_CURRENT_ORIGINAL_INSTANCE_AND_CANCELLATION_IDENTITIES_ONLY',
    cases=[dict(id='current-test-build-and-three-original-ledger-identities', status='PASS'),
           dict(id='three-actual-native-invocations-on-hardware-GPU-with-durable-process-metadata', status='PASS'),
           dict(id='original-bound-instance-assertions-and-old-scene-error-cancellation', status='PASS'),
           dict(id='twenty-one-false-execution-or-adapter-rejections', status='PASS')],
    receipt=policy['receipt'], originalAssertions=selected, R15TestSourceBindingOnly=policy['R15TestSourceBindingOnly'],
    R15AssertionMacroCount='NOT_CLAIMED_FROM_HISTORICAL_677_PROOF', instanceMetrics='ORIGINAL_BOUND_TEST_ASSERTIONS_ONLY_NOT_SEPARATELY_EXPORTED',
    oldSceneCancellation=native, actualAdapterRaw=[row for c in receipt['cases'] for row in c['actualAdapterRaw']],
    selectedOriginalIgnoredIdentities=[dict(target='player', name=c['id']) for c in receipt['cases']],
    controls=controls, hashes=hashes, changedInputs=[], failures=[], skips=[], scope=contract['scope'],
    originalDefaultSuiteIgnoredCount=112, historicalIgnoreLedgerPreserved=True, formalAdmission=False, qualification='NOT_RUN')
output = Path(policy['output'])
assert not output.exists()
output.write_text(json.dumps(result, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(status=result['status'], receipt=str(output), nativeCases=3, auditCases=4, controls=len(controls))))
