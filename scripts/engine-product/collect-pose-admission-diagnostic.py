"""Fresh ordinary Studio for explicit bounded input diagnostics, not acceptance."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile

root=Path(__file__).resolve().parents[2]
base=Path(sys.argv[1]).resolve()
binding=json.loads((base/'after/build-binding.json').read_text(encoding='utf-8'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
assert sha(root/'target/release/ai-game-player.exe')==binding['executableSha256']
out=Path(tempfile.mkdtemp(prefix='pose-admission-diagnostic-',dir=root/'artifacts/engine-product/N08'))
report=dict(identity='pose-admission-diagnostic/1',status='RUNNING',qualification='NOT_RUN',steps=[],build=str(base/'after/build-binding.json'))
def save(): (out/'result.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
def run(name,args):
    print(json.dumps(dict(starting=name,out=str(out))),flush=True)
    c=subprocess.run(args,cwd=root,capture_output=True,text=True,encoding='utf-8',timeout=300,creationflags=subprocess.CREATE_NO_WINDOW)
    (out/(name+'.stdout')).write_text(c.stdout,encoding='utf-8');(out/(name+'.stderr')).write_text(c.stderr,encoding='utf-8')
    row=dict(name=name,command=args,exit=c.returncode);report['steps'].append(row);save()
    assert c.returncode==0,(name,c.stderr[-1000:],c.stdout[-1000:])
    result=json.loads(c.stdout.strip().splitlines()[-1]);row['result']=result;save();return result
def node(name,*args):return ['node','scripts/engine-product/'+name,*map(str,args)]
try:
    studio=run('prepare-studio',node('prepare-native-preview-studio.mjs'))['prepared']
    native=run('prepare-pose',node('prepare-native-pose-input.mjs'))['prepared']
    prepared=run('prepare-studio-pose',node('prepare-studio-pose-input.mjs',studio,native))['prepared']
    report['prepared']=prepared;save()
    run('host-selection',node('check-native-host-observation.mjs'))
    command=[sys.executable,'-X','utf8','scripts/engine-product/diagnose-studio-pose-hold.py',prepared]
    run('ordinary-observed',command+['--native-observation'])
    run('focus-release-control',command+['--focus-release-control'])
    for p,h in binding['sourceHashes'].items():assert sha(p)==h,p
    report['status']='COLLECTED_REQUIRES_CAUSAL_REVIEW_NOT_QUALIFICATION'
except Exception as error:report.update(status='FAIL',error=str(error))
finally:save();print(json.dumps(dict(out=str(out),status=report['status'],error=report.get('error'))),flush=True)
if report['status']=='FAIL':sys.exit(1)
