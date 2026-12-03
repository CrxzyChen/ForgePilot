"""Audit the original 100-cycle test; report memory without admitting an RSS gate."""
import ast
import hashlib
import json
from pathlib import Path
import re
import statistics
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
assert receipt['status'] == 'PASS_ORIGINAL_FROZEN_RELEASE_LIFECYCLE_ONLY'
assert len(receipt['cases']) == 1 and not receipt['changedInputs'] and not receipt['failures'] and not receipt['skips']
assert receipt['productSourceChanged'] is False and receipt['protectedReleasePlayerUnchanged'] is True
assert receipt['formalAdmission'] is False and receipt['qualification'] == 'NOT_RUN'
assert receipt['memoryMeasurement'] == 'OBSERVATION_ONLY_NO_NUMERIC_RSS_ACCEPTANCE_OR_STUDIO_TRANSFER'
build = read(contract['testBuildBinding'])
admit_profile = lambda b: b['profile'] == 'release' and b['compilerProfile']['opt_level'] == '3' and b['compilerProfile']['test'] is True
assert admit_profile(build)
assert len(build['sourceHashes']) == 1682 and build['protectedReleasePlayerUnchanged'] is True
assert build['snapshot'] == contract['testExecutable'] and build['sha256'] == contract['testExecutableSha256']
assert all(contract['inputs'][p] == h for p, h in build['sourceHashes'].items())
ledger = read(ROOT / contract['originalLedger'])['cases'][2]['details']['originalRustIgnores']
assert len(ledger) == 112 and sum(c['target'] == 'player' and c['name'] == contract['test'] for c in ledger) == 1
proof = read(policy['assertions'])
selected = [p for p in proof['proof'] if p['originId'] == contract['originalAssertionId']]
assert len(selected) == 1 and selected[0]['beforeHash'] == selected[0]['afterHash']
static = subprocess.run(['node', '--input-type=module', '-e',
    "import {retainedRustAssertions} from './scripts/engine/rust-preservation.ts'; console.log(JSON.stringify(retainedRustAssertions().proof.filter(p=>p.originId===process.argv[1])));",
    contract['originalAssertionId']], cwd=ROOT, capture_output=True, text=True, encoding='utf8', check=True, timeout=30)
assert json.loads(static.stdout) == selected
assert contract['frozenParameters'] == dict(cycles=100, warmupSeconds=10, baselineWindowSeconds=60,
    settleSecondsPerCycle=5, finalWindowSeconds=60, drawables=8, requiredGpu='Iris Xe', requiredBackend='Vulkan')
assert contract['sampleIntervalSeconds'] == 0.5 and contract['nativeTimeoutSeconds'] == 1200
provenance = read(out / 'fixture-provenance.json')
assert provenance['historicalProjectSdkAdmission'] is False
assert len(provenance['copies']) == 13
for row in provenance['copies']:
    bind(row['source'], row['sha256'])
    bind(row['copy'], row['sha256'])
    assert row['sha256'] == row['originalReportedHash']
preflight = read(contract['devicePreflight'])
assert preflight['status'] == 'PASS_REAL_IRIS_XE_VULKAN_DEVICE_PREFLIGHT_ONLY'
assert preflight['driverSelectionOnlyInOwnedChildEnvironment'] is True and preflight['persistentSystemSettingsChanged'] is False
assert contract['environment']['VK_DRIVER_FILES'] == read(Path(contract['devicePreflight']).parent / 'contract.json')['environment']['VK_DRIVER_FILES']
case = receipt['cases'][0]
assert case == read(out / 'native-outcome.json')
assert case['id'] == contract['test'] and case['status'] == case['nativeHarnessStatus'] == 'PASS'
assert type(case['pid']) is int and case['pid'] > 0 and case['exitCode'] == 0
assert case['timedOut'] is False and case['samplingError'] is None
assert case['processMetadata'] == 'RECORDED_BY_DURABLE_COLLECTOR'
assert case['command'] == [contract['testExecutable'], '--exact', case['id'], '--ignored', '--nocapture', '--test-threads=1']
assert case['selectedEnvironment'] == contract['environment']
assert read(out / 'native-started.json') == dict(pid=case['pid'], command=case['command'], selectedEnvironment=case['selectedEnvironment'])
text = (out / 'stdout.txt').read_text(encoding='utf8')
tree = ast.parse(Path(policy['runner']).read_text(encoding='utf8'))
predicate = next(n.value for n in ast.walk(tree) if isinstance(n, ast.Assign) and len(n.targets) == 1
                 and isinstance(n.targets[0], ast.Name) and n.targets[0].id == 'passed')
code = compile(ast.Expression(predicate), policy['runner'], 'eval')
name = case['id']
check = lambda value, exit_code=0: bool(eval(code, dict(re=re, text=value, name=name, exit_code=exit_code)))
assert check(text, case['exitCode'])
controls = []
for key, value, exit_code in [('zero-tests', text.replace('running 1 test', 'running 0 tests'), 0),
    ('wrong-identity', text.replace(name, 'wrong_original_case'), 0),
    ('duplicate-identity', text + 'test ' + name + ' ... ok\n', 0),
    ('failed-count', text.replace('1 passed; 0 failed', '0 passed; 1 failed'), 0),
    ('ignored', text.replace('0 ignored', '1 ignored'), 0), ('nonzero-exit', text, 71)]:
    assert not check(value, exit_code)
    controls.append(dict(id=key, status='PASS'))
raw = (out / 'stderr.txt').read_text(encoding='utf8')
adapter = [s for s in raw.splitlines() if s.startswith('animation-profile-adapter ')]
admit_gpu = lambda lines: len(lines) == 1 and 'Iris' in lines[0] and 'device_type: IntegratedGpu' in lines[0] and 'backend: Vulkan' in lines[0]
assert adapter == case['actualAdapterRaw'] and admit_gpu(adapter) and case['hardwareAdapterAccepted'] is True
for key, lines in [('missing-adapter', []), ('wrong-gpu', [adapter[0].replace('Iris', 'Other')]),
                   ('cpu-adapter', [adapter[0].replace('IntegratedGpu', 'Cpu')]), ('wrong-backend', [adapter[0].replace('Vulkan', 'Dx12')])]:
    assert not admit_gpu(lines)
    controls.append(dict(id=key, status='PASS'))
wrong_profile = dict(build, profile='debug')
assert not admit_profile(wrong_profile)
controls.append(dict(id='debug-profile-rejected', status='PASS'))
data = read(out / 'native/lifecycle.json')
admit_cycles = lambda rows: len(rows) == 100 and [r['cycle'] for r in rows] == list(range(1, 101))
assert data['result'] == 'PASS' and data['fullPerformanceQualification'] == 'NOT_RUN'
assert admit_cycles(data['cycles'])
for row in data['cycles']:
    assert type(row['staticGpuPayloadBytesWhileLoaded']) is int and row['staticGpuPayloadBytesWhileLoaded'] > 0
    assert {k: v for k, v in row.items() if k not in ['cycle', 'staticGpuPayloadBytesWhileLoaded']} == dict(
        coldParses=1, coldDecodes=4, coldStaticUploads=4, warmAdditionalWork=0, rejectedMutations=3,
        pixelDifference=0, releasedOwners=0, releasedCounters=0)
assert data['adapter'] == adapter[0].removeprefix('animation-profile-adapter ')
assert read(out / 'native/phase.json')['phase'] == 'complete' and read(out / 'native/phase.json')['cycle'] == 100
assert not list((out / 'native').glob('rejected-*.png'))
assert not (out / 'fixture/unrelated.txt').exists()
with Image.open(out / 'native/reference.png') as a, Image.open(out / 'native/restored.png') as b:
    a, b = a.convert('RGBA'), b.convert('RGBA')
    assert a.size == b.size == (1280, 720) and a.tobytes() == b.tobytes()
samples = [json.loads(s) for s in (out / 'process-memory.jsonl').read_text(encoding='utf8').splitlines()]
assert len(samples) == case['samples'] and samples
assert [r['sequence'] for r in samples] == list(range(len(samples)))
assert all(r['pid'] == case['pid'] and r['workingSetBytes'] > 0 and r['privateCommitBytes'] > 0 for r in samples)
assert all(a['monotonicNs'] < b['monotonicNs'] for a, b in zip(samples, samples[1:]))
for row in samples:
    if row['phase']:
        assert row['phase']['pid'] == case['pid']
assert {r['phase']['cycle'] for r in samples if r['phase'] and r['phase']['phase'] == 'settle'} == set(range(1, 101))
admit_samples = lambda rows: bool(rows) and all(any(r['phase'] and r['phase']['phase'] == stage for r in rows) for stage in ['baseline', 'final'])
assert admit_samples(samples)
for key, rows, predicate in [('shortened-cycle-count', data['cycles'][:-1], admit_cycles),
    ('duplicate-cycle', data['cycles'][:-1] + [data['cycles'][0]], admit_cycles),
    ('zero-memory-samples', [], admit_samples),
    ('missing-final-window', [r for r in samples if not r['phase'] or r['phase']['phase'] != 'final'], admit_samples)]:
    assert not predicate(rows)
    controls.append(dict(id=key, status='PASS'))
windows = {}
for phase in ['baseline', 'final']:
    values = [r for r in samples if r['phase'] and r['phase']['phase'] == phase]
    windows[phase] = dict(samples=len(values), observedSpanSeconds=(values[-1]['monotonicNs'] - values[0]['monotonicNs']) / 1e9,
        workingSetMiB=dict(min=min(r['workingSetBytes'] for r in values) / 1048576,
            median=statistics.median(r['workingSetBytes'] for r in values) / 1048576, max=max(r['workingSetBytes'] for r in values) / 1048576),
        privateCommitMiB=dict(min=min(r['privateCommitBytes'] for r in values) / 1048576,
            median=statistics.median(r['privateCommitBytes'] for r in values) / 1048576, max=max(r['privateCommitBytes'] for r in values) / 1048576))
for path, expected in hashes.items():
    assert digest(path) == expected, path
result = dict(identity=policy['identity'], status='PASS_ORIGINAL_FROZEN_RELEASE_LIFECYCLE_ONLY',
    cases=[dict(id=name, status='PASS') for name in ['current-release-build-original-ledger-and-body-preservation',
        'original-neutral-byte-identical-fixture-and-required-iris-vulkan', 'terminal-native-100-cycle-owner-pixel-and-mutation-assertions',
        'owned-process-observations-without-rss-acceptance-transfer', 'false-execution-device-profile-and-trace-rejections']],
    selectedOriginalIgnoredIdentities=[dict(target='player', name=case['id'])], nativeOutcomes=[case],
    originalAssertions=selected, originalHistoricalTestBodyMacroAssertions=selected[0]['assertions'],
    originalFrozenParameters=contract['frozenParameters'], cycles=data['cycles'],
    counterScope='ACTUAL_NATIVE_ASSERTIONS_PLUS_LITERAL_SUMMARIES_LOADED_STATIC_PAYLOAD_SEPARATELY_EXPORTED',
    independentExactRgbaComparisons=[dict(first=str(out / 'native/reference.png'), second=str(out / 'native/restored.png'), differingRgbaPixels=0, size=[1280, 720])],
    original100NativePixelAssertions='EXECUTED_NOT_100_INDEPENDENTLY_EXPORTED_IMAGES', actualAdapterRaw=adapter,
    memoryWindows=windows, finalMinusBaselineMedianWorkingSetMiB=windows['final']['workingSetMiB']['median'] - windows['baseline']['workingSetMiB']['median'],
    finalMinusBaselineMedianPrivateCommitMiB=windows['final']['privateCommitMiB']['median'] - windows['baseline']['privateCommitMiB']['median'],
    memoryQualification='NOT_RUN_OBSERVATION_ONLY_NOT_STUDIO_FIXED_WORKLOAD_OR_REFERENCE_CALIBRATION',
    originalDefaultSuiteIgnoredCount=112, historicalProjectSdkAdmission=False, receipt=policy['receipt'],
    controls=controls, hashes=hashes, changedInputs=[], failures=[], skips=[], formalAdmission=False, qualification='NOT_RUN', scope=contract['scope'])
with Path(policy['output']).open('x', encoding='utf8') as stream:
    stream.write(json.dumps(result, indent=2) + '\n')
print(json.dumps(dict(status=result['status'], cycles=100, auditCases=5, controls=len(controls), samples=len(samples),
    memoryWindows=windows, medianWorkingSetGrowthMiB=result['finalMinusBaselineMedianWorkingSetMiB'],
    medianPrivateCommitGrowthMiB=result['finalMinusBaselineMedianPrivateCommitMiB'], memoryQualification=result['memoryQualification'])))
