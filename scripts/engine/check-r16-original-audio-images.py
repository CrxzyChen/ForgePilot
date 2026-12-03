"""Audit current audio package production and actual material sample/cache/release evidence."""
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
assert len(receipt['cases']) == 3 and not receipt['changedInputs'] and not receipt['skips'] and not receipt['failures']
assert receipt['formalAdmission'] is False and receipt['qualification'] == 'NOT_RUN'
build = read(contract['testBuildBinding'])
assert len(build['sourceHashes']) == 1682 and all(contract['inputs'][p] == h for p, h in build['sourceHashes'].items())
assert build['sha256'] == contract['testExecutableSha256'] and build['profile'] == 'debug' and build['compilerProfile']['opt_level'] == '3'
production = read(contract['producer'])
assert production['status'] == 'PASS_FRESH_CURRENT_SDK_COMPILER_EXPORTS_ONLY' and production['historicalProjectCopied'] is False
assert production['template']['id'] == 'core:game-sdk' and production['template']['version'] == '2.0.0-preview.10'
assert production['originalTestIdentities'] == 677 and production['retainedMacroAssertions'] == 4234
assert len(production['proof']) == 2 and all(p['beforeHash'] == p['afterHash'] for p in production['proof'])
for p, h in production['inputHashes'].items(): bind(p, h)
for p, h in production['generatedFiles'].items(): bind(p, h)
assert len(production['projects']) == 3 and {p['preset'] for p in production['projects']} == {'empty-2d', 'empty-3d', 'empty'}
for p in production['projects']:
    package = read(p['exported']); assert package['sdkVersion'] == 'game-sdk/2' and package['schemaVersion'] == '3.0.0'
    assert package['runtime']['native']['version'] == 'native-player/5'
    assert package['runtime']['native']['resources'] == [dict(id='fixture:tone', kind='audio', projectPath='assets/tone.wav', sourceHash=production['wavSourceHash'])]
    assert production['template']['id'] in {t['id'] for t in p['installedTemplates']}
    assert digest(p['installedSdkDeclaration']['path']) == p['installedSdkDeclaration']['sha256']
    assert Path(p['root']).is_relative_to(out / 'audio-exports')
projection = read(out / 'fixture-projection.json')
assert len(projection['copies']) == 5 and projection['privateMaterialSnapshotsOnly'] is True and projection['historicalProjectSdkAdmission'] is False
for p in projection['copies']:
    bind(p['source'], p['sha256']); bind(p['copy'], p['sha256']); assert Path(p['copy']).is_relative_to(out / 'case-2')
snapshots = read(out / 'case-2/snapshots.json'); assert len(snapshots) == 7
resources = out / 'case-2/resources'
for snapshot in snapshots:
    for resource in snapshot['payload']['resources']: assert digest(resources / resource['projectPath']) == resource['sourceHash']
for file, rgba in [('normal.png', (218, 128, 218, 255)), ('mr.png', (255, 64, 224, 255))]:
    img = Image.open(resources / 'assets' / file).convert('RGBA'); assert img.size == (16, 16) and set(img.getdata()) == {rgba}
tree = ast.parse(Path(policy['runner']).read_text(encoding='utf8'))
predicate = next(n.value for n in ast.walk(tree) if isinstance(n, ast.Assign) and len(n.targets) == 1 and isinstance(n.targets[0], ast.Name) and n.targets[0].id == 'passed')
code = compile(ast.Expression(predicate), policy['runner'], 'eval'); controls = []; adapters = []
for index, (case, selected) in enumerate(zip(receipt['cases'], contract['cases'])):
    assert case == read(out / f'case-{index}.json') and case['id'] == selected['id'] and case['status'] == case['nativeHarnessStatus'] == 'PASS'
    assert type(case['pid']) is int and case['pid'] > 0 and case['exitCode'] == 0 and not case['timedOut']
    name = case['id']; expected = [contract['testExecutable'], '--exact', name, '--ignored', '--nocapture', '--test-threads=1']
    assert case['command'] == expected and read(out / f'case-{index}-started.json') == dict(id=name, pid=case['pid'], command=expected)
    assert case['selectedEnvironment'] == {**selected['environment'], 'TEMP': str(out / f'case-{index}/temporary'), 'TMP': str(out / f'case-{index}/temporary')}
    text = (out / f'case-{index}/stdout.txt').read_text(encoding='utf8')
    check = lambda value, exit_code=0: bool(eval(code, dict(re=re, text=value, name=name, exit_code=exit_code)))
    assert check(text)
    for key, value, exit_code in [('zero-tests', text.replace('running 1 test', 'running 0 tests'), 0), ('wrong-case', text.replace(name, 'wrong_case'), 0),
                                  ('duplicate-case', text + 'test ' + name + ' ... ok\n', 0), ('failed-count', text.replace('1 passed; 0 failed', '0 passed; 1 failed'), 0),
                                  ('ignored', text.replace('0 ignored', '1 ignored'), 0), ('nonzero-exit', text, 71)]:
        assert not check(value, exit_code); controls.append(dict(case=index, id=key, status='PASS'))
    actual = [s for s in (out / f'case-{index}/stderr.txt').read_text(encoding='utf8').splitlines() if s.startswith('animation-profile-adapter ')]
    assert actual == case['actualAdapterRaw']
    accept = lambda lines: bool(lines) and all(re.search(r'device_type: (DiscreteGpu|IntegratedGpu)', s) and 'backend: Vulkan' in s for s in lines)
    if index == 2:
        assert accept(actual) and len(actual) == 1
        for key, lines in [('missing-adapter', []), ('cpu-adapter', [s.replace('DiscreteGpu', 'Cpu').replace('IntegratedGpu', 'Cpu') for s in actual]), ('wrong-backend', [s.replace('Vulkan', 'Dx12') for s in actual])]:
            assert not accept(lines); controls.append(dict(case=index, id=key, status='PASS'))
        adapters.extend(actual)
    else: assert not actual
report = read(resources / 'actual-material-data-gpu.json')
assert report['status'] == 'PASS' and report['snapshots'] == 7 and report['unchangedRepeatsPerSnapshot'] == 4 and report['fullQualification'] == 'NOT_RUN'
assert report['scalarInstanceBytes'] == 148 and report['scalarGroupAllocations'] == 0 and len(report['observations']) == 7
for key, expected in [('normalSampled', [218, 128, 218, 255]), ('mrSampled', [255, 64, 224, 255])]:
    assert len(report[key]) == 4 and all(abs(v - byte / 255) < 1e-5 for v, byte in zip(report[key], expected))
srgb = lambda v: v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4
assert len(report['sameImageSrgbSampled']) == 4 and all(abs(report['sameImageSrgbSampled'][i] - srgb(report['mrSampled'][i])) < 0.001 for i in range(3))
assert 'R15_MATERIAL_DATA_GPU ' + str(resources / 'actual-material-data-gpu.json') in (out / 'case-2/stdout.txt').read_text(encoding='utf8')
original = read(contract['originalLedger'])['cases'][2]['details']['originalRustIgnores']; assert len(original) == 112
assert all(any(c['id'] in str(row) for row in original) for c in receipt['cases'])
source = ROOT / 'crates/player/src/native_material_images.rs'
result = dict(identity=policy['identity'], status='PASS_ORIGINAL_AUDIO_PACKAGES_AND_PRIVATE_MATERIAL_DATA_EVIDENCE_ONLY',
              cases=[dict(id=k, status='PASS') for k in ['current-source-and-build', 'fresh-installed-sdk-exports', 'original-preservation-and-exact-inputs', 'exact-terminal-native-processes', 'actual-linear-srgb-scalar-release']],
              controls=controls, nativeOutcomes=receipt['cases'], hashes=hashes, changedInputs=[], failures=[], skips=[],
              originalHistoricalTestBodyCount=2, originalHistoricalBodyMacros=sum(p['assertions'] for p in production['proof']),
              additionalCurrentSourceBoundMaterialTest=dict(source=str(source.relative_to(ROOT)).replace('\\', '/'), sha256=digest(source), historical677Proof=False, currentCompiledSourceBinding=True),
              actualAdapterRaw=adapters, materialReport=report, freshAudioProjects=production['projects'],
              nativePlayback='NOT_RUN', physicalSecondOutput='DEFERRED_NOT_RUN', fullQualification='NOT_RUN',
              originalSamplingTolerances=dict(linear=1e-5, srgb=0.001), originalScalarBytes=148,
              originalReleaseAndRebuildAssertions='REACHED_AND_PASSED_NO_RAW_RESIDENCY_STREAM_EXPORTED', formalAdmission=False, qualification='NOT_RUN', scope=contract['scope'])
with Path(policy['output']).open('x', encoding='utf8') as stream: json.dump(result, stream, indent=2)
print(json.dumps(dict(status=result['status'], cases=len(result['cases']), controls=len(controls), originalHistoricalBodyMacros=result['originalHistoricalBodyMacros'], nativeCases=3, actualGpuContexts=len(adapters), materialReport=report)))
