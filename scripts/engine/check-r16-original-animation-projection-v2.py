"""Audit fresh runtime references and unchanged original Player clock/pixel parity."""
import ast
import copy
import hashlib
import json
from pathlib import Path
import re
import sys
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))
config = Path(sys.argv[1]).resolve(); policy = read(config); hashes = {}


def digest(path):
    with Path(path).open('rb') as stream: return hashlib.file_digest(stream, 'sha256').hexdigest()


def bind(path, h):
    p = str(Path(path).resolve()); assert digest(p) == h, p
    assert p not in hashes or hashes[p] == h; hashes[p] = h


for p, h in policy['inputs'].items(): bind(p, h)
bind(config, digest(config)); receipt = read(policy['receipt']); out = Path(policy['receipt']).parent
bind(policy['receipt'], digest(policy['receipt'])); contract = read(out / 'contract.json')
for key in ['hashes', 'artifactHashes']:
    for p, h in receipt[key].items(): bind(p, h)
assert len(receipt['cases']) == 1 and not receipt['changedInputs'] and not receipt['skips'] and not receipt['failures']
assert receipt['status'] == 'PASS_ORIGINAL_ANIMATION_PROJECTION_HARNESS_ONLY'
assert receipt['formalAdmission'] is False and receipt['qualification'] == 'NOT_RUN'
build = read(contract['testBuildBinding'])
assert len(build['sourceHashes']) == 1682 and all(contract['inputs'][p] == h for p, h in build['sourceHashes'].items())
assert build['sha256'] == contract['testExecutableSha256'] and build['profile'] == 'debug' and build['compilerProfile']['opt_level'] == '3'
production = read(contract['producer'])
assert production['status'] == 'PASS_FRESH_CURRENT_SDK_ANIMATION_PROJECTION_FIXTURE_ONLY'
assert production['historicalProjectCopied'] is False and production['neutralResourcesIndividuallyCopied'] is True
assert production['currentCompilerAdmissionObserved'] is True and production['currentRuntimeSourceFramesObserved'] is True
assert production['originalTestIdentities'] == 677 and production['retainedMacroAssertions'] == 4234
assert len(production['proof']) == 1 and production['proof'][0]['beforeHash'] == production['proof'][0]['afterHash']
for key in ['generatedFiles', 'inputHashes']:
    for p, h in production[key].items(): bind(p, h)
assert digest(production['runtimeExecutable']) == production['runtimeExecutableSha256'] == '15cec297aad4001694663dae5918b0cb4971983844fd687fa2a122dc7956ee49'
assert [p['materials'] for p in production['projects']] == [1, 4, 8]
for project in production['projects']:
    assert any(t['id'] == 'core:game-sdk' and t['version'] == '2.0.0-preview.10' for t in project['installedTemplates'])
    assert digest(project['installedSdkDeclaration']['path']) == project['installedSdkDeclaration']['sha256']
    assert Path(project['root']).is_relative_to(out / 'fresh-exports')
    assert project['sdkVersion'] == 'game-sdk/2' and project['manifestVersion'] == 'game-project/7'
for item in production['copies']:
    bind(item['source'], item['sha256']); bind(item['copy'], item['sha256'])
    assert Path(item['copy']).is_relative_to(out / 'fresh-exports' / f"materials-{item['materials']}")
fixture = read(production['fixture'])


def valid_fixture(value, actors):
    try:
        assert [c['materials'] for c in value['cases']] == [1, 4, 8]
        assert len(actors) == 3
        for materials, case, actor in zip([1, 4, 8], value['cases'], actors):
            assert case['materials'] == actor['materials'] == materials
            assert [f['tick'] for f in case['frames']] == [0, 3, 4, 20]
            assert actor['pidAbsentAfterClose'] is True and actor['pidAfterClose'] == actor['pid'] and actor['sourceTicks'] == 20
            assert type(actor['pid']) is int and actor['pid'] > 0 and actor['persistenceAtTick5'] == 'SAVE_AND_LOAD_PASSED'
            assert actor['conversionDeltas'] == [dict(tick=t, delta=materials if t in [2, 4, 6, 8] else 0) for t in range(20)]
            assert all(f['snapshot']['tick'] == f['tick'] and len([d for d in f['snapshot']['payload']['drawables'] if d.get('animation')]) == 2 * materials for f in case['frames'])
        return True
    except (AssertionError, KeyError, TypeError): return False


assert valid_fixture(fixture, production['runtimeActors'])
for actor in production['runtimeActors']:
    started = read(out / 'fresh-exports' / f"runtime-{actor['materials']}-started.json")
    project = next(p for p in production['projects'] if p['materials'] == actor['materials'])
    assert started == dict(pid=actor['pid'], root=project['root'], executable=production['runtimeExecutable'])
for case, project in zip(fixture['cases'], production['projects']):
    package = read(project['package']); assert case['bundle'] == package['runtime']['native'] and case['scene'] == package['scene']
    for resource in case['bundle']['resources']:
        assert digest(Path(case['root']) / resource['projectPath']) == resource.get('derivedHash', resource['sourceHash'])
tree = ast.parse(Path(policy['runner']).read_text(encoding='utf8'))
predicate = next(n.value for n in ast.walk(tree) if isinstance(n, ast.Assign) and len(n.targets) == 1 and isinstance(n.targets[0], ast.Name) and n.targets[0].id == 'passed')
code = compile(ast.Expression(predicate), policy['runner'], 'eval'); controls = []
case = receipt['cases'][0]; selected = contract['cases'][0]
assert case == read(out / 'case-0.json') and case['id'] == selected['id'] and case['status'] == case['nativeHarnessStatus'] == 'PASS'
assert type(case['pid']) is int and case['pid'] > 0 and case['exitCode'] == 0 and not case['timedOut']
name = case['id']; expected = [contract['testExecutable'], '--exact', name, '--ignored', '--nocapture', '--test-threads=1']
assert case['command'] == expected and read(out / 'case-0-started.json') == dict(id=name, pid=case['pid'], command=expected)
assert case['selectedEnvironment'] == {**selected['environment'], 'TEMP': str(out / 'case-0/temporary'), 'TMP': str(out / 'case-0/temporary')}
text = (out / 'case-0/stdout.txt').read_text(encoding='utf8')
check = lambda value, exit_code=0: bool(eval(code, dict(re=re, text=value, name=name, exit_code=exit_code)))
assert check(text)
for key, value, exit_code in [('zero-tests', text.replace('running 1 test', 'running 0 tests'), 0), ('wrong-case', text.replace(name, 'wrong_case'), 0),
                              ('duplicate-case', text + 'test ' + name + ' ... ok\n', 0), ('failed-count', text.replace('1 passed; 0 failed', '0 passed; 1 failed'), 0),
                              ('ignored', text.replace('0 ignored', '1 ignored'), 0), ('nonzero-exit', text, 71)]:
    assert not check(value, exit_code); controls.append(dict(id=key, status='PASS'))
actual = [s for s in (out / 'case-0/stderr.txt').read_text(encoding='utf8').splitlines() if s.startswith('animation-profile-adapter ')]
assert actual == case['actualAdapterRaw'] and len(actual) == 24
accept = lambda lines: bool(lines) and all(re.search(r'device_type: (DiscreteGpu|IntegratedGpu)', s) and 'backend: Vulkan' in s for s in lines)
assert accept(actual)
for key, lines in [('missing-adapter', []), ('cpu-adapter', [s.replace('DiscreteGpu', 'Cpu').replace('IntegratedGpu', 'Cpu') for s in actual]), ('wrong-backend', [s.replace('Vulkan', 'Dx12') for s in actual])]:
    assert not accept(lines); controls.append(dict(id=key, status='PASS'))
for key, mutate in [
    ('missing-part-coverage', lambda v, a: v['cases'].pop()),
    ('missing-source-frame', lambda v, a: v['cases'][0]['frames'].pop()),
    ('wrong-source-tick', lambda v, a: v['cases'][0]['frames'][0].update(tick=1)),
    ('runtime-not-closed', lambda v, a: a[0].update(pidAbsentAfterClose=False)),
    ('wrong-conversion-work', lambda v, a: a[1]['conversionDeltas'][2].update(delta=0)),
]:
    value, actors = copy.deepcopy(fixture), copy.deepcopy(production['runtimeActors']); mutate(value, actors)
    assert not valid_fixture(value, actors); controls.append(dict(id=key, status='PASS'))
pairs = []; motions = []
for materials in [1, 4, 8]:
    frames = {}
    for tick in [0, 3, 4, 20]:
        native = out / 'native-images' / f'm{materials}-t{tick}-native.png'
        source = out / 'native-images' / f'm{materials}-t{tick}-studio.png'
        a, b = Image.open(native).convert('RGBA'), Image.open(source).convert('RGBA')
        assert a.size == b.size == (320, 240) and a.tobytes() == b.tobytes()
        frames[tick] = a
        pairs.append(dict(materials=materials, tick=tick, native=str(native), source=str(source), equal=True))
    assert frames[3].crop((0, 0, 160, 240)).tobytes() == frames[4].crop((0, 0, 160, 240)).tobytes()
    changed = sum(a != b for a, b in zip(frames[0].getdata(), frames[20].getdata())); assert changed > 0
    motions.append(dict(materials=materials, differingRgbaPixels=changed, pausedLeftHalfExact=True))
original = read(contract['originalLedger'])['cases'][2]['details']['originalRustIgnores']; assert len(original) == 112 and any(case['id'] in str(row) for row in original)
result = dict(identity=policy['identity'], status='PASS_ORIGINAL_CURRENT_ANIMATION_CLOCK_FRAME_PARITY_EVIDENCE_ONLY',
              cases=[dict(id=k, status='PASS') for k in ['current-source-build-and-original-body', 'fresh-sdk-neutral-bytes-and-runtime-reference-actors', 'exact-terminal-native-process', 'complete-one-four-eight-part-clock-work', 'exact-current-source-and-native-rgba-motion-paused']],
              controls=controls, nativeOutcomes=receipt['cases'], hashes=hashes, changedInputs=[], failures=[], skips=[],
              originalHistoricalTestBodyCount=1, originalHistoricalBodyMacros=production['proof'][0]['assertions'],
              actualAdapterRaw=actual, freshProjects=production['projects'], neutralCopyCount=len(production['copies']),
              runtimeFixtureProducerActors=production['runtimeActors'], exactCurrentSourceFramePairs=pairs, motions=motions,
              originalNumericPayloadTolerance=1e-12, originalPausedLeftHalfPixels=38400,
              actualStudioElectronWindow='NOT_RUN', controller3='NOT_IMPLEMENTED_UNAVAILABLE',
              formalAdmission=False, qualification='NOT_RUN', scope=contract['scope'])
with Path(policy['output']).open('x', encoding='utf8') as stream: json.dump(result, stream, indent=2)
print(json.dumps(dict(status=result['status'], cases=len(result['cases']), controls=len(controls), nativeCases=1, actualGpuContexts=len(actual),
                      originalHistoricalBodyMacros=result['originalHistoricalBodyMacros'], pairs=len(pairs), neutralCopies=len(production['copies']), motions=motions)))
