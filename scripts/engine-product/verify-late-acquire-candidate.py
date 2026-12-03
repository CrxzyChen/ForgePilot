"""Fixed serial ABBA, exact GPU tests, then build the ordinary candidate."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys

root=Path(__file__).resolve().parents[2];probe=Path(sys.argv[1]).resolve();out=probe.parent
assert probe.is_relative_to(root/'artifacts/engine-product/N08')
state=out/'late-acquire-sequence.json';assert not state.exists()
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
report=dict(identity='late-acquire-fixed-sequence/1',status='RUNNING',method=dict(path=str(Path(__file__).resolve()),sha256=sha(__file__)),
    probe=str(probe),order=['early','late','late','early'],steps=[])
def save():state.write_text(json.dumps(report,indent=2)+'\n',encoding='utf8')
def run(label,script,args,timeout):
    command=[sys.executable,'-X','utf8',str(root/'scripts/engine-product'/script),*args]
    print(json.dumps(dict(starting=label)),flush=True);save()
    r=subprocess.run(command,cwd=root,capture_output=True,text=True,encoding='utf8',timeout=timeout,creationflags=subprocess.CREATE_NO_WINDOW)
    stdout=out/(label+'.stdout');stderr=out/(label+'.stderr');assert not stdout.exists() and not stderr.exists()
    stdout.write_text(r.stdout,encoding='utf8');stderr.write_text(r.stderr,encoding='utf8')
    item=dict(label=label,command=command,exit=r.returncode,stdout=str(stdout),stderr=str(stderr),stdoutSha256=sha(stdout),stderrSha256=sha(stderr))
    report['steps'].append(item);save();assert r.returncode==0,(label,r.stderr[-1500:],r.stdout[-1500:])
    result=json.loads(r.stdout.strip().splitlines()[-1]);item['result']=result;save()
    print(json.dumps(dict(finished=label,result=result)),flush=True);return result
try:
    for i,order in enumerate(report['order']):
        run(f'late-acquire-{i+1}-{order}','measure-gpu-submit-probe.py',[str(probe),*(['--archived'] if i else []),*(['--early-acquire'] if order=='early' else [])],260)
    run('late-acquire-tests','check-gpu-submit-probe.py',[str(probe)],2000)
    result=run('late-acquire-ordinary-build','build-host-services.py',[str(root/'artifacts/engine-product/N08/host-services-verification-3mv7x9g4/after')],1800)
    report.update(status='BUILT_ORDINARY_REQUIRES_VALIDATION',ordinaryAfter=result['after'])
except Exception as error:report.update(status='FAIL',error=str(error))
finally:save();print(json.dumps(dict(path=str(state),status=report['status'],ordinaryAfter=report.get('ordinaryAfter'),error=report.get('error'))),flush=True)
if report['status']=='FAIL':sys.exit(1)
