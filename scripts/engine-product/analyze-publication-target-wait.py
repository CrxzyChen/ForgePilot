"""Locate measured commit-to-target-start time in actual presentation instances."""
import copy
import hashlib
import json
import pathlib
import sys

def read(p):return json.loads(pathlib.Path(p).read_text(encoding='utf-8-sig'))

def analyze(inputs,instances):
    assert inputs['inputs']==20 and len(inputs['rows'])==20
    frames={f['id']:f for f in instances['frames']};assert len(frames)==len(instances['frames'])
    intervals=instances['intervals'];assert all(v['start']<=v['end'] for v in intervals)
    spans=sorted((v['start'],v['end']) for v in intervals if v['end']>v['start'])
    assert all(a[1]<=b[0]+1e-7 for a,b in zip(spans,spans[1:]))
    rows=[];totals={}
    for r in inputs['rows']:
        frame=frames[r['instance']];assert frame['tick']==r['publishedTick']
        lo=r['start']+r['phaseMs']['inputToCommit'];hi=frame['startedAt']
        assert lo<=hi and abs(hi-lo-r['phaseMs']['commitToTargetStart'])<1e-7
        parts=[]
        for v in intervals:
            a,b=max(lo,v['start']),min(hi,v['end'])
            if a>=b:continue
            assert v['instance']<=frame['id']
            key=('target.' if v['instance']==frame['id'] else 'older.')+v['kind']
            parts.append(dict(instance=v['instance'],kind=key,start=a,end=b,ms=b-a))
            totals[key]=totals.get(key,0)+b-a
        parts.sort(key=lambda v:v['start'])
        assert all(a['end']<=b['start']+1e-7 for a,b in zip(parts,parts[1:]))
        covered=sum(p['ms'] for p in parts);uncovered=hi-lo-covered
        assert uncovered>=-1e-7
        rows.append(dict(index=r['index'],target=frame['id'],totalMs=hi-lo,coveredMs=covered,uncoveredMs=uncovered,parts=parts))
    total=sum(r['totalMs'] for r in rows)
    assert abs(total-inputs['phases']['commitToTargetStart']['totalMs'])<1e-7
    assert abs(total-sum(totals.values())-sum(r['uncoveredMs'] for r in rows))<1e-7
    return dict(totalMs=total,meanMs=total/20,phaseTotalsMs=totals,phaseMeansMs={k:v/20 for k,v in totals.items()},uncoveredMs=sum(r['uncoveredMs'] for r in rows),rows=rows)

folder=pathlib.Path(sys.argv[1]).resolve();input_path=folder/'publication-input-phases-relative.json';instance_path=folder/'presentation-instances-analysis.json'
inputs,instances=read(input_path),read(instance_path);result=analyze(inputs,instances);negative=[]
for name,mutate in [
    ('duplicate-interval',lambda a,b:b['intervals'].extend(copy.deepcopy(b['intervals']))),
    ('reverse-interval',lambda a,b:b['intervals'][0].__setitem__('end',b['intervals'][0]['start']-1)),
    ('wrong-target',lambda a,b:a['rows'][0].__setitem__('publishedTick',-1)),
    ('false-duration',lambda a,b:a['rows'][0]['phaseMs'].__setitem__('commitToTargetStart',0)),
    ('false-total',lambda a,b:a['phases']['commitToTargetStart'].__setitem__('totalMs',-1)),
]:
    a,b=copy.deepcopy(inputs),copy.deepcopy(instances);mutate(a,b)
    try:analyze(a,b)
    except AssertionError:negative.append(name)
    else:raise AssertionError(name)
hashes={}
for report in (inputs,instances):
    for p,h in report['hashes'].items():assert hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()==h;hashes[p]=h
for p in (input_path,instance_path,pathlib.Path(__file__).resolve()):hashes[str(p)]=hashlib.sha256(p.read_bytes()).hexdigest()
record=dict(identity='n08-publication-target-wait/1',status='COMMIT_TO_TARGET_START_PAIRED_TO_ACTUAL_INSTANCES',qualification='NOT_RUN',**result,negativeControls=negative,
    limitations=['Readiness intervals end at observed polling, not hardware completion. Older-instance activity may include necessary completion work; no assumption it can be skipped.',
        'Same first20 diagnostic inputs only. No causal CPU/GPU attribution or ordinary performance claim.'],hashes=hashes)
out=folder/'publication-target-wait.json'
with out.open('x',encoding='utf-8') as f:json.dump(record,f,indent=2)
print(json.dumps(dict(path=str(out),meanMs=result['meanMs'],phaseMeansMs=result['phaseMeansMs'],uncoveredMs=result['uncoveredMs'],negativeControls=negative)))
