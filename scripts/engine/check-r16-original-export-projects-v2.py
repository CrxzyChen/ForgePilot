"""Audit all original exported actors including optional UI text/nested catalog and saved state branches."""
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
assert len(receipt['cases']) == 5 and not receipt['changedInputs'] and not receipt['skips'] and not receipt['failures']
assert receipt['status'] == 'PASS_FIVE_ORIGINAL_EXPORT_PROJECT_HARNESSES_ONLY'
assert receipt['formalAdmission'] is False and receipt['qualification'] == 'NOT_RUN'
build = read(contract['testBuildBinding'])
assert len(build['sourceHashes']) == 1682 and all(contract['inputs'][p] == h for p, h in build['sourceHashes'].items())
assert build['sha256'] == contract['testExecutableSha256'] and build['profile'] == 'debug' and build['compilerProfile']['opt_level'] == '3'
production = read(contract['producer'])
assert production['status'] == 'PASS_FRESH_CURRENT_SDK_SCENE_SAVE_RESOURCE_UI_COMPILER_EXPORTS_ONLY'
assert production['historicalProjectCopied'] is False and production['currentCompilerAdmissionObserved'] is True
assert production['originalTestIdentities'] == 677 and production['retainedMacroAssertions'] == 4234
assert len(production['proof']) == 4 and all(p['beforeHash'] == p['afterHash'] for p in production['proof'])
for key in ['generatedFiles', 'inputHashes']:
    for p, h in production[key].items(): bind(p, h)
assert len(production['projects']) == 4
for project in production['projects']:
    assert any(t['id'] == 'core:game-sdk' and t['version'] == '2.0.0-preview.10' for t in project['installedTemplates'])
    assert digest(project['installedSdkDeclaration']['path']) == project['installedSdkDeclaration']['sha256']
    assert Path(project['root']).is_relative_to(out / 'fresh-exports')
    assert read(project['package'])['sdkVersion'] == 'game-sdk/2'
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
    if selected['gpuEvidence'] == 'logged-renderer':
        assert accept(actual) and len(actual) == (2 if index == 3 else 1)
        for key, lines in [('missing-adapter', []), ('cpu-adapter', [s.replace('DiscreteGpu', 'Cpu').replace('IntegratedGpu', 'Cpu') for s in actual]), ('wrong-backend', [s.replace('Vulkan', 'Dx12') for s in actual])]:
            assert not accept(lines); controls.append(dict(case=index, id=key, status='PASS'))
        adapters.extend(actual)
    else: assert not actual
projects = production['projects']; switch = read(Path(projects[0]['root']) / 'actor-result.json')
assert switch['status'] == 'PASS' and switch['pid'] == receipt['cases'][0]['pid']
assert switch['switched']['status'] == 'switched' and switch['target']['payload']['activeSceneId'] == 'fixture:second' and switch['target']['tick'] == 1
storage = out / 'save-storage'; saved = [read(storage / (actor + '-result.json')) for actor in ['writer', 'reader']]
for report, case, actor in zip(saved, receipt['cases'][1:3], ['writer', 'reader']):
    assert report['status'] == 'PASS' and report['pid'] == case['pid'] and report['gpuUploads'] == 1
    assert report['restored']['payload']['activeSceneId'] == 'fixture:target' and report['restored']['tick'] == 3
    assert report['entryReceipt']['status'] == ('switched' if actor == 'writer' else 'loaded')
    assert len(report['entryReceipt']['cancelled']) == 1 and len(report['continuation']) == 3
    cp = report['checkpoint']; assert cp['tick'] == 6 and len(cp['state']['systems']) == 2 and cp['state']['inputs']['input:move'] == 2
    assert cp['state']['pending_events'] and 'fixture:spawned' in cp['objects'] and not cp['state']['persistence']['requests']
assert saved[0]['restored']['payload'] == saved[1]['restored']['payload']
assert saved[0]['continuation'] == saved[1]['continuation'] and saved[0]['checkpoint'] == saved[1]['checkpoint']
assert not (storage / 'cancelled.json').exists()
images = [Image.open(storage / (actor + '.png')).convert('RGBA') for actor in ['writer', 'reader']]
assert all(im.size == (256, 256) for im in images) and images[0].tobytes() == images[1].tobytes()
blue = sum(p[2] > 100 and p[2] > p[0] + 40 for p in images[0].getdata()); assert blue > 100
scene_root = Path(projects[2]['root']); resources = read(scene_root / 'scene-resources-result.json')
assert resources['status'] == 'PASS' and resources['pid'] == receipt['cases'][3]['pid'] and len(resources['cycles']) == 100
for cycle, row in enumerate(resources['cycles']):
    assert row['cycle'] == cycle + 1 and row['scene'] == ('fixture:b' if cycle % 2 == 0 else 'fixture:a')
    assert row['receipt']['status'] == 'switched' and row['receipt']['sceneResources']['residentMeshes'] == 1
    assert row['uploads'] == cycle + 2 and row['bytes'] == 392
assert resources['lane']['cancelled'] == resources['lane']['discarded'] == 1
final = Image.open(scene_root / 'final.png').convert('RGBA'); assert final.size == (256, 256)
green = sum(p[1] > 60 and p[1] > p[0] for p in final.getdata()); assert green == resources['foregroundPixels'] and green > 100
budget = read(scene_root / 'gpu-payload-scopes-result.json')
assert budget['status'] == 'PASS' and budget['staticAssetBytes'] == 392 and budget['instanceBytes'] == 296 and budget['ownedResourceBytes'] == 688
assert budget['narrowBudgetRejected'] == 392 and budget['exactOwnedBudgetAccepted'] == 688 and budget['oneExtraByteRejected'] is True and budget['releasedStaticBytes'] == budget['releasedOwnedBytes'] == 0
ui = read(projects[3]['package'])['runtime']['native']
assert projects[3]['expectedText'] == receipt['cases'][4]['selectedEnvironment']['AIGAME_UI_EXPECTED_TEXT'] == '独立包 · 已更新'
assert ui['ui']['documents'][0]['stateBindings'] and ui['scene_catalog']['scene:next']['native']['ui']['documents'][0]['sha256'] == ui['ui']['documents'][0]['sha256']
original = read(contract['originalLedger'])['cases'][2]['details']['originalRustIgnores']; assert len(original) == 112
assert all(any(c['id'] in str(row) for row in original) for c in receipt['cases'])
result = dict(identity=policy['identity'], status='PASS_ORIGINAL_SCENE_SAVE_RESOURCE_UI_EXPORT_EVIDENCE_ONLY',
              cases=[dict(id=k, status='PASS') for k in ['current-source-and-fresh-sdk-exports', 'preserved-original-bodies-and-terminal-processes', 'cross-process-full-state-and-exact-pixels', 'hundred-resource-commits-cancellation-and-owned-budget', 'full-ui-text-and-nested-hash-branches']],
              controls=controls, nativeOutcomes=receipt['cases'], hashes=hashes, changedInputs=[], failures=[], skips=[],
              originalHistoricalTestBodyCount=4, originalHistoricalBodyMacros=sum(p['assertions'] for p in production['proof']),
              actualAdapterRaw=adapters, freshProjects=projects, switchReport=switch, saveReports=saved, resourceReport=resources, ownedBudgetReport=budget,
              fullStoredStateEqual=True, completeContinuationEqual=True, exactSavedFrameRgbaPair=dict(width=256,height=256,bluePixels=blue,equal=True),
              resourceFinalGreenPixels=green, uiExpectedTextBranchExecuted=True, uiNestedSceneHashRejectionBranchExecuted=True,
              currentOwnedBudgetHelper='FULL_CURRENT_SOURCE_BOUND_OUTSIDE_HISTORICAL_BODY_MACROS', rawUiStateStream='NOT_EXPORTED',
              actualOrdinaryWindowAndInput='NOT_RUN', physicalSecondOutput='DEFERRED_NOT_RUN', fullQualification='NOT_RUN',
              formalAdmission=False, qualification='NOT_RUN', scope=contract['scope'])
with Path(policy['output']).open('x', encoding='utf8') as stream: json.dump(result, stream, indent=2)
print(json.dumps(dict(status=result['status'], cases=len(result['cases']), controls=len(controls), nativeCases=5, selectedIdentities=4,
                      actualGpuContexts=len(adapters), originalHistoricalBodyMacros=result['originalHistoricalBodyMacros'], bluePixels=blue, resourceGreenPixels=green)))
