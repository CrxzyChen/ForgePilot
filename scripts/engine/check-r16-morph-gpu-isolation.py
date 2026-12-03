"""Audit the isolated native outcome and independently measure immutable image differences."""
import ast
import copy
import hashlib
import json
from pathlib import Path
import re
import sys
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
config = Path(sys.argv[1]).resolve(); out = config.parent
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))
policy = read(config); receipt = read(out / 'result.json'); hashes = {}


def digest(p):
    with Path(p).open('rb') as stream: return hashlib.file_digest(stream, 'sha256').hexdigest()


def bind(p, h):
    p = str(Path(p).resolve()); assert digest(p) == h, p
    assert p not in hashes or hashes[p] == h; hashes[p] = h


for key in ['hashes', 'artifactHashes']:
    for p, h in receipt[key].items(): bind(p, h)
bind(out / 'result.json', digest(out / 'result.json'))
assert not receipt['changedInputs'] and not receipt['skips'] and len(receipt['cases']) == 1
case = receipt['cases'][0]; name = policy['id']; native_pass = case['nativeHarnessStatus'] == 'PASS'
assert case['id'] == name and case['diagnosticOnly'] is True and not case['timedOut'] and not case['changedInputs']
assert type(case['pid']) is int and case['pid'] > 0 and case['exitCode'] in [0, 101]
assert native_pass == (case['exitCode'] == 0) and case['status'] == case['nativeHarnessStatus']
command = [policy['executable'], '--exact', name, '--ignored', '--nocapture', '--test-threads=1']
assert case['command'] == command and read(out / 'started.json') == dict(id=name, pid=case['pid'], command=command)
assert case['selectedEnvironment'] == policy['environment'] and case['gpuEvidenceAccepted'] is True
assert policy['originalTolerance'] == dict(meanAbsoluteChannelError=0.1, fractionOverTwo=0.005)
assert policy['fixtureOracleAndNativeTestBodyUnchanged'] is True and policy['historicalProjectSdkAdmission'] is False
assert receipt['qualification'] == 'DIAGNOSTIC_GPU_VARIABLE_ONLY_NO_DEFAULT_CASE_ADMISSION'
assert receipt['formalAdmission'] is False and receipt['originalNvidiaFailurePreserved'] is True
original = read(policy['originalNvidiaCase']); assert original['id'] == name and original['nativeHarnessStatus'] == 'FAIL' and original['exitCode'] == 101
original_contract = read(Path(policy['originalNvidiaCase']).parent / 'contract.json')
assert original_contract['testExecutable'] == policy['executable'] and original_contract['testExecutableSha256'] == policy['executableSha256']
binding = read(policy['buildBinding']); assert len(binding['sourceHashes']) == 1682 and binding['snapshot'] == policy['executable']
assert digest(policy['executable']) == policy['executableSha256'] == binding['sha256']
assert len(policy['explicitPriorSourceAliases']) == 1
for alias in policy['explicitPriorSourceAliases']:
    assert binding['sourceHashes'][alias['source']] == alias['sha256'] == digest(alias['snapshot'])
    assert alias['sha256'] == '0abf0a6c45c1eb6bafd5e77fcf7ad2fd7dbfdae74c7641cfd38cc1ceff199172'
for p, h in binding['sourceHashes'].items():
    alias = next((a for a in policy['explicitPriorSourceAliases'] if a['source'] == p and a['sha256'] == h), None)
    assert digest(alias['snapshot'] if alias else p) == h, p
fixture = read(policy['fixture']); original_fixture = read(policy['fixtureSource']); expected = copy.deepcopy(original_fixture)
expected['root'] = str(out / 'resources'); assert fixture == expected and fixture['expression'] is True and fixture['peakTick'] == 30
assert len(policy['copies']) == 17
for item in policy['copies']: bind(item['source'], item['sha256']); bind(item['copy'], item['sha256'])
text = (out / 'stdout.txt').read_text(encoding='utf8'); stderr = (out / 'stderr.txt').read_text(encoding='utf8')
assert text.count('running 1 test') == 1 and text.count('test ' + name + ' ... ') == 1
expected_summary = r'test result: ok\. 1 passed; 0 failed; 0 ignored; 0 measured; \d+ filtered out;' if native_pass else r'test result: FAILED\. 0 passed; 1 failed; 0 ignored; 0 measured; \d+ filtered out;'
assert re.search(expected_summary, text)
tree = ast.parse((ROOT / 'scripts/engine/run-r16-morph-gpu-isolation.py').read_text(encoding='utf8'))
predicate = next(n.value for n in ast.walk(tree) if isinstance(n, ast.Assign) and len(n.targets) == 1 and isinstance(n.targets[0], ast.Name) and n.targets[0].id == 'passed')
code = compile(ast.Expression(predicate), str(config), 'eval')
positive = text if native_pass else 'running 1 test\ntest ' + name + ' ... ok\ntest result: ok. 1 passed; 0 failed; 0 ignored; 0 measured; 111 filtered out;'
check = lambda value, exit_code=0: bool(eval(code, dict(re=re, text=value, name=name, code=exit_code)))
assert check(positive); controls = []
for key, value, exit_code in [('zero-tests', positive.replace('running 1 test', 'running 0 tests'), 0), ('wrong-case', positive.replace(name, 'wrong_case'), 0),
                              ('duplicate-case', positive + 'test ' + name + ' ... ok\n', 0), ('failed-count', positive.replace('1 passed; 0 failed', '0 passed; 1 failed'), 0),
                              ('ignored', positive.replace('0 ignored', '1 ignored'), 0), ('nonzero-exit', positive, 71)]:
    assert not check(value, exit_code); controls.append(dict(id=key, status='PASS'))
actual = [s for s in stderr.splitlines() if s.startswith('animation-profile-adapter ')]
accept = lambda lines: bool(lines) and all('Intel(R) Iris(R) Xe Graphics' in s and 'device_type: IntegratedGpu' in s and 'backend: Vulkan' in s for s in lines)
assert actual == case['actualAdapterRaw'] and accept(actual)
for key, lines in [('missing-adapter', []), ('wrong-device', [s.replace('Intel(R) Iris(R) Xe Graphics', 'NVIDIA GeForce RTX 3060 Laptop GPU') for s in actual]), ('wrong-backend', [s.replace('Vulkan', 'Dx12') for s in actual])]:
    assert not accept(lines); controls.append(dict(id=key, status='PASS'))


def compare(a, b):
    a, b = Image.open(a).convert('RGBA'), Image.open(b).convert('RGBA')
    assert a.size == b.size == (640, 480)
    left, right = a.tobytes(), b.tobytes(); hist = [0] * 256
    for x, y in zip(left, right): hist[abs(x - y)] += 1
    differing_pixels = sum(left[i:i + 4] != right[i:i + 4] for i in range(0, len(left), 4))
    return dict(meanAbsoluteChannelError=sum(i * count for i, count in enumerate(hist)) / len(left),
                fractionOverTwo=sum(hist[3:]) / len(left), differingRgbaChannels=len(left) - hist[0], differingRgbaPixels=differing_pixels,
                maximumChannelDelta=max(i for i, count in enumerate(hist) if count), absoluteChannelDeltaHistogram=hist)


names = ['rest', 'morph-motion', *policy['expectedExpressionNames']]; measurements = []
for label in names:
    native = out / ('native-' + label + '.png')
    if not native.exists(): continue
    row = dict(name=label, irisVersusHistoricalWebgl=compare(native, out / (label + '.png')))
    old = Path(policy['originalNvidiaOutput']) / ('native-' + label + '.png')
    if old.exists():
        bind(old, digest(old)); row['nvidiaVersusHistoricalWebgl'] = compare(old, out / (label + '.png'))
        row['irisVersusSameBinaryNvidia'] = compare(native, old)
    measurements.append(row)
assert len(measurements) >= 2
for label in ['seek', 'override', 'rebuilt']:
    a = out / ('native-' + label + '.png'); b = out / ('native-' + ('rest' if label == 'seek' else 'morph-motion') + '.png')
    assert compare(a, b)['differingRgbaChannels'] == 0
if native_pass:
    report = read(out / 'native-result.json')
    assert report['passed'] is True and report['seekExact'] and report['overrideExact'] and report['rebuildExact'] and report['staleRejected']
    assert len(report['expressions']) == 3 and len(measurements) == 5 and len(actual) == 13
    for row in measurements:
        values = row['irisVersusHistoricalWebgl']; assert values['meanAbsoluteChannelError'] <= 0.1 and values['fractionOverTwo'] <= 0.005
    for row in report['crossRenderer'] + report['expressions']:
        measured = next(v['irisVersusHistoricalWebgl'] for v in measurements if v['name'] == row['name'])
        assert measured['meanAbsoluteChannelError'] == row.get('meanAbsoluteChannelError', row.get('mean'))
        assert measured['fractionOverTwo'] == row['fractionOverTwo']
else:
    report = None; assert not (out / 'native-result.json').exists() and 'panicked at' in stderr
smile = next((v for v in measurements if v['name'] == 'expression-smile'), None)
assert smile is not None and smile['nvidiaVersusHistoricalWebgl']['meanAbsoluteChannelError'] == 0.1057080078125
status = 'PASS_MORPH_ALTERNATE_ADAPTER_EVIDENCE_AUDIT_ONLY'
result = dict(identity='r16-morph-gpu-isolation-audit/1', status=status,
              cases=[dict(id=k, status='PASS') for k in ['same-original-binary-and-explicit-source-epoch', 'all-neutral-bytes-and-original-oracles',
                                                       'one-terminal-original-native-process', 'actual-alternative-hardware-adapter-only', 'independent-native-webgl-and-cross-adapter-image-measurements']],
              controls=controls, nativeOutcomes=receipt['cases'], hashes=hashes, changedInputs=[], failures=[], skips=[],
              nativeDiagnosticStatus=case['nativeHarnessStatus'], originalNvidiaFailurePreserved=True, selectedOriginalOutcomesChanged=False,
              explicitPriorSourceAliases=policy['explicitPriorSourceAliases'], currentSourceQualification='NOT_RUN',
              originalTolerance=policy['originalTolerance'], actualAdapterRaw=actual, independentByteIdenticalCopies=17,
              measurements=measurements, completeNativeReport=report, nativeAssertionsOraclesAndThresholdsUnchanged=True,
              historicalWebglAdapterProvenance='UNKNOWN', historicalProjectSdkAdmission=False, productChanged=False,
              StudioMemoryLeakRootCause='UNRESOLVED', StudioMainPassGpuQualification='NOT_RUN',
              diagnosticOnly=True, qualification='NOT_RUN', formalAdmission=False, scope=policy['scope'])
with (out / 'audit-result.json').open('x', encoding='utf8') as stream: json.dump(result, stream, indent=2)
print(json.dumps(dict(status=status, nativeDiagnosticStatus=case['nativeHarnessStatus'], cases=5, controls=len(controls), actualGpuContexts=len(actual),
                      measurements=[{k: v for k, v in row.items() if k == 'name' or isinstance(v, dict) and v is None} | {k: {x: y for x, y in v.items() if x != 'absoluteChannelDeltaHistogram'} for k, v in row.items() if isinstance(v, dict)} for row in measurements])))
