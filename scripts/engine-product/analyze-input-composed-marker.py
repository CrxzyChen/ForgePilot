"""Independently decode recorded pixels and validate every functional input/commit."""
import colorsys
import copy
import hashlib
import json
import math
import pathlib
import statistics
import tempfile
from PIL import Image

root=pathlib.Path.cwd();read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
folder=root/'artifacts/engine-product/N08/input-composed-marker-prepared-GAvyuy/capture-sZBT9j'
raw_path=folder/'result.json';raw=read(raw_path)
def sha(p):
    with open(p,'rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def validate_pixel(p,value):
    image=Image.open(p['png']);assert image.size==(1,1)
    rgb=list(image.convert('RGB').getpixel((0,0)));assert p['rgb']==rgb
    hue,sat,brightness=colorsys.rgb_to_hsv(*(v/255 for v in rgb))
    assert abs(p['hue']-hue*360)<1e-10 and p['visible']==(brightness*255>40 and sat>.2)
    assert p['visible'] and (180<=hue*360<=240 if value else 30<=hue*360<=60)
    assert 0<=p['startedAt']<=p['receivedAt']<=p['completedAt']
    assert abs(p['observerMs']-(p['completedAt']-p['startedAt']))<1e-8
def validate(r):
    assert r['status']=='PASS' and r['inputMode']=='manual' and len(r['inputs'])==4
    assert r['exit']==dict(code=0,signal=None) and r['retirement']==dict(checked=11,alive=[])
    assert not r.get('forcedCleanup') and r['readyResource'] is None
    assert r['beforeGeometry']['dpi']==1 and r['beforeGeometry']['webgl']==dict(lost=False,width=1280,height=720)
    validate_pixel(r['coldPixel'],0)
    clip=r['pixelClip'];assert clip['width']==clip['height']==clip['scale']==1
    assert list(Image.open(folder/'ready-workbench.png').convert('RGB').getpixel((clip['x'],clip['y'])))==r['coldPixel']['rgb']
    audits=set()
    for i,row in enumerate(r['inputs']):
        assert row['index']==i and row['value']==(1 if i%2==0 else 0)
        assert row['before']==dict(tick=i+1,status='paused')
        ack=row['ack'];assert ack['action']=='render:marker' and ack['value']==row['value'] and ack['source']=='automation'
        assert ack['tick']==i+1 and ack['inputSequence']==i+1;audits.add(ack['auditId'])
        assert row['step']['tick']==i+2 and row['step']['status']=='paused'
        assert row['after']==dict(tick=i+2,status='paused',renderTick=str(i+2),resourceError=None)
        assert 1<=len(row['attempts'])<=128 and row['accepted']==row['attempts'][-1]
        validate_pixel(row['accepted'],row['value'])
        assert row['startedAt']<=row['ackedAt']<=row['accepted']['completedAt']
        assert abs(row['upperBoundMs']-(row['accepted']['completedAt']-row['startedAt']))<1e-8
        assert 0<row['upperBoundMs']<2000
        drawable=next(d for d in row['step']['renderSnapshot']['payload']['drawables'] if d['objectId']=='static:mesh-816')
        color=[35,161,231] if row['value'] else [231,184,93]
        assert all(abs(a-b/255)<1e-10 for a,b in zip(drawable['tint'],color)) and drawable['tint'][3]==1
    assert len(audits)==1
    ledger=r['ledger']['report'];clock=ledger['completionClock']
    assert r['ledger']['finalCount']==1 and ledger['status']==clock['status']=='COMPLETE' and ledger['omitted']==clock['omitted']==0
    assert ledger['afterTick']==5 and len(ledger['commits'])==len(clock['commits'])==5
    assert [v['tick'] for v in ledger['commits']]==[1,2,3,4,5] and [v['tick'] for v in clock['commits']]==[1,2,3,4,5]
    assert r['inputSummary']['budget']=='NOT_APPLICABLE'
validate(raw)
mutations={
    'wrong-pixel':lambda r:r['inputs'][0]['accepted']['rgb'].__setitem__(0,0),
    'wrong-value':lambda r:r['inputs'][0].update(value=0),
    'stale-ack':lambda r:r['inputs'][0]['ack'].update(tick=0),
    'duplicate-sequence':lambda r:r['inputs'][1]['ack'].update(inputSequence=1),
    'reversed-clock':lambda r:r['inputs'][0]['accepted'].update(completedAt=0),
    'missing-commit':lambda r:r['ledger']['report']['commits'].pop(),
    'wrong-dpi':lambda r:r['beforeGeometry'].update(dpi=1.5),
    'wrong-mode':lambda r:r.update(inputMode='continuous')}
for name,mutate in mutations.items():
    bad=copy.deepcopy(raw);mutate(bad)
    try:validate(bad)
    except AssertionError:pass
    else:raise AssertionError('negative accepted:'+name)
failed_path=root/'artifacts/engine-product/N08/input-composed-marker-prepared-GAvyuy/capture-1Fu4Or/result.json';failed=read(failed_path)
assert failed['status']=='FAIL' and failed['inputs']==[] and failed['warmupRuntime']==dict(tick=130,status='paused')
assert failed['failedRuntime']['hostScheduleOverload']==dict(version='engine-host-schedule/1',initialDebtNs=100719657,tick=130)
assert failed['cleanupExit']==dict(code=0,signal=None) and not failed.get('forcedCleanup')
stages_path=failed_path.parent/'cold-worker-analysis.json';stages=read(stages_path);assert len(stages['pairs'])==129 and len(stages['negativeControls'])==5
before=[p for p in stages['pairs'] if 100<=p['tick']<=120];after=[p for p in stages['pairs'] if 121<=p['tick']<=130]
windows=[]
for label,rows in [('100-120',before),('121-130',after)]:
    windows.append(dict(ticks=label,samples=len(rows),medianMs={k:statistics.median(p[k] for p in rows) for k in ['requestMs','projectionMs','poseCompletionMs','mainReplyMs','publishMs','permitMs']}))
paths=[__file__,raw_path,failed_path,stages_path,folder/'ready-workbench.png',raw['coldPixel']['png'],*{p['png'] for row in raw['inputs'] for p in row['attempts']}]
result=dict(identity='n08-input-composed-marker-analysis/1',status='FUNCTIONAL_COMPOSED_INPUT_VERIFIED_CONTINUOUS_WARMUP_FAILED',qualification='NOT_RUN',manualSamples=4,
    colors=[raw['coldPixel']['rgb'],raw['inputs'][0]['accepted']['rgb']],manualRetiredOwners=11,negativeControls=list(mutations),continuousInputSamples=0,
    warmupOverload=failed['failedRuntime']['hostScheduleOverload'],stageWindows=windows,
    scope='Manual values verified through ordinary SDK Tick and full composited PNG pixel decode with exact tint/ACK/commit identity. Manual timings do not qualify input latency. Continuous failure precedes600warmup and all120required input samples.',
    limits=['Stage windows differ in Tick and workload state, not a controlled implementation pair. Wall durations do not prove CPU or unique function attribution.',
            'No physical keyboard, OS scanout/photon, full-frame or performance qualification. Original first markergraypixel failure and adaptation failures retained separately.'],
    hashes={str(p):sha(p) for p in paths})
out=pathlib.Path(tempfile.mkdtemp(prefix='input-composed-analysis-',dir=root/'artifacts/engine-product/N08'))/'result.json'
out.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf8');print(json.dumps(dict(result=str(out),status=result['status'],stageWindows=windows,negativeControls=list(mutations)),ensure_ascii=True))
