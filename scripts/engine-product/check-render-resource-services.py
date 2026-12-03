"""Execute existing actual-GPU assertions against the N08-08 service owner.

Original ignored identities remain ignored in the general suite. This explicitly
supplies their isolated fixtures; it does not accept unrelated ignored cases.
"""
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile

root = Path(__file__).resolve().parents[2]
out = Path(tempfile.mkdtemp(prefix='render-resource-device-', dir=root/'artifacts/engine-product/N08'))
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
paths = [root/p for p in subprocess.check_output(['rg','--files','crates','third-party'],cwd=root,text=True,encoding='utf-8').splitlines()
         if Path(p).suffix in {'.rs','.wgsl','.toml','.lock'}]
paths += [root/'Cargo.toml', root/'Cargo.lock', Path(__file__).resolve(),
          root/'scripts/check-r10-native-scene-resources.ts',
          root/'docs/development/contracts/N08-RENDER-RESOURCE-SERVICES.json']
hashes = {str(p):sha(p) for p in paths}
report = dict(identity='render-resource-service-device/1',status='RUNNING',sourceHashes=hashes,cases=[],limitations=[
    'Actual GPU correctness and owned allocation accounting, not driver memory or performance qualification.',
    'Original fixture/test identities and assertions retained; unrelated ignores remain unaccepted.'])

def run(label, command, env=None, timeout=240):
    print(json.dumps(dict(starting=label,out=str(out))),flush=True)
    child = subprocess.run(command,cwd=root,env=env,capture_output=True,timeout=timeout,creationflags=subprocess.CREATE_NO_WINDOW)
    (out/(label+'.stdout')).write_bytes(child.stdout)
    (out/(label+'.stderr')).write_bytes(child.stderr)
    assert child.returncode == 0, (label,child.returncode,child.stderr[-1500:].decode(errors='replace'))
    return child.stdout.decode('utf-8')

try:
    # Current compiler admission and fresh scene package; original 100 switches,
    # delayed decode/identical-key rejection, exact full owned budget assertions.
    text = run('scene-resource-lifecycle',['node','scripts/check-r10-native-scene-resources.ts'])
    scene = json.loads(text.strip().splitlines()[-1]); assert scene['status']=='PASS'
    scene_dir = Path(scene['output'])
    results = []
    for file in ['lane-regression.txt','window-regression.txt','gpu-scene-tests.txt',
                 'static_resource_background_read_and_presentation.txt',
                 'static_resource_texture_background_budget_and_cancellation.txt']:
        log = (scene_dir/file).read_text(encoding='utf-8')
        matches = re.findall(r'test result: ok\. (\d+) passed; (\d+) failed; (\d+) ignored;', log)
        assert len(matches)==1 and int(matches[0][0])>0 and matches[0][1:]==('0','0'), file
        results.append(dict(log=str(scene_dir/file),passed=int(matches[0][0])))
    scene_raw = json.loads((scene_dir/'game/scene-resources-result.json').read_text(encoding='utf-8'))
    assert len(scene_raw['cycles'])==100 and scene_raw['status']=='PASS'
    report['cases'].append(dict(name='original-scene-resource-lifecycle',status='PASS',result=str(scene_dir/'result.json'),runs=results))

    fixture_parent=out/'fixture'; fixture_parent.mkdir()
    script="import {createSelectedRenderAnimationFixture} from './scripts/engine/selected-render-animation-fixture.ts'; const f=createSelectedRenderAnimationFixture(process.argv[1]); console.log(JSON.stringify({root:f.root,files:f.files}));"
    text=run('fixture',['node','--input-type=module','-e',script,str(fixture_parent)])
    fixture=json.loads(text.strip().splitlines()[-1]); source=Path(fixture['root'])/'assets/r15-part-0.glb'
    input_dir=out/'input';input_dir.mkdir();shutil.copyfile(source,input_dir/'part-0.glb')
    assert sha(source)==sha(input_dir/'part-0.glb')
    report['fixtureHashes']={p:sha(p) for p in fixture['files'] if Path(p).is_file()}
    report['fixtureHashes'][str(input_dir/'part-0.glb')]=sha(input_dir/'part-0.glb')
    names=[
        'static_resource_tests::static_resource_texture_hash_before_gpu_publication',
        'static_resource_tests::static_resource_gpu_mesh_and_texture_budget',
        'static_resource_tests::static_resource_gpu_aggregate_budget',
        'sprite_resource_budget_tests::sprite_owned_payload_and_legacy_observation_are_distinct',
        'sprite_resource_budget_tests::sprite_exact_budget_rejects_before_upload_and_recovers',
        'sprite_resource_budget_tests::sprite_explicit_retirement_is_immediate_idempotent_and_rebuildable',
        'sprite_resource_budget_tests::sprite_scene_boundary_retires_before_next_frame_and_preserves_live_slots',
        'static_resource_tests::device_recovery_recreates_gpu_and_rejects_old_generation',
        'device_recovery::tests::device_recovery_close_prunes_pending_creation',
        'renderer_gpu_diagnostics::tests::actual_gpu_readback_unsupported_cancellation_and_device_loss',
        'animation_gpu_cache::tests::animation_gpu_cache_textures_budget_and_isolation',
    ]
    for index,name in enumerate(names):
        folder=out/str(index);folder.mkdir()
        env=dict(os.environ,AIGAME_STATIC_RESOURCE_ARTIFACTS=str(folder),AIGAME_SPRITE_BUDGET_ARTIFACTS=str(folder),
                 AIGAME_ANIMATION_SOURCE_FIXTURE=str(input_dir),AIGAME_ANIMATION_SOURCE_OUTPUT=str(folder),AIGAME_ANIMATION_PROFILE='1')
        text=run(str(index),['cargo','test','--locked','-p','ai-game-player','--bin','ai-game-player',name,'--','--ignored','--exact','--nocapture','--test-threads=1'],env)
        assert 'test '+name+' ... ok' in text and '1 passed; 0 failed; 0 ignored;' in text,name
        report['cases'].append(dict(name=name,status='PASS',stdout=str(out/(str(index)+'.stdout')),originalIgnored=True))
        (out/'progress.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
    gpu=json.loads((out/'10/gpu-accounting.json').read_text(encoding='utf-8'))
    parity=json.loads((out/'10/selected-owned-skin-parity.json').read_text(encoding='utf-8'))
    assert gpu['result']=='PASS' and gpu['releasePayloadBytes']==0
    assert parity['result']=='PASS' and parity['actualGpuComparisons']==5 and parity['invalidInputsRejected']==5
    for name in ['exactGpuBounds','firstValidationPreserved','arcOwnersImmutableWhileCached','entryAndBytePressureUncached','frameOwnersReleased','originalCaseIdentityAndIgnorePreserved']:assert parity[name] is True,name
    report['animation']={'accounting':gpu,'parity':parity}
    for path,expected in hashes.items():assert sha(path)==expected,path
    report['status']='PASS_ACTUAL_DEVICE_RESOURCE_LIFECYCLE'
except Exception as error:
    report.update(status='FAIL',error=str(error))
finally:
    (out/'result.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
    print(json.dumps(dict(out=str(out),status=report['status'],cases=len(report['cases']),error=report.get('error'))),flush=True)
if report['status']=='FAIL':sys.exit(1)
