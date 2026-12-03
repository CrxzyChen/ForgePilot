"""Serial current-candidate ordinary Player/Studio checks, original assertions.

All preparation finishes before measured windows. No build runs in parallel.
The resulting collection is evidence, not automatic roadmap acceptance.
"""
import hashlib
import json
from pathlib import Path
import subprocess
import sys

root=Path(__file__).resolve().parents[2]
base=Path(sys.argv[1]).resolve();after=base/'after'
assert base.is_relative_to(root/'artifacts/engine-product/N08')
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
binding=read(after/'build-binding.json')
assert sha(binding['executable'])==binding['executableSha256']==sha(root/'target/release/ai-game-player.exe')
state=base/'service-ordinary-results.json'; assert not state.exists()
report=dict(identity='service-ordinary-revalidation/1',status='RUNNING',build=str(after/'build-binding.json'),steps=[],prepared={},links={})
def save():state.write_text(json.dumps(report,indent=2),encoding='utf-8')
def run(name,command,timeout=320):
    print(json.dumps(dict(starting=name)),flush=True)
    child=subprocess.run(command,cwd=root,capture_output=True,text=True,encoding='utf-8',timeout=timeout,creationflags=subprocess.CREATE_NO_WINDOW)
    stdout=base/(name+'.stdout');stderr=base/(name+'.stderr')
    stdout.write_text(child.stdout,encoding='utf-8');stderr.write_text(child.stderr,encoding='utf-8')
    row=dict(name=name,command=command,exit=child.returncode,stdout=str(stdout),stderr=str(stderr));report['steps'].append(row);save()
    print(json.dumps(dict(finished=name,exit=child.returncode,result=child.stdout[-1200:],error=child.stderr[-800:])),flush=True)
    assert child.returncode==0,name
    lines=child.stdout.strip().splitlines()
    return json.loads(lines[-1]) if lines else None
def node(script,*args):return ['node','scripts/engine-product/'+script,*map(str,args)]
def py(script,*args):return [sys.executable,'-X','utf8','scripts/engine-product/'+script,*map(str,args)]
def prepare(name,script,*args):
    result=run(name,node(script,*args));report['prepared'][name]=result['prepared'];save();return result['prepared']
try:
    studio=prepare('studio','prepare-native-preview-studio.mjs')
    native_pose=prepare('native-pose','prepare-native-pose-input.mjs')
    native_material=prepare('native-material','prepare-native-input-companion.mjs')
    studio_pose=prepare('studio-pose','prepare-studio-pose-input.mjs',studio,native_pose)
    studio_material=prepare('studio-material','prepare-studio-ordinary-input.mjs',studio,native_material)
    run('host-observation-selector',node('check-native-host-observation.mjs'))
    # Archive exact historical assertion body with only path relocation, as in
    # the accepted N08-07 run. Historical identity is not the task scheduler.
    source=root/'scripts/engine/check-r18-player-profile-window.py';original=source.read_text(encoding='utf-8');generated=original
    edits=[('ROOT = Path(__file__).resolve().parents[2]',f'ROOT = Path({str(root)!r})'),("ROOT/'artifacts/engine-functional/r18-player-profile-window'","ROOT/'artifacts/engine-product/N08'")]
    for old,new in edits:assert generated.count(old)==1;generated=generated.replace(old,new)
    script=after/'frame-compatibility.py';script.write_text(generated,encoding='utf-8')
    (after/'frame-compatibility-method.json').write_text(json.dumps(dict(source=str(source),sourceSha256=sha(source),generatedSha256=sha(script),edits=edits,originalBehaviorAssertionsUnchanged=True),indent=2),encoding='utf-8')
    run('player-frame',[sys.executable,'-X','utf8',str(script),str(after)])
    run('player-frame-join',py('verify-native-host-observation.py',after/'window/stdout.txt',after/'window/stderr.txt','--require-drain'))
    run('player-commits',py('collect-player-commit-endpoint.py',after))
    run('actual-image-device',py('check-native-path-image-lifecycle.py',base))
    result=run('studio-frame',node('check-studio-host-observation.mjs',studio))
    studio_frame=Path(result['out'])/'result.json';report['links']['studioFrame']=str(studio_frame)
    measurement=read(studio_frame)['measurement']['path']
    run('studio-frame-join',py('verify-native-host-observation.py',measurement,'--require-drain'))
    for i in range(3):run(f'native-pose-{i+1}',py('collect-native-pose-input.py',native_pose))
    for i in range(3):run(f'studio-pose-{i+1}',node('check-studio-pose-input.mjs',studio_pose))
    run('native-material-3',py('capture-native-input-companion.py',native_material,3))
    for i in range(3):run(f'studio-material-{i+1}',node('check-studio-ordinary-input.mjs',studio_material))
    captures=[]
    for quit in [False,True]:
        name='studio-app-close' if quit else 'studio-project-close'
        result=run(name,node('check-native-preview-studio.mjs',studio,*(['--quit-active'] if quit else [])))
        captures.append(str(Path(result['out'])/'result.json'))
    result=run('integration',node('verify-native-preview-integration.mjs',studio,*captures))
    report['links']['integration']=str(Path(result['out'])/'result.json')
    for path,expected in binding['sourceHashes'].items():assert sha(path)==expected,path
    report['status']='PASS_COLLECTION_REQUIRES_ACCEPTANCE_REVIEW'
except Exception as error:
    report.update(status='FAIL',error=str(error))
finally:
    save();print(json.dumps(dict(result=str(state),status=report['status'],error=report.get('error'))),flush=True)
if report['status']=='FAIL':sys.exit(1)
