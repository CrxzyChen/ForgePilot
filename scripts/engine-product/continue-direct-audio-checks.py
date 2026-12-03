"""One predefined replacement for an invalid focus window, then remaining cases.

No engine or measurement changes. Keep the failed collection and verify the
source/binary bindings before reusing its successful windows.
"""
import hashlib
import json
from pathlib import Path
import subprocess
import sys

root=Path(__file__).resolve().parents[2]
base=Path(sys.argv[1]).resolve()
assert base.is_relative_to(root/'artifacts/engine-product/N08')
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
old_path=base/'service-ordinary-results.json';old=read(old_path)
assert old['status']=='FAIL' and old['error']=='studio-pose-2'
assert len(old['steps'])==17 and all(s['exit']==0 for s in old['steps'][:16])
failed=Path(json.loads(Path(old['steps'][-1]['stdout']).read_text().strip().splitlines()[-1])['out'])/'input/result.json'
invalid=read(failed)
assert invalid['failures']==['POSE_INPUT_FOCUS_CHANGED_DURING_MEASUREMENT'] and invalid['qualification']=='NOT_RUN'
assert invalid.get('inputP95Ms') is None
for p,h in invalid['methodHashes'].items():assert sha(p)==h,p
binding=read(base/'after/build-binding.json')
for p,h in binding['sourceHashes'].items():assert sha(p)==h,p
assert sha(root/'target/release/ai-game-player.exe')==binding['executableSha256']
state=base/'service-ordinary-results-direct-audio.json';assert not state.exists()
report=dict(identity='service-ordinary-revalidation/1',status='RUNNING',build=old['build'],
    steps=old['steps'][:16],prepared=old['prepared'].copy(),links=old['links'].copy(),
    method=dict(path=str(Path(__file__).resolve()),sha256=sha(__file__)),
    originalFailure=dict(path=str(old_path),sha256=sha(old_path),invalidWindow=str(failed),invalidWindowSha256=sha(failed)),
    policy='One replacement for invalid studio-pose-2, then the previously unrun studio-pose-3; no engine/observer/threshold changes, no automatic retry on any new failure')
def save():state.write_text(json.dumps(report,indent=2)+'\n',encoding='utf8')
def run(name,command,timeout=320):
    print(json.dumps(dict(starting=name)),flush=True)
    child=subprocess.run(command,cwd=root,capture_output=True,text=True,encoding='utf8',timeout=timeout,creationflags=subprocess.CREATE_NO_WINDOW)
    stdout=base/('direct-audio-'+name+'.stdout');stderr=base/('direct-audio-'+name+'.stderr')
    assert not stdout.exists() and not stderr.exists()
    stdout.write_text(child.stdout,encoding='utf8');stderr.write_text(child.stderr,encoding='utf8')
    report['steps'].append(dict(name=name,command=command,exit=child.returncode,stdout=str(stdout),stderr=str(stderr)))
    save();print(json.dumps(dict(finished=name,exit=child.returncode,result=child.stdout[-900:],error=child.stderr[-500:])),flush=True)
    assert child.returncode==0,name
    return json.loads(child.stdout.strip().splitlines()[-1])
def node(script,*args):return ['node','scripts/engine-product/'+script,*map(str,args)]
def py(script,*args):return [sys.executable,'-X','utf8','scripts/engine-product/'+script,*map(str,args)]
try:
    p=report['prepared'];studio=p['studio']
    run('studio-pose-2',node('check-studio-pose-input.mjs',p['studio-pose']))
    run('studio-pose-3',node('check-studio-pose-input.mjs',p['studio-pose']))
    run('native-material-3',py('capture-native-input-companion.py',p['native-material'],3))
    for i in range(3):run(f'studio-material-{i+1}',node('check-studio-ordinary-input.mjs',p['studio-material']))
    captures=[]
    for quit in [False,True]:
        result=run('studio-app-close' if quit else 'studio-project-close',node('check-native-preview-studio.mjs',studio,*(['--quit-active'] if quit else [])))
        captures.append(str(Path(result['out'])/'result.json'))
    result=run('integration',node('verify-native-preview-integration.mjs',studio,*captures))
    report['links']['integration']=str(Path(result['out'])/'result.json')
    for p,h in binding['sourceHashes'].items():assert sha(p)==h,p
    assert len(report['steps'])==25
    assert sha(old_path)==report['originalFailure']['sha256']
    report['status']='PASS_COLLECTION_REQUIRES_ACCEPTANCE_REVIEW'
except Exception as error:report.update(status='FAIL',error=str(error))
finally:
    save();print(json.dumps(dict(result=str(state),status=report['status'],error=report.get('error'))),flush=True)
if report['status']=='FAIL':sys.exit(1)
