"""Serial archived-binary ABBA comparison with read-only GPU telemetry."""
import hashlib
import json
import math
import os
from pathlib import Path
import subprocess
import sys
import time

root=Path(__file__).resolve().parents[2]
out=Path(sys.argv[1]).resolve()
assert out.is_relative_to(root/'artifacts/engine-product/N08')
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
builds={label:root/f'artifacts/engine-product/N08/host-services-verification-{name}/after'
        for label,name in [('before','mjbofrjt'),('current','3mv7x9g4')]}
bindings={label:read(p/'build-binding.json') for label,p in builds.items()}
packages={label:read(p/'baseline.json')['package']['path'] for label,p in builds.items()}
assert len({sha(p) for p in packages.values()})==1
report=dict(identity='gpu-clock-paired-windows/1',status='RUNNING',order=['before','current','current','before'],
    method=dict(path=str(Path(__file__).resolve()),sha256=sha(__file__)),runs=[],qualification='NOT_RUN_DIAGNOSTIC')
result=out/'clock-pair.json';assert not result.exists()
(out/'clock-pair-method.py').write_bytes(Path(__file__).read_bytes())
def save():result.write_text(json.dumps(report,indent=2)+'\n',encoding='utf8')
def stats(v):
    v=sorted(v);assert v and all(math.isfinite(x) and x>=0 for x in v)
    return dict(count=len(v),p50Ms=v[math.ceil(len(v)*.5)-1],p95Ms=v[math.ceil(len(v)*.95)-1],p99Ms=v[math.ceil(len(v)*.99)-1],maxMs=v[-1])
try:
    for label,b in bindings.items():
        assert sha(b['executable'])==b['executableSha256']
        for p,h in b['sourceHashes'].items():assert sha(builds[label]/'sources'/Path(p).relative_to(root))==h,p
    for index,label in enumerate(report['order']):
        directory=out/f'clock-{index+1}-{label}';directory.mkdir();b=bindings[label]
        command=[b['executable'],'--package',packages[label],'--native-window-input-trace','--profile-frames','4200']
        fields='timestamp,name,pstate,clocks.gr,clocks.mem,temperature.gpu,power.draw,utilization.gpu,utilization.memory'
        telemetry=['nvidia-smi','--query-gpu='+fields,'--format=csv,noheader,nounits','-lms','500']
        row=dict(label=label,build=str(builds[label]/'build-binding.json'),binarySha256=b['executableSha256'],
                 packageSha256=sha(packages[label]),command=command,telemetryCommand=telemetry,status='RUNNING')
        report['runs'].append(row);save();print(json.dumps(dict(starting=index+1,label=label)),flush=True)
        with (directory/'gpu.csv').open('xb') as gpu,(directory/'gpu.stderr').open('xb') as ge:
            monitor=subprocess.Popen(telemetry,cwd=root,stdout=gpu,stderr=ge,creationflags=subprocess.CREATE_NO_WINDOW)
            try:
                row['startUnixNs']=str(time.time_ns())
                with (directory/'stdout.txt').open('xb') as so,(directory/'stderr.txt').open('xb') as se:
                    child=subprocess.run(command,cwd=root,stdout=so,stderr=se,timeout=150,creationflags=subprocess.CREATE_NO_WINDOW,
                        env={k:v for k,v in os.environ.items() if k not in ['AI_GAME_PLAYER_RENDER_TIMELINE','AI_GAME_PLAYER_EVENT_LOOP_PROFILE']})
                row['exit']=child.returncode;row['endUnixNs']=str(time.time_ns())
                assert monitor.poll() is None,'TELEMETRY_EARLY_EXIT'
            finally:
                if monitor.poll() is None:monitor.terminate()
                monitor.wait(timeout=10)
        assert row['exit']==0,'PLAYER_FAILED'
        data=[json.loads(l) for l in (directory/'stdout.txt').read_text(encoding='utf8').splitlines() if l.startswith('{')]
        assert len(data)==1;d=data[0];g=d['gpuFrameTimings'];c=d['completeFrameTimings']
        assert d['ok'] and d['framesPresented']==4200 and g['status']=='MEASURED' and len(g['samples'])==4200
        assert g['omittedSubmissions']==0 and not g['scopeErrors']
        assert all(s['presentSubmitted'] for s in g['samples'])
        formal=g['samples'][600:];row['gpu']=stats([s['renderPassMs'] for s in formal])
        row['blocks']=[stats([s['renderPassMs'] for s in formal[i:i+600]]) for i in range(0,3600,600)]
        row['tails']=sorted([dict(tick=s['observation']['tick'],ms=s['renderPassMs']) for s in formal],key=lambda s:s['ms'],reverse=True)[:20]
        row['telemetryRows']=len((directory/'gpu.csv').read_text(encoding='utf8').strip().splitlines())
        assert row['telemetryRows']>=100 and not (directory/'gpu.stderr').read_bytes(),'TELEMETRY_INCOMPLETE'
        row['artifacts']=[dict(path=str(directory/n),sha256=sha(directory/n)) for n in ['stdout.txt','stderr.txt','gpu.csv','gpu.stderr']]
        row['status']='MEASURED';save();print(json.dumps(dict(finished=index+1,label=label,gpu=row['gpu'])),flush=True)
    report['status']='MEASURED_NOT_QUALIFIED'
except Exception as error:report.update(status='FAIL',error=str(error))
finally:save();print(json.dumps(dict(path=str(result),status=report['status'],error=report.get('error'))),flush=True)
if report['status']=='FAIL':sys.exit(1)
