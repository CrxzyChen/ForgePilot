"""Reconstruct this neutral fixture's all32-actor GPU candidates from actual traces.

All actors refresh together here. Reject partial/missing/ambiguous counters rather
than generalizing this reconstruction to other games or claiming a pixel sample.
"""
import copy
import hashlib
import json
from pathlib import Path

root=Path(__file__).resolve().parents[2]
base=root/'artifacts/engine-product/N08/native-presentation-coalescing-9fz99pk2'
def rows(path):
    return [r for line in path.read_text(encoding='utf-8').splitlines() if line.startswith('{') and (r:=json.loads(line)).get('stage')=='present-submitted']
def analyze(presents):
    assert len(presents)==4200
    previous=None;pending=None;published=None;samples=[];last_tick=0
    for index,event in enumerate(presents):
        tick=event['tick'];assert tick>=last_tick;last_tick=tick
        p=event['details']['controller'];w=p['work']
        assert p['scopeChanges']==1 and p['outputs']==128
        if previous is not None:
            updates=w['paletteUpdates']-previous['paletteUpdates']
            completed=w['publications']-previous['publications']
            assert updates in [0,32] and completed in [0,1]
            assert w['partDeformations']-previous['partDeformations']==updates*4
            assert w['nativePacks']-previous['nativePacks']==updates*4
            # Normal prepare polls the previous candidate before a new submit.
            if completed:
                assert pending is not None,'publication without known candidate'
                published=pending;pending=None
            if updates:
                assert pending is None,'more than one GPU candidate'
                pending=(index,tick)
            assert p['pending']==(pending is not None),'unobserved candidate transition'
            if index>=600:
                assert published is not None,'unknown warm-window pose provenance'
                frame_age=index-published[0];tick_age=tick-published[1]
                assert frame_age>=0 and tick_age>=0
                samples.append((frame_age,tick_age))
        else:
            # First presentation may complete the initial unpresentable cold
            # candidate. Seed only a candidate explicitly still pending here.
            if p['pending']:pending=(index,tick)
        previous=w
    assert len(samples)==3600
    return dict(measuredFrames=3600,actorFrames=3600*32,maxPresentedFrameAge=max(a for a,_ in samples),maxSourceTickAge=max(b for _,b in samples),meanPresentedFrameAge=sum(a for a,_ in samples)/3600,meanSourceTickAge=sum(b for _,b in samples)/3600)

inputs={side:base/side/'window/stderr.txt' for side in ['before','after']}
data={side:rows(path) for side,path in inputs.items()}
measurements={side:analyze(r) for side,r in data.items()}
# Fail closed on chronology and cohort assumptions used by this reconstruction.
controls=[]
for mode in ['missing-presentation','partial-actor-update','publication-jump','backward-tick','wrong-cohort']:
    r=copy.deepcopy(data['after'])
    if mode=='missing-presentation':r.pop(1000)
    elif mode=='partial-actor-update':r[1000]['details']['controller']['work']['paletteUpdates']+=1
    elif mode=='publication-jump':r[1000]['details']['controller']['work']['publications']+=2
    elif mode=='backward-tick':r[1000]['tick']=0
    else:r[1000]['details']['controller']['outputs']=127
    try:analyze(r)
    except AssertionError:controls.append(mode)
    else:raise AssertionError('accepted corrupt trace: '+mode)
report=dict(status='MEASURED_SOURCE_CANDIDATE_PUBLICATION_AGE',measurements=measurements,negativeControls=controls,
    scope='Actual all32-actor cohort source Tick at GPU submit and validated publication counters, measured per successful presented frame. Initial cold provenance excluded by600warmup. Not GPU vertex/pixel readback, physical scanout or dedicated input-to-animation latency.',
    hashes={str(p):hashlib.sha256(p.read_bytes()).hexdigest() for p in inputs.values()})
(base/'pose-publication-age.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
print(json.dumps(report))
