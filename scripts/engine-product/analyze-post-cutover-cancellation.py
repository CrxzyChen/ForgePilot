"""Verify actual canceled candidates, their cleanup steps and replacement links."""
import copy
import hashlib
import importlib.util
import json
from pathlib import Path
import sys

helper=Path('scripts/engine-product/analyze-post-cutover-instances.py').resolve()
spec=importlib.util.spec_from_file_location('instances',helper);module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
folder=Path(sys.argv[1]).resolve();raw_path=folder/'result.json';raw=json.loads(raw_path.read_text(encoding='utf-8'))
r=module.analyze(raw);canceled=r['canceledFrames'];assert canceled
events=raw['presentationInputTrace']['instances']['rows'];canceled_ids={f['id'] for f in canceled}
replacements=[e for e in events if e[0]==1 and e[5]==2]
assert len(replacements)==len(canceled)
for event in replacements:
    old=next(f for f in canceled if f['id']==event[2]-1)
    assert old['canceledAt']<=event[1] and old['tick']<event[3] and old['sequence']<event[4]
    assert old['steps'][-1]['stage']==2
negative=[]
for name,mutate in [('missing-cancel',lambda rows:rows.remove(next(e for e in rows if e[0]==4))),
    ('unfinished-cancel-cleanup',lambda rows:next(e for e in rows if e[0]==3 and e[2] in canceled_ids and e[3]==2).__setitem__(3,0)),
    ('unknown-replacement-origin',lambda rows:next(e for e in rows if e[0]==1 and e[5]==2).__setitem__(5,9)),
    ('canceled-tick-outside-session',lambda rows:next(e for e in rows if e[0]==1 and e[2] in canceled_ids).__setitem__(3,raw['pause']['tick']+1))]:
    broken=copy.deepcopy(raw);mutate(broken['presentationInputTrace']['instances']['rows'])
    try:module.analyze(broken)
    except AssertionError:negative.append(name)
    else:raise AssertionError(name)
paths=[helper,Path(__file__).resolve(),raw_path,folder/'presentation-instances-analysis.json']
record=dict(identity='n08-post-cutover-cancellation/1',status='ACTUAL_CANCELED_LIFETIMES_AND_CLEANUP_ACCOUNTED',qualification='NOT_RUN',canceled=len(canceled),replacements=len(replacements),
    cleanupMs=sum(f['steps'][-1]['end']-f['steps'][-1]['start'] for f in canceled),canceledLifetimeMs=sum(f['lifetimeMs'] for f in canceled),
    negativeControls=negative,limitations=['Canceled lifetime is work/time already spent, not latency saved. Cleanup is renderer generator-return wall time, not GPU cancellation execution time.'],
    hashes={str(p):hashlib.sha256(p.read_bytes()).hexdigest() for p in paths})
out=folder/'post-cutover-cancellation.json'
with out.open('x',encoding='utf-8') as stream:json.dump(record,stream,indent=2)
print(json.dumps(dict(path=str(out),canceled=record['canceled'],cleanupMs=record['cleanupMs'],negativeControls=negative)))
