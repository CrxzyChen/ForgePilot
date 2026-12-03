"""Synthetic cancellation conservation and adversarial trace identities."""
import copy
import hashlib
import importlib.util
import json
from pathlib import Path
import tempfile

p=Path('scripts/engine-product/analyze-post-cutover-instances.py').resolve()
spec=importlib.util.spec_from_file_location('instances',p);module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
events=[[1,0,1,10,10,0],[2,.1,1,0,0,0],[6,.3,1,1,0,0],[3,1,1,0,0,0],
        [2,3,1,0,0,0],[3,3.4,1,2,0,0],[4,3.5,1,0,0,0],
        [1,3.6,2,11,11,2],[2,3.7,2,0,0,0],[6,4,2,2,0,0],[3,5,2,0,0,0],
        [2,6,2,0,0,0],[3,7,2,1,0,0],[2,9,2,0,0,0],[3,11,2,2,0,0],[6,11.1,2,3,1,0],[5,12,2,0,0,0]]
raw=dict(status='PASS',pause=dict(tick=11),presentationInputTrace=dict(overflow=0,
    rows=[[1,.2,1,0,0],[2,.8,1,37147,0],[1,3.9,2,0,0],[2,6.1,2,37146,0],[1,11.05,3,1,0],[14,12.1,0,11,0]],
    instances=dict(version='n08-presentation-instance-trace/1',rows=events,created=2,overflow=0,active=0,untrackedSteps=0)))
r=module.analyze(raw)
assert r['published']==r['canceled']==1 and r['frames'][0]['origin']==2
assert r['canceledFrames'][0]['phaseMs']['activeStep']==1.2999999999999998
assert abs(sum(v['end']-v['start'] for v in r['intervals'])-12)<1e-7
negative=[]
for name,mutate in [('missing-cancel',lambda rows:rows.remove(next(v for v in rows if v[0]==4))),
                    ('unfinished-cleanup',lambda rows:rows[5].__setitem__(3,0)),
                    ('unknown-origin',lambda rows:rows[7].__setitem__(5,9)),
                    ('canceled-tick-outside-session',lambda rows:rows[0].__setitem__(3,99999))]:
    broken=copy.deepcopy(raw);mutate(broken['presentationInputTrace']['instances']['rows'])
    try:module.analyze(broken)
    except AssertionError:negative.append(name)
    else:raise AssertionError(name)
paths=[p,Path(__file__).resolve(),Path('docs/development/contracts/N08-POST-CUTOVER-INSTANCE-ANALYSIS.json').resolve()]
out=Path(tempfile.mkdtemp(prefix='post-cutover-instance-unit-',dir='artifacts/engine-product/N08'))/'result.json'
result=dict(status='PASS',totalPartitionMs=12,canceledCleanupMs=.4,negativeControls=negative,
            hashes={str(p):hashlib.sha256(p.read_bytes()).hexdigest() for p in paths})
out.write_text(json.dumps(result,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(path=str(out.resolve()),status='PASS',negativeControls=negative)))
