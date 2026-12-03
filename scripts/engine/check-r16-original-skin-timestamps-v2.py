"""Audit source/process/report consistency; no inference of raw timestamp or whole-frame qualification."""
import ast
import copy
import hashlib
import json
import math
from pathlib import Path
import re
import sys

ROOT = Path(__file__).resolve().parents[2]
config = Path(sys.argv[1]).resolve()
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))
policy = read(config)
hashes = {}


def digest(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def bind(path, h):
    p = str(Path(path).resolve())
    assert digest(p) == h, p
    assert p not in hashes or hashes[p] == h
    hashes[p] = h


for p, h in policy['inputs'].items():
    bind(p, h)
bind(config, digest(config))
receipt = read(policy['receipt'])
out = Path(policy['receipt']).parent
contract = read(out / 'contract.json')
bind(policy['receipt'], digest(policy['receipt']))
for key in ['hashes', 'artifactHashes']:
    for p, h in receipt[key].items():
        bind(p, h)
assert receipt['formalAdmission'] is False and receipt['qualification'] == 'NOT_RUN'
assert not receipt['changedInputs'] and not receipt['skips'] and not receipt['failures']
assert receipt['status'] == 'PASS_ORIGINAL_SKIN_TIMESTAMP_HARNESS_ONLY'
assert len(receipt['cases']) == 1
case = receipt['cases'][0]
assert case == read(out / 'case.json') and case['status'] == case['nativeHarnessStatus'] == 'PASS'
assert type(case['pid']) is int and case['pid'] > 0 and not case['timedOut'] and case['exitCode'] == 0
name = contract['id']
assert case['command'] == [contract['testExecutable'], '--exact', name, '--ignored', '--nocapture', '--test-threads=1']
assert case['selectedEnvironment'] == {**contract['environment'], 'TEMP': str(out / 'temporary'), 'TMP': str(out / 'temporary')}
assert read(out / 'started.json') == dict(id=name, pid=case['pid'], command=case['command'])
build = read(contract['testBuildBinding'])
assert len(build['sourceHashes']) == 1682 and all(contract['inputs'][p] == h for p, h in build['sourceHashes'].items())
assert build['snapshot'] == contract['testExecutable'] and build['sha256'] == contract['testExecutableSha256']
assert build['profile'] == 'debug' and build['compilerProfile'] == dict(opt_level='3', debuginfo=2, debug_assertions=True, overflow_checks=True, test=True)
original = read(contract['originalLedger'])['cases'][2]['details']['originalRustIgnores']
assert len(original) == 112 and any(name in str(item) for item in original)
proof = read(contract['reference'])
assert proof['originalTestIdentities'] == 677 and proof['retainedMacroAssertions'] == 4234
assert len(proof['proof']) == 1 and proof['proof'][0]['beforeHash'] == proof['proof'][0]['afterHash']
tree = ast.parse(Path(policy['runner']).read_text(encoding='utf8'))
predicate = next(n.value for n in ast.walk(tree) if isinstance(n, ast.Assign) and len(n.targets) == 1 and isinstance(n.targets[0], ast.Name) and n.targets[0].id == 'passed')
code = compile(ast.Expression(predicate), policy['runner'], 'eval')
text = (out / 'stdout.txt').read_text(encoding='utf8')
check = lambda value, exit_code=0: bool(eval(code, dict(re=re, text=value, name=name, exit_code=exit_code)))
assert check(text, case['exitCode'])
controls = []
for key, value, exit_code in [
    ('zero-tests', text.replace('running 1 test', 'running 0 tests'), 0),
    ('wrong-case', text.replace(name, 'wrong_case'), 0),
    ('duplicate-case', text + 'test ' + name + ' ... ok\n', 0),
    ('failed-count', text.replace('1 passed; 0 failed', '0 passed; 1 failed'), 0),
    ('ignored', text.replace('0 ignored', '1 ignored'), 0),
    ('nonzero-exit', text, 71),
]:
    assert not check(value, exit_code)
    controls.append(dict(id=key, status='PASS'))


def valid_report(value):
    try:
        assert value['passed'] is True
        assert value['adapter']['deviceType'] in ['DiscreteGpu', 'IntegratedGpu']
        assert value['adapter']['backend'] == 'Vulkan' and value['adapter']['name']
        assert math.isfinite(value['timestampPeriodNs']) and value['timestampPeriodNs'] > 0
        assert len(value['results']) == 3
        for count, row in zip([1024, 16384, 65536], value['results']):
            assert row['vertices'] == count and row['bones'] == 2 and row['warmup'] == 10 and row['measured'] == 90
            assert row['explicitBufferBytes'] == count * 192 + 128 + 160 and row['analyticPositionChecks'] == 200
            for key in ['gpuDispatch', 'cpuValidateAllocateEncode', 'submitAndReadbackInclusive']:
                stats = row[key]
                assert stats['samples'] == 90
                assert all(math.isfinite(stats[k]) for k in ['medianMs', 'p95Ms', 'maxMs'])
                assert 0 <= stats['medianMs'] <= stats['p95Ms'] <= stats['maxMs']
        assert len(value['limitations']) == 4
        return True
    except (AssertionError, KeyError, TypeError, ValueError):
        return False


report = read(out / 'native-output/result.json')
assert valid_report(report)
# Libtest writes its prefix on the same line as the original producer JSON.
reports = []
for line in text.splitlines():
    marker = line.find('{"adapter":')
    if marker >= 0:
        reports.append(json.loads(line[marker:]))
assert reports == [report]
for key, tokens, value in [
    ('cpu-adapter', ['adapter', 'deviceType'], 'Cpu'),
    ('wrong-backend', ['adapter', 'backend'], 'Dx12'),
    ('invalid-period', ['timestampPeriodNs'], 0),
    ('wrong-vertices', ['results', 0, 'vertices'], 1000),
    ('missing-warmup', ['results', 0, 'warmup'], 0),
    ('wrong-samples', ['results', 1, 'gpuDispatch', 'samples'], 89),
    ('negative-time', ['results', 2, 'gpuDispatch', 'medianMs'], -1),
    ('invalid-time', ['results', 2, 'gpuDispatch', 'p95Ms'], float('nan')),
    ('missing-readback-checks', ['results', 0, 'analyticPositionChecks'], 0),
    ('wrong-buffer-accounting', ['results', 0, 'explicitBufferBytes'], 0),
]:
    bad = copy.deepcopy(report)
    target = bad
    for token in tokens[:-1]:
        target = target[token]
    target[tokens[-1]] = value
    assert not valid_report(bad), key
    controls.append(dict(id=key, status='PASS'))
result = dict(identity=policy['identity'], status='PASS_ORIGINAL_SKIN_TIMESTAMP_EVIDENCE_ONLY',
              cases=[dict(id=k, status='PASS') for k in ['current-source-and-build', 'original-body-preservation',
                                                       'exact-terminal-native-process', 'producer-report-and-stdout', 'scoped-no-formal-transfer']],
              detachedFalseExecutionRejections=controls, hashes=hashes, failures=[], skips=[],
              retainedHistoricalBodyMacros=proof['proof'][0]['assertions'], report=report, compilerProfile=build['compilerProfile'],
              rawTimestampSamples='NOT_EXPORTED', rawVertexReadbacks='NOT_EXPORTED',
              originalAnalyticVertexReadbacksReached=600, observedGpuContexts=1,
              formalAdmission=False, qualification='NOT_RUN', scope=contract['scope'])
with Path(policy['output']).open('x', encoding='utf8') as stream:
    json.dump(result, stream, indent=2)
print(json.dumps(dict(status=result['status'], cases=len(result['cases']), controls=len(controls), macros=result['retainedHistoricalBodyMacros'],
                      adapter=report['adapter'], gpuDispatch=[dict(vertices=row['vertices'], **row['gpuDispatch']) for row in report['results']])))
