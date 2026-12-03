"""Audit original replay identities, unchanged assertions and direct raw receipts."""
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


def digest(p):
    with Path(p).open('rb') as stream: return hashlib.file_digest(stream, 'sha256').hexdigest()


def bind(p, expected):
    p = str((ROOT / p).resolve()); assert digest(p) == expected, p; hashes[p] = expected


for p, h in policy['inputs'].items(): bind(p, h)
bind(config_path, digest(config_path))
receipt = json.loads((ROOT / policy['receipt']).read_text(encoding='utf8'))
assert receipt['status'] == 'PASS_ORIGINAL_REPLAY_AND_IGNORED_HELPER_SCOPE'
assert [(c['id'], c['status']) for c in receipt['cases']] == [('native_process_replay', 'PASS'), ('native_process_child', 'PASS')]
assert not receipt['changedInputs'] and receipt['originalIgnoredLedgerPreserved']
for field in ['hashes', 'artifactHashes']:
    for p, h in receipt[field].items(): bind(p, h)
out = (ROOT / policy['receipt']).parent
contract = json.loads((out / 'contract.json').read_text(encoding='utf8'))
binding = json.loads((out / 'test-binding.json').read_text(encoding='utf8'))
assert binding['executions'] == contract['executions']
assert contract['executions'][1]['environment'] == dict(R10_BATCH='1', R10_END='24', R10_RESTORE='0')
bind(binding['snapshot'], binding['sha256']); bind(binding['executable'], binding['sha256'])
proof = json.loads((ROOT / policy['assertions']).read_text(encoding='utf8'))
selected = [r for r in proof['proof'] if r['originId'] in policy['originalAssertionIds']]
assert len(selected) == 2
assert [r['assertions'] for r in selected] == [0, 7]
assert all(r['beforeHash'] == r['afterHash'] for r in selected)
static = subprocess.run(['node', '--input-type=module', '-e',
    "import {retainedRustAssertions} from './scripts/engine/rust-preservation.ts'; const ids=JSON.parse(process.argv[1]); console.log(JSON.stringify(retainedRustAssertions().proof.filter(p=>ids.includes(p.originId))));",
    json.dumps(policy['originalAssertionIds'])], cwd=ROOT, capture_output=True, text=True, encoding='utf8', check=True, timeout=30)
assert json.loads(static.stdout) == selected
tree = ast.parse((ROOT / policy['runner']).read_text(encoding='utf8'))
predicate = next(n.value for n in ast.walk(tree) if isinstance(n, ast.Assign)
                 and len(n.targets) == 1 and isinstance(n.targets[0], ast.Name) and n.targets[0].id == 'passed')
code = compile(ast.Expression(predicate), policy['runner'], 'eval')
controls = []
for i, case in enumerate(receipt['cases']):
    name = case['id']; text = (out / (name + '-stdout.txt')).read_text(encoding='utf8')
    expected_command = [binding['snapshot'], '--exact', name, '--nocapture', '--test-threads=1']
    if i: expected_command.append('--ignored')
    assert case['command'] == expected_command and case['exitCode'] == 0
    check = lambda s, exit_code=0: bool(eval(code, dict(re=re, text=s, name=name, exit_code=exit_code)))
    assert check(text)
    for control, changed, exit_code in [
        ('zero-test-success', text.replace('running 1 test', 'running 0 tests'), 0),
        ('wrong-original-identity', text.replace(name, 'wrong_original_case'), 0),
        ('duplicate-original-identity', text + 'test ' + name + ' ... ok\n', 0),
        ('failed-test-count', text.replace('1 passed; 0 failed', '0 passed; 1 failed'), 0),
        ('ignored-not-executed', text.replace('0 ignored', '1 ignored'), 0),
        ('positive-stdout-nonzero-exit', text, 71),
    ]:
        assert not check(changed, exit_code)
        controls.append(dict(case=name, id=control, status='PASS'))
helper = receipt['cases'][1]; details = helper['details']
assert details['pid'] == helper['pid'] and details['compilations'] == 2 and len(details['receipts']) == 24
parent = receipt['cases'][0]; pids = [parent['details']['parent'], *parent['details']['originalNestedChildPids']]
assert pids[0] == parent['pid'] and len(pids) == len(set(pids)) == 5
assert receipt['helperNativeExecutions'] == 5 and receipt['originalParentNestedChildContexts'] == 4
assert parent['details']['nestedChildRawStdout'] == 'NOT_EXPORTED_BY_UNCHANGED_PARENT'
for p, h in hashes.items(): assert digest(p) == h, p
result = dict(identity=policy['identity'], status='PASS_ORIGINAL_REPLAY_AND_ONE_IGNORED_HELPER_ONLY',
              cases=[dict(id='current-compiled-target-original-identities-and-assertions', status='PASS'),
                     dict(id='original-batch-save-restore-parent-and-direct-helper-raw24receipts', status='PASS'),
                     dict(id='twelve-detached-false-execution-rejections', status='PASS')],
              originalAssertions=selected, originalIgnoredIdentity='native_process_child',
              directOriginalCasesExecuted=2, helperExecutions=5, directRawHelperReceipts=24,
              controls=controls, hashes=hashes, changedInputs=[], failures=[], skips=[],
              nestedChildRawStdout='NOT_EXPORTED', source=policy['receipt'],
              scope=contract['scope'], formalAdmission=False, qualification='NOT_RUN')
path = Path(policy['output']); assert not path.exists()
path.write_bytes((json.dumps(result, indent=2) + '\n').encode('utf8'))
print(json.dumps(dict(status=result['status'], receipt=str(path), controls=12, originalCases=2)))
