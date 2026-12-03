"""Audit raw exact test identities, source bindings, references and false receipts."""
import ast
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[2]
config_path = Path(sys.argv[1]).resolve()
policy = json.loads(config_path.read_text(encoding='utf8'))
hashes = {}


def digest(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def bind(path, expected):
    path = str((ROOT / path).resolve())
    assert digest(path) == expected, path
    hashes[path] = expected


for path, expected in policy['inputs'].items():
    bind(path, expected)
bind(config_path, digest(config_path))
receipt = json.loads(Path(policy['receipt']).read_text(encoding='utf8'))
assert receipt['status'] == 'PASS_FOUR_ORIGINAL_IGNORED_SEMANTIC_IDENTITIES_SCOPE'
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
assert len(selected) == 4 and sorted(row['assertions'] for row in selected) == [2, 3, 4, 5]
assert all(row['beforeHash'] == row['afterHash'] for row in selected)
static = subprocess.run(['node', '--input-type=module', '-e',
    "import {retainedRustAssertions} from './scripts/engine/rust-preservation.ts'; const ids=JSON.parse(process.argv[1]); console.log(JSON.stringify(retainedRustAssertions().proof.filter(p=>ids.includes(p.originId))));",
    json.dumps(policy['originalAssertionIds'])], cwd=ROOT, capture_output=True, text=True, encoding='utf8', check=True, timeout=30)
assert json.loads(static.stdout) == selected
expected_reference = dict(status='PASS_CURRENT_TS_EXACT_SEMANTIC_REFERENCES', eventsCases=46,
    eventsErrors=2, eventsInvalid=4, rootCases=39, socketsCases=12, socketsInvalid=5,
    lodCases=384, lodInvalid=4, noHistoricalProjectSdkAdmission=True)
assert receipt['reference'] == json.loads((out / 'reference-stdout.txt').read_text(encoding='utf8')) == expected_reference
assert json.loads((out / 'fixture-lod/native-result.json').read_text(encoding='utf8')) == dict(
    passed=True, cases=384, scheduleAndPoseParity=True, invalidRejected=True)
tree = ast.parse(Path(policy['runner']).read_text(encoding='utf8'))
predicate = next(n.value for n in ast.walk(tree) if isinstance(n, ast.Assign) and len(n.targets) == 1
    and isinstance(n.targets[0], ast.Name) and n.targets[0].id == 'passed')
code = compile(ast.Expression(predicate), policy['runner'], 'eval')
controls = []
for case, config in zip(receipt['cases'], contract['cases']):
    name = case['id']
    text = (Path(case['artifactDirectory']) / 'stdout.txt').read_text(encoding='utf8')
    assert case['selectedEnvironment'] == config['environment']
    assert case['command'] == [contract['testExecutable'], '--exact', name, '--ignored', '--nocapture', '--test-threads=1']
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
for path, expected in hashes.items():
    assert digest(path) == expected, path
result = dict(identity=policy['identity'], status='PASS_FOUR_CURRENT_ORIGINAL_SEMANTIC_IDENTITIES_ONLY',
    cases=[dict(id='current-build-binding-original-identities-preserved-assertions', status='PASS'),
           dict(id='four-exact-native-invocations', status='PASS'),
           dict(id='current-TS-references-and-native-LOD-result', status='PASS'),
           dict(id='twenty-four-false-execution-rejections', status='PASS')],
    receipt=policy['receipt'], originalAssertions=selected, originalReference=receipt['reference'],
    selectedOriginalIgnoredIdentities=[dict(target='player', name=c['id']) for c in receipt['cases']],
    originalDefaultSuiteIgnoredCount=112, historicalIgnoreLedgerPreserved=True,
    controls=controls, hashes=hashes, changedInputs=[], failures=[], skips=[],
    scope=contract['scope'], formalAdmission=False, qualification='NOT_RUN')
path = Path(policy['output'])
assert not path.exists()
path.write_bytes((json.dumps(result, indent=2) + '\n').encode('utf8'))
print(json.dumps(dict(status=result['status'], receipt=str(path), originalCases=4, cases=4, controls=len(controls))))
