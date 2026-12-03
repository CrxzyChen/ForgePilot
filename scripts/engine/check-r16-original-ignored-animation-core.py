"""Admit a real named execution, never a filtered zero-test success."""
import ast
import copy
import hashlib
import json
from pathlib import Path
import re
import sys
import subprocess
from types import SimpleNamespace

ROOT = Path(__file__).resolve().parents[2]
policy_path = Path(sys.argv[1]).resolve()
policy = json.loads(policy_path.read_text(encoding='utf8'))
hashes = {}


def digest(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def bind(path, expected):
    path = str((ROOT / path).resolve())
    assert digest(path) == expected, path
    hashes[path] = expected


for path, expected in policy['inputs'].items(): bind(path, expected)
bind(policy_path, digest(policy_path))
receipt = json.loads((ROOT / policy['receipt']).read_text(encoding='utf8'))
assert receipt['status'] == 'PASS_ORIGINAL_CASE_EXECUTION_SCOPE'
assert len(receipt['cases']) == 1 and receipt['cases'][0]['status'] == 'PASS'
for field in ['hashes', 'artifactHashes']:
    for path, expected in receipt[field].items(): bind(path, expected)
assert not receipt['changedInputs'] and receipt['historicalIgnoreLedgerPreserved']
assert receipt['qualification'] == 'NOT_RUN' and receipt['formalAdmission'] is False
out = (ROOT / policy['receipt']).parent
assert receipt['cases'][0]['reference'] == json.loads((out / 'reference-stdout.txt').read_text(encoding='utf8'))
assert receipt['cases'][0]['reference'] == dict(status='PASS_CURRENT_TS_REFERENCE_EXACT', cases=12, poses=396, palettes=52)
contract = json.loads((out / 'contract.json').read_text(encoding='utf8'))
binding = json.loads((out / 'test-binding.json').read_text(encoding='utf8'))
assert binding['command'] == [binding['snapshot'], '--exact', contract['originalCase'], '--ignored', '--nocapture', '--test-threads=1']
bind(binding['snapshot'], binding['sha256']); bind(binding['executable'], binding['sha256'])
preservation = json.loads((ROOT / policy['assertions']).read_text(encoding='utf8'))
selected = [p for p in preservation['proof'] if p['originId'] == policy['originalAssertionId']]
assert len(selected) == 1 and selected[0]['status'] == 'PASS' and selected[0]['assertions'] == 4
assert selected[0]['beforeHash'] == selected[0]['afterHash']
static = subprocess.run(['node', '--input-type=module', '-e', "import {retainedRustAssertions} from './scripts/engine/rust-preservation.ts'; const p=retainedRustAssertions().proof.find(p=>p.originId===process.argv[1]); console.log(JSON.stringify(p));", policy['originalAssertionId']], cwd=ROOT, capture_output=True, text=True, encoding='utf8', check=True, timeout=30)
assert json.loads(static.stdout) == selected[0]
bind(policy['originalSource'], policy['originalSourceSha256'])
bind(contract['testSource'], policy['currentSourceSha256'])
old = json.loads((ROOT / contract['originalLedger']).read_text(encoding='utf8'))['cases'][2]['details']['originalRustIgnores']
assert len(old) == 112
assert sum(x['target'] == policy['originalTarget'] and x['name'] == contract['originalCase'] for x in old) == 1

# Evaluate the runner's unchanged positive-output predicate against detached text.
runner = (ROOT / policy['runner']).read_text(encoding='utf8')
tree = ast.parse(runner)
predicate = next(n.value for n in tree.body if isinstance(n, ast.Assign)
                 and len(n.targets) == 1 and isinstance(n.targets[0], ast.Name) and n.targets[0].id == 'passed')
code = compile(ast.Expression(predicate), policy['runner'], 'eval')
text = (out / 'test-stdout.txt').read_text(encoding='utf8')
check = lambda value, exit_code=0: bool(eval(code, dict(re=re, policy=contract, text=value, test=SimpleNamespace(returncode=exit_code))))
assert check(text)
controls = []
for name, value, exit_code in [
    ('zero-test-success', text.replace('running 1 test', 'running 0 tests'), 0),
    ('different-original-identity', text.replace(contract['originalCase'], 'wrong_original_case'), 0),
    ('duplicate-original-identity', text + 'test ' + contract['originalCase'] + ' ... ok\n', 0),
    ('failed-test-count', text.replace('1 passed; 0 failed', '0 passed; 1 failed'), 0),
    ('ignored-instead-of-executed', text.replace('0 ignored', '1 ignored'), 0),
    ('nonzero-exit-despite-positive-stdout', text, 71),
]:
    assert not check(value, exit_code), name
    controls.append(dict(id=name, status='PASS'))
for path, expected in hashes.items(): assert digest(path) == expected, path
result = dict(identity=policy['identity'], status='PASS_ONE_ORIGINAL_IGNORED_CASE_EXECUTION_ONLY',
              cases=[dict(id='current-build-inputs-and-test-target-binding', status='PASS'),
                     dict(id='exact-original-case-one-pass-zero-fail-zero-ignore', status='PASS'),
                     dict(id='four-original-assertions-and-six-false-pass-rejections', status='PASS')],
              executedOriginalCase=contract['originalCase'], originalAssertion=selected[0],
              originalIgnoredLedgerCount=112, historicalIgnoreLedgerPreserved=True,
              otherOriginalIgnoredCasesNotReadmitted=111, receipt=policy['receipt'],
              controls=controls, hashes=hashes, changedInputs=[], failures=[], skips=[],
              scope=contract['scope'], formalAdmission=False, qualification='NOT_RUN')
path = Path(policy['output']); assert not path.exists()
path.write_bytes((json.dumps(result, ensure_ascii=False, indent=2) + '\n').encode('utf8'))
print(json.dumps(dict(status=result['status'], receipt=str(path), cases=3, controls=6,
                     originalTestsExecuted=1, remainingNotReadmitted=111)))
