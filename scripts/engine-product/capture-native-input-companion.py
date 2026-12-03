"""Sequential owned-window samples; functional completion and budget are distinct."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile

prepared_path = Path(sys.argv[1]).resolve()
prepared = json.loads(prepared_path.read_text(encoding='utf-8'))
assert prepared['identity'] in ['native-mixed-input-companion/1', 'native-save-input-companion/1']
repetitions = int(sys.argv[2]) if len(sys.argv)>2 else 1
assert repetitions in [1, 3]
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
for path, expected in prepared['hashes'].items():
    assert sha(path) == expected, path
out = Path(tempfile.mkdtemp(prefix='capture-',dir=prepared_path.parent))
report = dict(identity='native-mixed-input-capture/1',status='RUNNING',prepared=str(prepared_path),preparedSha256=sha(prepared_path),repetitions=[],qualification='NOT_RUN',physicalInputToPhoton='NOT_RUN')
try:
    for i in range(repetitions):
        destination=out/('rep-'+str(i))
        command=[sys.executable,'-X','utf8',prepared['collector'],prepared['binary'],prepared['package'],str(destination),prepared['configuration']]
        completed=subprocess.run(command,capture_output=True,text=True,encoding='utf-8',timeout=120,creationflags=subprocess.CREATE_NO_WINDOW)
        (out/('process-'+str(i)+'.json')).write_text(json.dumps(dict(command=command,exit=completed.returncode,stdout=completed.stdout,stderr=completed.stderr),indent=2),encoding='utf-8')
        assert completed.returncode==0, completed.stdout+completed.stderr
        path=destination/'result.json';data=json.loads(path.read_text(encoding='utf-8'))
        assert data['status']=='PASS' and data['failures']==[] and data['skips']==[]
        assert len(data['samples'])==120 and data['actualSourceTicks']>=720
        report['repetitions'].append(dict(path=str(path),sha256=sha(path),inputP95Ms=data['inputP95Ms'],inputMaxMs=data['inputMaxMs'],budget='PASS' if data['inputP95Ms']<=100 else 'FAIL',samples=120,closeMs=data['closeMs'],asyncSave=data.get('asyncSave')))
    for path, expected in prepared['hashes'].items():
        assert sha(path)==expected,path
    report['status']='MEASURED'
    if repetitions==3:
        report['qualification']='PASS_POSTED_COMPOSED_PIXEL' if all(r['budget']=='PASS' for r in report['repetitions']) else 'FAIL_POSTED_COMPOSED_PIXEL'
except Exception as error:
    report['status']='FAIL';report['error']=str(error)
(out/'result.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
print(json.dumps(dict(out=str(out),**report)))
sys.exit(0 if report['status']=='MEASURED' else 1)
