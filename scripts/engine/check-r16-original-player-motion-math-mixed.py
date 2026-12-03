"""Audit the preserved eight native passes and one real CPU diagnostic failure."""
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
    assert path not in hashes or hashes[path] == expected, path
    hashes[path] = expected


for path, expected in policy['inputs'].items():
    bind(path, expected)
bind(config_path, digest(config_path))
receipt_path = Path(policy['receipt'])
bind(receipt_path, digest(receipt_path))
receipt = json.loads(receipt_path.read_text(encoding='utf8'))
assert receipt['status'] == 'FAIL_ORIGINAL_CPU_MOTION_BATCH'
assert [c['status'] for c in receipt['cases']] == ['PASS','PASS','PASS','FAIL','PASS','PASS','PASS','PASS','PASS']
assert receipt['changedInputs'] == receipt['skips'] == []
assert receipt['failures'] == ['animation_layer_stack::tests::matches_typescript_stack']
assert receipt['productRebuilt'] is False and receipt['currentTestExecutableReused'] is True
assert receipt['formalAdmission'] is False and receipt['qualification'] == 'NOT_RUN'
for key in ('hashes', 'artifactHashes'):
    for path, expected in receipt[key].items():
        bind(path, expected)
out = receipt_path.parent
contract_path = out / 'contract.json'
bind(contract_path, digest(contract_path))
contract = json.loads(contract_path.read_text(encoding='utf8'))
assert [c['id'] for c in receipt['cases']] == [c['id'] for c in contract['cases']]
binding = json.loads(Path(contract['testBuildBinding']).read_text(encoding='utf8'))
assert binding['snapshot'] == contract['testExecutable'] and binding['sha256'] == contract['testExecutableSha256']
bind(contract['testExecutable'], contract['testExecutableSha256'])
assert len(binding['sourceHashes']) == 1682
assert all(contract['inputs'][path] == expected for path, expected in binding['sourceHashes'].items())
ledger = json.loads((ROOT / contract['originalLedger']).read_text(encoding='utf8'))['cases'][2]['details']['originalRustIgnores']
assert len(ledger) == 112
for case in receipt['cases']:
    assert sum(row['target'] == 'player' and row['name'] == case['id'] for row in ledger) == 1
proof = json.loads(Path(policy['assertions']).read_text(encoding='utf8'))
selected = [row for row in proof['proof'] if row['originId'] in contract['originalAssertionIds']]
assert len(selected) == 9 and sum(row['assertions'] for row in selected) == 46
assert all(row['beforeHash'] == row['afterHash'] for row in selected)
static = subprocess.run(['node', '--input-type=module', '-e',
    "import {retainedRustAssertions} from './scripts/engine/rust-preservation.ts'; const ids=JSON.parse(process.argv[1]); console.log(JSON.stringify(retainedRustAssertions().proof.filter(p=>ids.includes(p.originId))));",
    json.dumps(contract['originalAssertionIds'])], cwd=ROOT, capture_output=True, text=True, encoding='utf8', timeout=30, check=True)
assert json.loads(static.stdout) == selected
provenance = json.loads((out / 'fixture-provenance.json').read_text(encoding='utf8'))
assert provenance['status'] == 'BYTE_IDENTICAL_INTERNAL_DATA_ONLY' and provenance['projectManifestAdmission'] is False
assert len(provenance['copies']) == 14 and len(contract['fixtures']) == 12
for row in provenance['copies']:
    bind(row['source'], row['sha256'])
    bind(row['copy'], row['sha256'])
assert set(contract['fixtures'].values()).issubset({c['copy'] for c in provenance['copies']})
expected_reference = contract['expectedReference']
assert receipt['reference'] == json.loads((out / 'reference-stdout.txt').read_text(encoding='utf8')) == expected_reference
reference_started = json.loads((out / 'reference-started.json').read_text(encoding='utf8'))
reference_outcome = json.loads((out / 'reference-outcome.json').read_text(encoding='utf8'))
assert reference_started['pid'] == reference_outcome['pid'] and reference_outcome['exitCode'] == 0 and reference_outcome['timedOut'] is False
assert reference_started['command'] == ['node', contract['referenceDriver'], str(contract_path)]
reference = subprocess.run(reference_started['command'], cwd=ROOT, capture_output=True, text=True, encoding='utf8', timeout=60, check=True)
assert json.loads(reference.stdout) == expected_reference
assert expected_reference['status'] == 'PASS_CURRENT_TS_EXACT_ORIGINAL_MOTION_REFERENCES'
assert [expected_reference[k] for k in ('ikGeometry', 'ikPoses', 'retargetCases', 'trackSamples', 'layerInstanceCases',
    'layerStackCases', 'machineHistorySteps', 'rootConsumptionCases', 'machineRootCases', 'machineRootRebases', 'layerRootCases', 'layerRootRebases')] == [40,48,78,216,10,60,10,16,15,30,5,20]
assert expected_reference['retargetRejected'] == 5 and expected_reference['layerInstanceInvalid'] == 5 and expected_reference['layerStackInvalid'] == 12
assert expected_reference['turningRootIntervalTicks'] == 35 and expected_reference['layerRootAccumulatedTicks'] == 175
tree = ast.parse(Path(policy['runner']).read_text(encoding='utf8'))
predicate = next(n.value for n in ast.walk(tree) if isinstance(n, ast.Assign) and len(n.targets) == 1
    and isinstance(n.targets[0], ast.Name) and n.targets[0].id == 'passed')
code = compile(ast.Expression(predicate), policy['runner'], 'eval')
controls = []
for index, (case, item) in enumerate(zip(receipt['cases'], contract['cases'])):
    name = case['id']
    started = json.loads((out / f'case-{index}-started.json').read_text(encoding='utf8'))
    outcome = json.loads((out / f'case-{index}.json').read_text(encoding='utf8'))
    assert outcome == case and started == dict(id=name, pid=case['pid'], command=case['command'])
    assert isinstance(case['pid'], int) and case['pid'] > 0
    assert case['timedOut'] is False and case['changedInputs'] == [] and case['gpuOrWindowRequired'] is False
    assert case['processMetadata'] == 'RECORDED_BY_DURABLE_COLLECTOR'
    assert case['selectedEnvironment'] == item['environment']
    assert case['command'] == [contract['testExecutable'], '--exact', name, '--ignored', '--nocapture', '--test-threads=1']
    text = (Path(case['artifactDirectory']) / 'stdout.txt').read_text(encoding='utf8')
    check = lambda value, exit_code=0: bool(eval(code, dict(re=re, text=value, name=name, exit_code=exit_code)))
    if index == 3:
        assert not check(text, case['exitCode']) and case['exitCode'] == 101
        failure_check = lambda value, exit_code=101: bool(exit_code != 0 and value.count('running 1 test') == 1 and value.count('test ' + name + ' ... ') == 1 and re.search(r'test result: FAILED\. 0 passed; 1 failed; 0 ignored; 0 measured; \d+ filtered out;', value))
        assert failure_check(text, case['exitCode'])
        error = (Path(case['artifactDirectory']) / 'stderr.txt').read_text(encoding='utf8')
        assert 'animation_layer_stack.rs:142:9:' in error and 'contains("4 MiB")' in error
        variants = [('zero-test-failure',text.replace('running 1 test','running 0 tests'),101),('wrong-identity-failure',text.replace(name,'wrong_original_case'),101),('duplicate-identity-failure',text+'test '+name+' ... FAILED\n',101),('zero-failed-count',text.replace('0 passed; 1 failed','0 passed; 0 failed'),101),('ignored-not-executed-failure',text.replace('0 ignored','1 ignored'),101),('failed-stdout-zero-exit',text,0)]
        for key,value,exit_code in variants:
            assert not failure_check(value,exit_code)
            controls.append(dict(case=name,id=key,status='PASS'))
        continue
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
# The original stack test writes its private resource files, including its original oversized rejection.
native_resource = Path(contract['fixtures']['layerStack']).parent / 'native-resource'
assert (native_resource / 'animations/test.animation.json').is_file()
assert json.loads((native_resource / 'animations/test.animation.json').read_text(encoding='utf8')) == json.loads(Path(contract['fixtures']['layerStack']).read_text(encoding='utf8'))['source']
oversized = native_resource / 'animations/layers/test.layers.json'
assert oversized.stat().st_size == 4 * 1024 * 1024 + 1
assert oversized.read_bytes() == b' ' * (4 * 1024 * 1024 + 1)
assert set(contract['expectedGeneratedFiles']).issubset(receipt['artifactHashes'])
bind(native_resource / 'animations/test.animation.json', digest(native_resource / 'animations/test.animation.json'))
bind(oversized, digest(oversized))
for path, expected in hashes.items():
    assert digest(path) == expected, path
result = dict(identity=policy['identity'], status='PASS_EVIDENCE_AUDIT_OF_EIGHT_NATIVE_PASSES_AND_ONE_NATIVE_FAILURE',
    cases=[dict(id=name, status='PASS') for name in ['current-build-original-identities-and-forty-six-preserved-body-macros',
        'nine-exact-native-invocations-with-durable-start-and-outcome', 'byte-identical-fixtures-and-current-exact-TS-reference',
        'original-resource-cases-and-real-final-oversize-diagnostic-failure-preserved', 'fifty-four-false-execution-outcomes-rejected']],
    receipt=policy['receipt'], originalAssertions=selected, originalReference=receipt['reference'],
    nativeOutcomes=[dict(id=c['id'],target=c['target'],status=c['status'],pid=c['pid'],exitCode=c['exitCode']) for c in receipt['cases']],
    failedIdentity='animation_layer_stack::tests::matches_typescript_stack',
    failureScope='ORIGINAL_FINAL_ERROR_TEXT_ASSERTION_EXPECTED_4_MIB_FAILED_AFTER_SIXTY_VALID_AND_TWELVE_INVALID_CASES',
    actualOversizeErrorString='NOT_SEPARATELY_EXPORTED',
    selectedOriginalIgnoredIdentities=[dict(target='player', name=c['id']) for c in receipt['cases']],
    originalDefaultSuiteIgnoredCount=112, historicalIgnoreLedgerPreserved=True,
    nativeNumericReadback='NOT_SEPARATELY_EXPORTED_ORIGINAL_BOUND_TEST_ASSERTIONS_EXECUTED',
    rootNearHelperAssertions='SOURCE_BOUND_IN_ADDITION_TO_TEST_BODY_MACRO_COUNTS',
    controls=controls, hashes=hashes, changedInputs=[], failures=[], skips=[],
    scope=contract['scope'], formalAdmission=False, qualification='NOT_RUN')
output = Path(policy['output'])
with output.open('x', encoding='utf8') as stream:
    stream.write(json.dumps(result, indent=2) + '\n')
print(json.dumps(dict(status=result['status'], receipt=str(output), originalCases=9, cases=5, controls=len(controls), bodyMacros=46)))
