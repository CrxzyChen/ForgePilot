"""Audit original resource work and cross-process saved scene state with scoped limits."""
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
assert len(receipt['cases']) == 4 and not receipt['changedInputs'] and not receipt['skips'] and not receipt['failures']
assert receipt['status'] == 'PASS_FOUR_ORIGINAL_RESOURCE_SCENE_HARNESSES_ONLY'
assert receipt['formalAdmission'] is False and receipt['qualification'] == 'NOT_RUN'
build = read(contract['testBuildBinding'])
assert len(build['sourceHashes']) == 1682 and all(contract['inputs'][p] == h for p, h in build['sourceHashes'].items())
assert build['sha256'] == contract['testExecutableSha256'] and build['profile'] == 'debug' and build['compilerProfile']['opt_level'] == '3'
production = read(contract['producer'])
assert production['status'] == 'PASS_FRESH_CURRENT_SDK_RESOURCE_AND_SCENE_COMPILER_EXPORTS_ONLY'
assert production['historicalProjectCopied'] is False and production['currentCompilerAdmissionObserved'] is True
assert production['originalTestIdentities'] == 677 and production['retainedMacroAssertions'] == 4234
assert all(p['beforeHash'] == p['afterHash'] for p in production['proof'])
for key in ['generatedFiles', 'inputHashes']:
    for p, h in production[key].items(): bind(p, h)
assert len(production['projects']) == 2
for project in production['projects']:
    assert any(t['id'] == 'core:game-sdk' and t['version'] == '2.0.0-preview.10' for t in project['installedTemplates'])
    assert digest(project['installedSdkDeclaration']['path']) == project['installedSdkDeclaration']['sha256']
    assert Path(project['root']).is_relative_to(out / 'fresh-exports')
    assert read(project['package'])['sdkVersion'] == 'game-sdk/2'
resource_project, scene_project = production['projects']
resource_package = read(resource_project['package'])
assert resource_project['objects'] == 1024 and resource_package['runtime']['native']['version'] == 'native-player/9'
catalog = resource_package['runtime']['native']['resources']
assert sum(r['kind'] == 'mesh' for r in catalog) == 4 and sum(r['kind'] == 'image' for r in catalog) == 8
for r in catalog: assert digest(Path(resource_project['root']) / r['projectPath']) == r['sourceHash']
scene_package = read(scene_project['package'])
assert len(scene_package['scene']['objects']) == 256 and len(scene_package['runtime']['native']['scene_catalog']) == 3
assert all(len(row['scene']['objects']) == 256 for row in scene_package['runtime']['native']['scene_catalog'].values())
frames = read(out / 'r13-output/frames.json')
assert frames == read(out / 'fresh-exports/r13-frames.json') and len(frames) == 600
tree = ast.parse(Path(policy['runner']).read_text(encoding='utf8'))
predicate = next(n.value for n in ast.walk(tree) if isinstance(n, ast.Assign) and len(n.targets) == 1 and isinstance(n.targets[0], ast.Name) and n.targets[0].id == 'passed')
code = compile(ast.Expression(predicate), policy['runner'], 'eval'); controls = []; adapters = []
for index, (case, selected) in enumerate(zip(receipt['cases'], contract['cases'])):
    assert case == read(out / f'case-{index}.json') and case['id'] == selected['id'] and case['stage'] == selected['stage']
    assert case['status'] == case['nativeHarnessStatus'] == 'PASS' and case['exitCode'] == 0 and not case['timedOut']
    assert type(case['pid']) is int and case['pid'] > 0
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
    if index == 0:
        assert accept(actual) and len(actual) == 4
        for key, lines in [('missing-adapter', []), ('cpu-adapter', [s.replace('DiscreteGpu', 'Cpu').replace('IntegratedGpu', 'Cpu') for s in actual]), ('wrong-backend', [s.replace('Vulkan', 'Dx12') for s in actual])]:
            assert not accept(lines); controls.append(dict(case=index, id=key, status='PASS'))
        adapters.extend(actual)
    else: assert not actual
resource_report = read(Path(resource_project['root']) / 'r12-gpu-result.json')


def valid_resource(value):
    try:
        assert value['status'] == 'PASS' and value['objects'] == 1024 and value['sharedMeshes'] == 4 and value['sharedImages'] == 8
        assert 0 <= value['coldReadyMs'] <= 5000 and value['windowPerformance'] == value['physicalDeviceLoss'] == 'NOT_RUN'
        assert value['warmWork'] == [4, 4, 4, 8, 8, 8]
        assert max(0, value['hotRssBytes'] - value['warmRssBytes']) <= 16 * 1024 * 1024 and value['hotRssBytes'] <= 1024 * 1024 * 1024
        assert max(0, value['cycleRssBytes'] - value['hotRssBytes']) <= 32 * 1024 * 1024
        assert 0 < value['residentGpuPayloadBytes'] <= 402653184 and value['lastReferenceGpuPayloadBytes'] == 0
        assert len(value['ticks']) == 600 and [r['tick'] for r in value['ticks']] == list(range(600))
        assert all(r['combinedTickRenderMs'] >= 0 and r['renderHandlerMs'] >= 0 for r in value['ticks'])
        assert len(value['cycles']) == 30 and [r['cycle'] for r in value['cycles']] == list(range(30))
        for row in value['cycles']:
            assert row['releasedGpuPayloadBytes'] == 0 and [a - b for a, b in zip(row['workAfter'], row['workBefore'])] == [4, 4, 4, 8, 8, 8]
        assert len(value['generations']) == 4 and [r['generation'] for r in value['generations']] == [1, 2, 3, 4]
        assert value['generations'][0]['work'] == [a + b for a, b in zip(value['cycles'][-1]['workAfter'], [4, 4, 4, 8, 8, 8])]
        assert all(r['work'] == [4, 4, 4, 8, 8, 8] for r in value['generations'][1:])
        assert all(0 < r['gpuPayloadBytes'] <= 402653184 and 'backend: Vulkan' in r['adapter'] and 'Cpu' not in r['adapter'] for r in value['generations'])
        return True
    except (AssertionError, KeyError, TypeError): return False


assert valid_resource(resource_report)
for key, tokens, value in [('wrong-objects', ['objects'], 1023), ('cold-budget', ['coldReadyMs'], 5001),
                            ('wrong-warm-work', ['warmWork'], [0] * 6), ('warm-rss-budget', ['hotRssBytes'], resource_report['warmRssBytes'] + 16 * 1024 * 1024 + 1),
                            ('missing-hot-ticks', ['ticks'], resource_report['ticks'][:-1]), ('missing-release', ['cycles', 0, 'releasedGpuPayloadBytes'], 1),
                            ('missing-reloads', ['cycles', 1, 'workAfter'], resource_report['cycles'][1]['workBefore']), ('missing-generations', ['generations'], resource_report['generations'][:-1])]:
    bad = copy.deepcopy(resource_report); target = bad
    for token in tokens[:-1]: target = target[token]
    target[tokens[-1]] = value; assert not valid_resource(bad); controls.append(dict(id=key, status='PASS'))
capture = Image.open(Path(resource_project['root']) / 'r12-cold.png').convert('RGBA'); assert capture.size == (1280, 720)
reports = [read(out / 'r13-output' / (stage + '-result.json')) for stage in ['switch', 'writer', 'reader']]
for report, case, stage in zip(reports, receipt['cases'][1:], ['switch', 'writer', 'reader']):
    assert report['status'] == 'PASS' and report['stage'] == stage and report['pid'] == case['pid'] and report['workerFinished'] is True
    assert len(report['rows']) == (30 if stage == 'switch' else 3)
    assert len(report['coldReadyMs']) == len(report['closeMs']) == (1 if stage == 'switch' else 3)
for index, row in enumerate(reports[0]['rows']):
    assert row['index'] == index and row['target'] == (index + 1) % 3 and row['staleRequestRejected'] is True
    assert row['save']['status'] == 'saved' and row['load']['status'] == 'loaded'
for report in reports[1:]: assert [row['scene'] for row in report['rows']] == [0, 1, 2]
assert all(row['completeStoredStateEqual'] is True and row['continuationTicks'] == 32 and row['crossSceneSavedSelection'] is True for row in reports[2]['rows'])
equalities = []
for scene in range(3):
    folder = out / f'r13-output/scene-{scene}-slots'
    slots = [json.loads(read(folder / f'slot-{index}.json')['payload']) for index in range(4)]
    assert slots[0] == slots[2] and slots[1] == slots[3]
    equalities.append(dict(scene=scene, restoredFullStateEqual=True, continuationFullStateEqual=True))
original = read(contract['originalLedger'])['cases'][2]['details']['originalRustIgnores']; assert len(original) == 112
assert all(any(c['id'] in str(row) for row in original) for c in receipt['cases'])
source_cases = [dict(source='crates/player/src/' + name, sha256=digest(ROOT / 'crates/player/src' / name), currentCompiledSourceBinding=True) for name in ['r12_resource_tests.rs', 'r13_scene_tests.rs']]
result = dict(identity=policy['identity'], status='PASS_ORIGINAL_RESOURCE_GPU_AND_SCENE_PERSISTENCE_EVIDENCE_ONLY',
              cases=[dict(id=k, status='PASS') for k in ['current-source-and-build', 'fresh-installed-sdk-exports', 'exact-terminal-native-processes', 'actual-resource-work-release-and-generations', 'full-scene-state-restart-and-continuation']],
              controls=controls, nativeOutcomes=receipt['cases'], hashes=hashes, changedInputs=[], failures=[], skips=[],
              postR10CurrentSourceCases=source_cases, historicalProofBodyCount=len(production['proof']),
              actualAdapterRaw=adapters, resourceReport=resource_report, sceneReports=reports, completeStoredStateComparisons=equalities,
              freshProjects=production['projects'], originalResourceBudgetBytes=402653184,
              originalEndpointRssLimits=dict(hotDelta=16777216, hotPeak=1073741824, cycleDelta=33554432),
              originalRssSemantics='THREE_WORKING_SET_ENDPOINTS_NOT_PEAK_SERIES_SATURATING_DELTAS',
              hotWorkAssertions='ORIGINAL_600_NATIVE_ASSERTIONS_REACHED_NOT_PER_TICK_COUNTER_STREAM',
              explicitDeviceLoss='ACTUAL_GPU_DEVICE_DESTROY_THREE_TIMES_NOT_PHYSICAL_DEVICE_LOSS',
              r13ExternalMemoryHandshake='NOT_RUN_BRANCH_DISABLED', renderedSceneFrames='NOT_RUN',
              formalAdmission=False, qualification='NOT_RUN', scope=contract['scope'])
with Path(policy['output']).open('x', encoding='utf8') as stream: json.dump(result, stream, indent=2)
print(json.dumps(dict(status=result['status'], cases=len(result['cases']), controls=len(controls), nativeCases=4, selectedIdentities=2, actualGpuContexts=len(adapters),
                      coldReadyMs=resource_report['coldReadyMs'], resourceRssEndpoints=[resource_report[k] for k in ['warmRssBytes','hotRssBytes','cycleRssBytes']], sceneStages=[r['stage'] for r in reports])))
