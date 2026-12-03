"""Fixed isolated credit-boundary controls followed by unchanged ordinary load."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys

root=Path(__file__).resolve().parents[2]
probe=Path(sys.argv[1]).resolve();base=probe.parent
method=root/'scripts/engine-product/measure-present-tail-probe.py'
state=base/'busy-retry-series.json';assert not state.exists()
report=dict(identity='display-busy-retry-series/1',status='RUNNING',runs=[],
    methodSha256=hashlib.sha256(method.read_bytes()).hexdigest(),
    orchestratorSha256=hashlib.sha256(Path(__file__).read_bytes()).hexdigest())
def save():state.write_text(json.dumps(report,indent=2)+'\n',encoding='utf8')
try:
    flags=[['--consume-busy-slot','--hold-render-credit'],['--hold-render-credit'],[],['--consume-busy-slot']]
    for i,extra in enumerate(flags):
        command=[sys.executable,'-X','utf8',str(method),str(probe),'--main-gpu-only',*extra]
        print(json.dumps(dict(run=i+1,command=command)),flush=True);save()
        result=subprocess.run(command,cwd=root,capture_output=True,text=True,encoding='utf8',timeout=280,creationflags=subprocess.CREATE_NO_WINDOW)
        (base/f'busy-series-{i+1}.stdout').write_text(result.stdout,encoding='utf8')
        (base/f'busy-series-{i+1}.stderr').write_text(result.stderr,encoding='utf8')
        info=json.loads(result.stdout.strip().splitlines()[-1]);report['runs'].append(dict(index=i+1,exit=result.returncode,**info));save()
        assert result.returncode==0 and info['status']=='MEASURED_NOT_QUALIFIED',info
        d=json.loads(Path(info['path']).read_text(encoding='utf8'))
        print(json.dumps(dict(run=i+1,gap=d['gapMs'],gpu=d['gpu']['totalMs'],mode=d['busySlotMode'],held=d['controlledCreditHold'])),flush=True)
    assert hashlib.sha256(method.read_bytes()).hexdigest()==report['methodSha256']
    report['status']='MEASURED_NOT_QUALIFIED'
except Exception as error:report.update(status='FAIL',error=str(error))
finally:save();print(json.dumps(dict(path=str(state),status=report['status'],error=report.get('error'))),flush=True)
if report['status']=='FAIL':sys.exit(1)
