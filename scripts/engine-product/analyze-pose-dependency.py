"""Require original pose-age bounds and actual post-main-fence submission."""
import copy
import hashlib
import json
import math
import sys
from collections import Counter
from pathlib import Path
ROOT=Path.cwd();BASE=ROOT/'artifacts/engine-product/N08'
def read(path):return json.loads(Path(path).read_text(encoding='utf-8-sig'))
def sha(path):
    with Path(path).open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()

def window(raw,mode):
    assert raw['status']=='PASS' and raw['sourcePreserved']
    assert raw['exit']==dict(code=0,signal=None) and raw['retirement']==dict(checked=11,alive=[])
    assert len(raw['negativeControls'])==len(set(raw['negativeControls']))==12
    assert raw['draws']['failedDraws']==0 and len(raw['draws']['frames'])==4200
    assert not raw['rendererBefore']['worker'] and not raw['workerAfterStop']
    assert raw['rendererBefore']['attributes']['preserveDrawingBuffer'] and not raw['rendererBefore']['attributes']['desynchronized']
    profile=raw['measurement']['profile'];assert profile['objects']==1198 and profile['rendererBackend']=='direct'
    assert profile['cadencePolicy']=='synchronous/1' and profile['poseLead']==mode
    trace=raw['cadencePhases'];assert trace['identity']=='n08-cadence-phases-observation/1' and trace['overflow']==0
    rows=trace['frames'];assert len(rows)==602 and [r['ordinal'] for r in rows]==list(range(601,1203))
    lead=raw['poseLead'];assert lead['identity']=='n08-pose-lead-observation/1' and lead['errors']==lead['overflow']==0
    assert raw['poseLeadAfterStop']==dict(active=0,maxActive=lead['maxActive'],errors=0)
    assert lead['maxActive']==int(mode!='none') and lead['active']<=1
    events=lead['events'];assert all(e['event'] in ['queue','start','fence','validated','cancel','dependency'] for e in events)
    starts={};validated={};lead_fences={};queues={};partial=[]
    for i,e in enumerate(events):
        assert 599<=e['ordinal']<=1202 and isinstance(e['frame'],int)
        assert isinstance(e['tick'],int) and isinstance(e['sequence'],int)
        key=(e['sequence'],e['tick'])
        if e['event']=='dependency':
            assert isinstance(e['consumed'],bool) and isinstance(e['changedInput'],bool)
            assert e['consumed'] and not e['changedInput']
            assert e['presentationFrame']==e['sourceFrame']+1 and e['tick']<=e['clockTick']
        if e['event']=='queue':
            assert key not in queues and e['sourceFrame']==e['frame']+1;queues[key]=e
        elif e['event']=='start':
            assert key not in starts and i>0
            fence=events[i-1];assert fence['event']=='fence' and fence['kind']=='/draw'
            assert (fence['sequence'],fence['tick'],fence['ordinal'],fence['frame'])==(e['sequence'],e['tick'],e['ordinal'],e['sourceFrame'])
            if key in queues:assert e['ordinal']==queues[key]['ordinal']+1
            else:partial.append(dict(reason='queue-before-window',event=e))
            starts[key]=e
        elif e['event']=='fence' and e['kind']=='/lead':
            assert key in starts and key not in lead_fences
            assert e['ordinal']==starts[key]['ordinal'] and e['frame']==starts[key]['sourceFrame'];lead_fences[key]=e
        elif e['event']=='validated':
            assert key not in validated
            if key in starts:
                assert key in lead_fences and e['ordinal']==starts[key]['ordinal']
            else:partial.append(dict(reason='submission-before-window',event=e))
            validated[key]=e
    if mode=='none':assert not starts and all(e['event']=='fence' and e['kind']!='/lead' for e in events)
    else:assert len(starts)>100 and len(validated)>100 and not any(e['event']=='cancel' for e in events)
    dependencies=[e for e in events if e['event']=='dependency']
    if mode!='none':
        assert len(dependencies)>100
        for e in dependencies:
            matches=[v for v in validated.values() if (v['sequence'],v['tick'])==(e['sequence'],e['tick'])]
            assert len(matches)==1 and matches[0]['sourceFrame']==e['sourceFrame']
    previous={};checks=0;ages=[];consumed=0;direct=0
    for i,row in enumerate(rows):
        assert isinstance(row['frame'],int) and (i==0 or row['frame']==rows[i-1]['frame']+1)
        actors={a['actor']:a for a in row['actors']};assert len(actors)==len(row['actors'])==32
        if previous:assert actors.keys()==previous.keys()
        refreshed=0;staged_ticks=set()
        for actor,a in actors.items():
            assert a['cadence']==4
            assert all(isinstance(a[k],int) and a[k]>=0 for k in ['poseFrame','sampledTick','clockTick'])
            assert a['sampledTick']<=a['clockTick'] and 0<=row['frame']-a['poseFrame']<4
            ages.append(row['frame']-a['poseFrame']);checks+=1
            fresh=(a['poseFrame']!=previous[actor]['poseFrame']) if previous else row['refreshed']==32
            if fresh:
                refreshed+=1
                if a['poseFrame']==row['frame']:
                    assert a['sampledTick']==a['clockTick'];direct+=1
                else:
                    assert mode!='none' and a['poseFrame']==row['frame']-1
                    if previous:assert a['sampledTick']==previous[actor]['clockTick']
                    staged_ticks.add(a['sampledTick']);consumed+=1
                if previous:assert 0<a['poseFrame']-previous[actor]['poseFrame']<=4
            elif previous:
                assert a['sampledTick']==previous[actor]['sampledTick'] and a['poseFrame']==previous[actor]['poseFrame']
            if previous:assert a['clockTick']>=previous[actor]['clockTick']
        assert refreshed==row['refreshed']
        for tick in staged_ticks:
            matching=[e for e in validated.values() if e['tick']==tick and e['sourceFrame']==row['frame']-1]
            assert len(matching)==1 and matching[0]['ordinal']==row['ordinal']-1
        previous=actors
    if mode!='none':assert consumed>3200
    batches={};trailing=[]
    for b in trace['batches']:
        ordinal=b['afterOrdinal']+1;assert 601<=ordinal<=1203 and b['outputs']==128 and b['vertices']==49152
        if ordinal==1203:trailing.append(b);continue
        assert ordinal not in batches;batches[ordinal]=b
    for row in rows:
        assert (row['ordinal'] in batches)==bool(row['refreshed'])
        if row['refreshed']:assert row['refreshed']==32
    frames=raw['draws']['frames'];times=[f['drawStartMs'] for f in frames]
    assert all(math.isfinite(t) for t in times) and all(a<b for a,b in zip(times,times[1:]))
    seconds=(times[-1]-times[599])/1000;fresh=sum(not f['reusedPixels'] for f in frames[600:])
    return dict(seconds=seconds,successfulCallbacksPerSecond=3600/seconds,freshPictures=fresh,freshPicturesPerSecond=fresh/seconds,
        actorChecks=checks,maximumSampleAgeFrames=max(ages),stagedActorSamples=consumed,directActorSamples=direct,
        refreshHistogram=dict(Counter(r['refreshed'] for r in rows)),actualGpuBatches=len(batches),
        dependencyChecks=len(dependencies),startsAfterMainFence=len(starts),validatedSamples=len(validated),boundaryEvents=partial,trailingBatches=trailing,
        nativeHz=raw['measurement']['commitWindow']['commitsPerSecond'])

def analyze(a,b):
    left,right=window(a,'none'),window(b,'after-main-fence/1')
    profiles=[{k:v for k,v in r['measurement']['profile'].items() if k!='poseLead'} for r in [a,b]];assert profiles[0]==profiles[1]
    gain=right['successfulCallbacksPerSecond']/left['successfulCallbacksPerSecond']-1
    fresh_gain=right['freshPicturesPerSecond']/left['freshPicturesPerSecond']-1
    return dict(windows=[left,right],relativeGain=gain,freshRelativeGain=fresh_gain,requiredGain=.05,
        decision='ELIGIBLE_FOR_POSE_INPUT_AND_LIFECYCLE' if gain>=.05 and fresh_gain>=0 else 'REJECT_ORDINARY_BENEFIT',qualification='NOT_RUN')

if __name__=='__main__':
    paths=[Path(p).resolve() for p in sys.argv[1:3]];assert len(paths)==2
    a,b=map(read,paths);result=analyze(a,b);negatives=[]
    for name,mutate in [
        ('wrong-dependency-age',lambda r:next(e for e in r['poseLead']['events'] if e['event']=='dependency').update(presentationFrame=0)),
        ('unconsumed-dependency',lambda r:next(e for e in r['poseLead']['events'] if e['event']=='dependency').update(consumed=False)),
        ('missing-actor',lambda r:r['cadencePhases']['frames'][2]['actors'].pop()),
        ('old-sample-age',lambda r:r['cadencePhases']['frames'][2]['actors'][0].update(poseFrame=0)),
        ('unvalidated-sample',lambda r:r['cadencePhases']['frames'][2]['actors'][0].update(sampledTick=99999999)),
        ('missing-gpu-batch',lambda r:r['cadencePhases']['batches'].pop(2)),
        ('changed-gpu-load',lambda r:r['cadencePhases']['batches'][2].update(vertices=1)),
        ('missing-main-fence',lambda r:r['poseLead']['events'][next(i for i,e in enumerate(r['poseLead']['events']) if e['event']=='start')-1].update(kind='/animation')),
        ('missing-validation',lambda r:next(e for e in r['poseLead']['events'] if e['event']=='validated').update(event='cancel')),
        ('second-candidate',lambda r:r['poseLead'].update(maxActive=2)),
        ('retained-candidate',lambda r:r['poseLeadAfterStop'].update(active=1)),
        ('retained-process',lambda r:r['retirement']['alive'].append(1)),
        ('missing-original-negative',lambda r:r['negativeControls'].pop()),
    ]:
        damaged=copy.deepcopy(b);mutate(damaged)
        try:analyze(a,damaged)
        except AssertionError:negatives.append(name)
        else:raise AssertionError('CORRUPTION_ACCEPTED:'+name)
    result.update(identity='n08-pose-dependency-analysis/1',negativeControls=negatives,
        bindings={str(p):sha(p) for p in paths+[Path(__file__),ROOT/'docs/development/contracts/N08-POSE-DEPENDENCY.json']})
    output=BASE/'pose-dependency-analysis.json';output.write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps(dict(result=str(output),**result),indent=2))
