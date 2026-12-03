"""Audit exact original outcomes, input closure, private resource capture and exported pixels."""
import ast
import copy
import hashlib
import json
from pathlib import Path
import re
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
    path = str(Path(path).resolve())
    assert digest(path) == expected, path
    assert path not in hashes or hashes[path] == expected
    hashes[path] = expected


def compare(first, second):
    with Image.open(first) as a, Image.open(second) as b:
        a, b = a.convert('RGBA'), b.convert('RGBA')
        assert a.size == b.size == (640, 480)
        aa, bb = a.tobytes(), b.tobytes()
        channels = sum(x != y for x, y in zip(aa, bb))
        pixels = sum(aa[i:i+4] != bb[i:i+4] for i in range(0, len(aa), 4))
    return dict(first=str(first), second=str(second), size=[640, 480], differingRgbaChannels=channels, differingRgbaPixels=pixels)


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
assert len(receipt['cases']) == 6 and not receipt['changedInputs'] and not receipt['skips']
assert receipt['formalAdmission'] is False and receipt['qualification'] == 'NOT_RUN'
assert receipt['productRebuilt'] is False and receipt['currentTestExecutableReused'] is True
build = read(contract['testBuildBinding'])
assert len(build['sourceHashes']) == 1682
assert build['snapshot'] == contract['testExecutable'] and build['sha256'] == contract['testExecutableSha256']
assert all(contract['inputs'][p] == h for p, h in build['sourceHashes'].items())
ledger = read(contract['originalLedger'])['cases'][2]['details']['originalRustIgnores']
assert len(ledger) == 112
for row in contract['cases']:
    assert sum(c['target'] == 'player' and c['name'] == row['id'] for c in ledger) == 1
reference = read(contract['reference'])
proof = reference['proof']
assert len(proof) == 6 and sum(p['assertions'] for p in proof) == 47
assert all(p['beforeHash'] == p['afterHash'] and p['execution'] == 'SOURCE_PRESERVATION_ONLY' for p in proof)
static = subprocess.run(['node', '--input-type=module', '-e',
    "import {retainedRustAssertions} from './scripts/engine/rust-preservation.ts'; const ids=new Set(JSON.parse(process.argv[1]));console.log(JSON.stringify(retainedRustAssertions().proof.filter(p=>ids.has(p.originId))));",
    json.dumps([r['originalAssertionId'] for r in contract['cases']])], cwd=ROOT, capture_output=True, text=True, encoding='utf8', check=True, timeout=30)
assert json.loads(static.stdout) == proof
projection = read(out / 'fixture-projection.json')
assert projection['historicalProjectSdkAdmission'] is False
for row in projection['copies']:
    bind(row['source'], row['sha256'])
    bind(row['copy'], row['sha256'])
    assert Path(row['copy']).is_relative_to(out / f"case-{row['case']}" / 'resources')
for row in projection['projections']:
    assert row['changedFields'] == ['root']
    before, after = read(row['source']), read(row['copy'])
    reconstructed = copy.deepcopy(after)
    reconstructed['root'] = before['root']
    assert reconstructed == before
    assert Path(after['root']) == out / f"case-{row['case']}" / 'resources'
for row in reference['results']:
    case = next(c for c in contract['cases'] if c['id'] == row['id'])
    assert row['exact'] is True and row['actual'] == read(case['fixture'])[row['expectedField']]
tree = ast.parse(Path(policy['runner']).read_text(encoding='utf8'))
predicate = next(n.value for n in ast.walk(tree) if isinstance(n, ast.Assign) and len(n.targets) == 1 and isinstance(n.targets[0], ast.Name) and n.targets[0].id == 'passed')
code = compile(ast.Expression(predicate), policy['runner'], 'eval')
controls, adapters, pairs, observations, reports = [], [], [], [], []
for index, (case, selected) in enumerate(zip(receipt['cases'], contract['cases'])):
    assert case['id'] == selected['id'] and case == read(out / f'case-{index}.json')
    assert type(case['pid']) is int and case['pid'] > 0 and case['timedOut'] is False
    assert case['command'] == [contract['testExecutable'], '--exact', case['id'], '--ignored', '--nocapture', '--test-threads=1']
    assert case['selectedEnvironment'] == selected['environment']
    assert read(out / f'case-{index}-started.json') == dict(id=case['id'], pid=case['pid'], command=case['command'])
    folder = out / f'case-{index}'
    text = (folder / 'stdout.txt').read_text(encoding='utf8')
    stderr = (folder / 'stderr.txt').read_text(encoding='utf8')
    name = case['id']
    check = lambda value, exit_code=0: bool(eval(code, dict(re=re, text=value, name=name, exit_code=exit_code)))
    passed = check(text, case['exitCode'])
    assert case['nativeHarnessStatus'] == ('PASS' if passed else 'FAIL')
    if passed:
        variants = [('zero-tests', text.replace('running 1 test', 'running 0 tests'), 0),
            ('wrong-identity', text.replace(name, 'wrong_original_case'), 0), ('duplicate-identity', text + 'test ' + name + ' ... ok\n', 0),
            ('failed-count', text.replace('1 passed; 0 failed', '0 passed; 1 failed'), 0), ('ignored', text.replace('0 ignored', '1 ignored'), 0), ('nonzero-exit', text, 71)]
    else:
        check = lambda value, exit_code=101: bool(exit_code != 0 and value.count('running 1 test') == 1 and value.count('test ' + name + ' ... ') == 1 and re.search(r'test result: FAILED\. 0 passed; 1 failed; 0 ignored; 0 measured; \d+ filtered out;', value))
        assert check(text, case['exitCode']) and stderr.strip()
        variants = [('zero-tests-failure', text.replace('running 1 test', 'running 0 tests'), 101), ('wrong-identity-failure', text.replace(name, 'wrong_original_case'), 101),
            ('duplicate-identity-failure', text + 'test ' + name + ' ... FAILED\n', 101), ('zero-failed-count', text.replace('0 passed; 1 failed', '0 passed; 0 failed'), 101),
            ('ignored-failure', text.replace('0 ignored', '1 ignored'), 101), ('zero-exit-failure', text, 0)]
    for key, value, exit_code in variants:
        assert not check(value, exit_code)
        controls.append(dict(case=index, id=key, status='PASS'))
    actual = [line for line in stderr.splitlines() if line.startswith('animation-profile-adapter ')]
    assert actual == case['actualAdapterRaw']
    accept = lambda lines: bool(lines) and all(re.search(r'device_type: (DiscreteGpu|IntegratedGpu)', line) and 'backend: Vulkan' in line for line in lines)
    accepted = accept(actual) if selected['hardwareGpu'] else not actual
    assert accepted == case['hardwareAdapterAccepted']
    if actual:
        assert selected['hardwareGpu'] and accepted
        for key, lines in [('missing-adapter', []), ('cpu-adapter', [s.replace('DiscreteGpu', 'Cpu').replace('IntegratedGpu', 'Cpu') for s in actual]), ('wrong-backend', [s.replace('Vulkan', 'Dx12') for s in actual])]:
            assert not accept(lines)
            controls.append(dict(case=index, id=key, status='PASS'))
    adapters.extend(actual)
    assert case['status'] == ('PASS' if passed and accepted else 'FAIL')
    if case['status'] != 'PASS':
        continue
    if index in (0, 1, 2, 4, 5):
        report_name = {0:'native-bone-lod-cache-result.json', 1:'native-bone-lod-capture-result.json', 2:'native-bone-lod-render-result.json', 4:'native-capture-result.json', 5:'native-result.json'}[index]
        report = read(folder / report_name)
        assert report['passed'] is True
        assert all(value is True for key, value in report.items() if isinstance(value, bool))
        reports.append(dict(case=index, report=report, interpretation='Producer summaries backed by reached original assertions; only changedChannels is a separately exported measured counter.'))
    exact_names = []
    if index == 0:
        assert report['entryLimit'] == 64 and report['crossFrameQualityPreparations'] == 1
    elif index == 2:
        assert report['qualityPreparations'] == 1 and report['cacheReuses'] == 3 and report['reducedPaletteBones'] == 1
        visibility = read(folder / 'native-visibility-result.json')
        assert visibility == dict(passed=True, drawCachesReleased=True, restoredPixelsExact=True, skinningPipelineReleasedAndRebuilt=True, freshQualityPreparation=True, actualWindowMinimize='NOT_RUN')
        reports.append(dict(case=index, report=visibility, actualWindowMinimize='NOT_RUN'))
        motion = compare(folder / 'native-bone-rest.png', folder / 'native-bone-reduced.png')
        assert motion['differingRgbaChannels'] > 100
        observations.append(dict(kind='bone-motion', **motion))
        exact_names = [('native-bone-reduced.png', n) for n in ('native-bone-full.png', 'native-bone-rebuilt.png', 'native-visibility-restored.png')]
        assert not (folder / 'native-invalid.png').exists()
    elif index == 3:
        visible = compare(folder / 'native-follow.png', folder / 'native-owner-only.png')
        assert visible['differingRgbaPixels'] > 100
        observations.append(dict(kind='follow-visible', **visible))
        exact_names = [('native-follow.png', 'native-rebuilt.png')]
    elif index == 5:
        held = compare(folder / 'lod-held.png', folder / 'full-15.png')
        assert held['differingRgbaChannels'] > 20 and report['changedChannels'] == held['differingRgbaChannels']
        observations.append(dict(kind='lod-hold', **held))
        boundary = compare(folder / 'lod-held.png', folder / 'lod-next.png')
        assert boundary['differingRgbaChannels'] > 0
        observations.append(dict(kind='lod-boundary', **boundary))
        exact_names = [('full-8.png', 'lod-held.png'), ('lod-held.png', 'lod-interval.png'), ('near-lod.png', 'near-full.png')]
        assert not (folder / 'invalid.png').exists()
    for first, second in exact_names:
        row = compare(folder / first, folder / second)
        assert row['differingRgbaChannels'] == 0
        pairs.append(row)
failures = [c['id'] for c in receipt['cases'] if c['status'] != 'PASS']
assert receipt['failures'] == failures
assert receipt['status'] == ('PASS_SIX_ORIGINAL_LOD_FOLLOW_IDENTITIES_ONLY' if not failures else 'MIXED_OR_FAILED_ORIGINAL_LOD_FOLLOW_BATCH')
for path, expected in hashes.items():
    assert digest(path) == expected, path
result = dict(identity=policy['identity'], status='PASS_EVIDENCE_AUDIT_WITH_PRESERVED_NATIVE_FAILURES_ONLY' if failures else 'PASS_EVIDENCE_AUDIT_SIX_ORIGINAL_LOD_FOLLOW_IDENTITIES_ONLY',
    cases=[dict(id=name, status='PASS') for name in ('current-build-and-original-preserved-identities', 'neutral-resource-root-only-projections-and-current-capture-reference',
        'durable-terminal-original-harness-outcomes', 'actual-hardware-and-exported-pixel-assertions', 'false-execution-and-device-rejections')],
    receipt=policy['receipt'], nativeOutcomes=receipt['cases'], nativeFailures=failures, originalAssertions=proof,
    originalHistoricalTestBodyMacroAssertions=47, actualHardwareGpuContexts=len(adapters), actualAdapterRaw=adapters,
    independentExactRgbaComparisons=pairs, measuredPixelObservations=observations, nativeReports=reports, controls=controls, hashes=hashes,
    changedInputs=[], failures=[], skips=[], formalAdmission=False, qualification='NOT_RUN', originalDefaultSuiteIgnoredCount=112,
    historicalProjectSdkAdmission=False, publicSdkSupportEstablished=False, actualWindowMinimize='NOT_RUN',
    studioMemoryLeakRootCause='UNRESOLVED', scope=contract['scope'])
with Path(policy['output']).open('x', encoding='utf8') as stream:
    stream.write(json.dumps(result, indent=2) + '\n')
print(json.dumps(dict(status=result['status'], nativeFailures=failures, nativePasses=6-len(failures), controls=len(controls), hardwareContexts=len(adapters), exactPairs=len(pairs), observations=observations)))
