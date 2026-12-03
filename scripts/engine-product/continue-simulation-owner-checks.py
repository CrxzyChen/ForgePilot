"""Continue the frozen owner candidate after correcting the pose focus precondition.

Preserves the failed collection and does not rerun its successful frame windows.
Three complete new pose windows per host are fixed in advance, with no retries.
"""
import hashlib
import json
from pathlib import Path
import subprocess
import sys

root=Path(__file__).resolve().parents[2]
base=Path(sys.argv[1]).resolve()
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
old=read(base/'service-ordinary-results.json')
assert old['status']=='FAIL' and old['error']=='native-pose-2'
assert len(old['steps'])==14 and all(s['exit']==0 for s in old['steps'][:13])
binding=read(base/'after/build-binding.json')
for p,h in binding['sourceHashes'].items():assert sha(p)==h,p
assert sha(root/'target/release/ai-game-player.exe')==binding['executableSha256']
state=base/'service-ordinary-results-focus-stable.json';assert not state.exists()
report=dict(identity='service-ordinary-revalidation/1',status='RUNNING',build=old['build'],
    steps=old['steps'][:12],prepared=old['prepared'].copy(),links=old['links'].copy(),
    method=dict(path=str(Path(__file__).resolve()),sha256=sha(__file__)),
    originalFailure=dict(path=str(base/'service-ordinary-results.json'),sha256=sha(base/'service-ordinary-results.json')),
    focusContract=dict(path=str(root/'docs/development/contracts/N08-POSE-INPUT-FOCUS-STABILITY.json'),sha256=sha(root/'docs/development/contracts/N08-POSE-INPUT-FOCUS-STABILITY.json')))
def save():state.write_text(json.dumps(report,indent=2)+'\n',encoding='utf-8')
def run(name,command,timeout=320,replace=False):
    print(json.dumps(dict(starting=name)),flush=True)
    child=subprocess.run(command,cwd=root,capture_output=True,text=True,encoding='utf-8',timeout=timeout,creationflags=subprocess.CREATE_NO_WINDOW)
    stdout=base/('focus-stable-'+name+'.stdout');stderr=base/('focus-stable-'+name+'.stderr')
    assert not stdout.exists() and not stderr.exists()
    stdout.write_text(child.stdout,encoding='utf-8');stderr.write_text(child.stderr,encoding='utf-8')
    row=dict(name=name,command=command,exit=child.returncode,stdout=str(stdout),stderr=str(stderr))
    if replace:
        index=next(i for i,s in enumerate(report['steps']) if s['name']==name)
        report['replacedPreparation']=report['steps'][index];report['steps'][index]=row
    else:report['steps'].append(row)
    save();print(json.dumps(dict(finished=name,exit=child.returncode,result=child.stdout[-700:],error=child.stderr[-500:])),flush=True)
    assert child.returncode==0,name
    return json.loads(child.stdout.strip().splitlines()[-1])
def node(script,*args):return ['node','scripts/engine-product/'+script,*map(str,args)]
def py(script,*args):return [sys.executable,'-X','utf8','scripts/engine-product/'+script,*map(str,args)]
try:
    p=report['prepared'];studio=p['studio'];native=p['native-pose']
    prepared=run('studio-pose',node('prepare-studio-pose-input.mjs',studio,native),replace=True)['prepared']
    p['studio-pose']=prepared;save()
    for i in range(3):run(f'native-pose-{i+1}',py('collect-native-pose-input.py',native))
    for i in range(3):run(f'studio-pose-{i+1}',node('check-studio-pose-input.mjs',prepared))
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
    report['status']='PASS_COLLECTION_REQUIRES_ACCEPTANCE_REVIEW'
except Exception as error:report.update(status='FAIL',error=str(error))
finally:
    save();print(json.dumps(dict(result=str(state),status=report['status'],error=report.get('error'))),flush=True)
if report['status']=='FAIL':sys.exit(1)
