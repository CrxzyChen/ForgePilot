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
        assert a.size == b.size and a.size in ((640, 480), (256, 256), (320, 240))
        aa, bb = a.tobytes(), b.tobytes()
        channels = sum(x != y for x, y in zip(aa, bb))
        pixels = sum(aa[i:i+4] != bb[i:i+4] for i in range(0, len(aa), 4))
    return dict(first=str(first), second=str(second), size=list(a.size), differingRgbaChannels=channels, differingRgbaPixels=pixels)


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
assert len(receipt['cases']) == 7 and not receipt['changedInputs'] and not receipt['skips']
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
assert len(proof) == 6 and sum(p['assertions'] for p in proof) == 44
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
    assert Path(row['copy']).is_relative_to(out / f"case-{row['case']}")
for row in projection['projections']:
    before, after = read(row['source']), read(row['copy'])
    reconstructed = copy.deepcopy(after)
    for relocation in row['relocations']:
        tokens = relocation['tokens']
        assert tokens == ['root'] or tokens == ['output'] or (len(tokens) == 3 and tokens[0] == 'scenarios' and tokens[2] == 'root')
        target = reconstructed
        for token in tokens[:-1]: target = target[token]
        assert target[tokens[-1]] == relocation['after']
        assert Path(relocation['after']).is_relative_to(out / f"case-{row['case']}")
        target[tokens[-1]] = relocation['before']
    assert reconstructed == before
    if row['bytesExact']:
        assert Path(row['source']).read_bytes() == Path(row['copy']).read_bytes()
machine=read(contract['cases'][2]['fixture'])
assert reference['weights']==machine['expected']
root_snapshot=read(contract['cases'][5]['fixture'])
root_draw=root_snapshot['payload']['drawables'][0]
assert reference['actor']['translation']==root_draw['transform3d']['position']
assert reference['actor']['rotation']==root_draw['transform3d']['rotation']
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
    exact_names = []
    fixture=read(selected['fixture'])
    def cross_renderer(name):
        with Image.open(folder/f'{name}.png') as web, Image.open(folder/f'native-{name}.png') as native:
            web,native=web.convert('RGBA'),native.convert('RGBA')
            assert web.size==native.size==(640,480)
            delta=[abs(x-y) for x,y in zip(web.tobytes(),native.tobytes())]
            mean=sum(delta)/len(delta)
            fraction=sum(d>2 for d in delta)/len(delta)
            assert mean<=0.1 and fraction<=0.005
        return dict(name=name,meanAbsoluteChannelError=mean,fractionOverTwo=fraction, historicalWebGlOracle=True)
    if index==0:
        frames=fixture['frames']
        assert len(frames)==9 and fixture.get('scenario')!='script'
        names=[f"layer-{f['index']}.png" for f in frames]
        for group in range(3):
            for offset in [1,2]:
                row=compare(folder/names[group*3],folder/names[group*3+offset]);assert row['differingRgbaPixels']>50
                observations.append(dict(kind='layer-parameter-motion',**row))
        exact_names=[(names[0],names[3]),(names[0],names[6]),(names[1],'rebuilt.png')]
        assert not (folder/'invalid.png').exists()
    elif index==1:
        report=read(folder/'native-result.json')
        assert all(report[k] is True for k in ['passed','seekExact','overrideExact','rebuildExact','staleRejected'])
        motion=compare(folder/'native-rest.png',folder/'native-morph-motion.png')
        assert motion['differingRgbaPixels']>100 and report['motionPixels']==motion['differingRgbaPixels']
        observations.append(dict(kind='morph-motion',**motion))
        exact_names=[('native-rest.png','native-seek.png'),('native-morph-motion.png','native-override.png'),('native-morph-motion.png','native-rebuilt.png')]
        for stored in report['crossRenderer']:
            row=cross_renderer(stored['name']);assert row['meanAbsoluteChannelError']==stored['meanAbsoluteChannelError'] and row['fractionOverTwo']==stored['fractionOverTwo']
            observations.append(dict(kind='historical-webgl-morph-reference',**row))
        assert fixture['expression'] is True and len(report['expressions'])==3
        for stored in report['expressions']:
            row=cross_renderer(stored['name']);assert row['meanAbsoluteChannelError']==stored['mean'] and row['fractionOverTwo']==stored['fractionOverTwo']
            visible=compare(folder/f"native-{stored['name']}.png",folder/'native-rest.png');assert visible['differingRgbaPixels']>100
            observations.extend([dict(kind='historical-webgl-expression-reference',**row),dict(kind='expression-visible',**visible)])
        reports.append(dict(case=index,report=report, measuredFields=['motionPixels','crossRenderer','expressions']))
        assert not (folder/'invalid-morph.png').exists()
    elif index==2:
        report=read(folder/'native-result.json')
        assert all(report[k] is True for k in ['passed','analyticOverrideExact','rebuildExact','staleCheckpointRejected'])
        assert fixture['snapshot']['payload']['drawables'][0]['animation']['schemaVersion']=='1.7.0'
        for stored in report['comparisons']:
            row=cross_renderer(stored['name']);assert row['meanAbsoluteChannelError']==stored['mean'] and row['fractionOverTwo']==stored['fractionOverTwo']
            observations.append(dict(kind='historical-webgl-machine-reference',**row))
        for name in ['zero','one']:
            visible=compare(folder/'native-blend.png',folder/f'native-{name}.png');assert visible['differingRgbaPixels']>100
            observations.append(dict(kind='machine-blended-morph',**visible))
        exact_names=[('native-blend.png','native-explicit.png'),('native-blend.png','native-rebuilt.png')]
        reports.append(dict(case=index,report=report, measuredFields=['comparisons']))
        assert not (folder/'invalid-machine.png').exists() and not (folder/'invalid-node-machine.png').exists()
    elif index in [3,6]:
        draw=fixture['snapshot']['payload']['drawables'][0]
        motion=compare(folder/'native-rest.png',folder/'native-retarget-motion.png')
        if index==3:
            assert 'rootMotion' not in draw and motion['differingRgbaPixels']>100
            observations.append(dict(kind='ordinary-retarget-motion',**motion))
        else:
            assert 'rootMotion' in draw and motion['differingRgbaPixels']==0
            exact_names.append(('native-rest.png','native-retarget-motion.png'))
        exact_names.extend([('native-rest.png','native-seek.png'),('native-retarget-motion.png','native-rebuilt.png')])
        assert not (folder/'invalid-retarget.png').exists()
    elif index==4:
        resource_root=Path(selected['fixture']).parent
        motion=compare(resource_root/'scene-0.png',resource_root/'scene-60.png');assert motion['differingRgbaPixels']>100
        observations.append(dict(kind='scene-animation-motion',**motion))
        paused=compare(resource_root/'scene-0.png',resource_root/'paused.png');assert paused['differingRgbaChannels']==0;pairs.append(paused)
        assert not (resource_root/'stale-mesh.png').exists() and not (resource_root/'changed-mesh.png').exists()
        assert len(read(resource_root/'bounds.json'))==2
        reports.append(dict(case=index,boundsAndCenters='ORIGINAL_NATIVE_ASSERTIONS_REACHED_AND_PASSED_NO_SEPARATE_NUMERIC_STREAM_EXPORTED', staticModelMutation='ORIGINAL_NATIVE_HASH_REJECTION_ASSERTIONS_REACHED_AND_INPUT_RESTORED'))
    elif index==5:
        original=folder/'native-root-original.png'
        with Image.open(original) as image:
            image=image.convert('RGBA');assert image.size==(320,240)
            green=sum(pixel[1]>min(255,pixel[0]+20) for pixel in image.get_flattened_data())
        assert green>100
        row=compare(original,folder/'native-root-extracted.png');assert row['differingRgbaPixels']<20
        observations.append(dict(kind='root-world-pose',greenPixels=green,originalThreshold='DIFFERING_RGBA_PIXELS_LT_20',**row))
        if row['differingRgbaChannels']==0:pairs.append(row)
        assert not (folder/'invalid-root.png').exists()
    for first, second in exact_names:
        row = compare(folder / first, folder / second)
        assert row['differingRgbaChannels'] == 0
        pairs.append(row)
failures = [c['id'] for c in receipt['cases'] if c['status'] != 'PASS']
assert receipt['failures'] == failures
assert receipt['status'] == ('PASS_SEVEN_ORIGINAL_ANIMATION_MODE_HARNESSES_ONLY' if not failures else 'MIXED_OR_FAILED_ORIGINAL_ANIMATION_MODE_BATCH')
for path, expected in hashes.items():
    assert digest(path) == expected, path
result = dict(identity=policy['identity'], status='PASS_EVIDENCE_AUDIT_WITH_PRESERVED_NATIVE_FAILURES_ONLY' if failures else 'PASS_EVIDENCE_AUDIT_ORIGINAL_ANIMATION_MODE_IDENTITIES_ONLY',
    cases=[dict(id=name, status='PASS') for name in ('current-build-and-original-preserved-identities', 'neutral-resource-root-output-projections-and-current-skeleton-reference',
        'durable-terminal-original-harness-outcomes', 'actual-hardware-and-exported-pixel-assertions', 'false-execution-and-device-rejections')],
    receipt=policy['receipt'], nativeOutcomes=receipt['cases'], nativeFailures=failures, originalAssertions=proof,
    originalHistoricalTestBodyMacroAssertions=44, actualHardwareGpuContexts=len(adapters), actualAdapterRaw=adapters,
    independentExactRgbaComparisons=pairs, measuredPixelObservations=observations, nativeReports=reports, controls=controls, hashes=hashes,
    changedInputs=[], failures=[], skips=[], formalAdmission=False, qualification='NOT_RUN', originalDefaultSuiteIgnoredCount=112,
    historicalProjectSdkAdmission=False, publicSdkSupportEstablished=False, actualWindowMinimize='NOT_RUN',
    studioMemoryLeakRootCause='UNRESOLVED', scope=contract['scope'])
with Path(policy['output']).open('x', encoding='utf8') as stream:
    stream.write(json.dumps(result, indent=2) + '\n')
print(json.dumps(dict(status=result['status'], nativeFailures=failures, nativePasses=7-len(failures), controls=len(controls), hardwareContexts=len(adapters), exactPairs=len(pairs), observations=observations)))
