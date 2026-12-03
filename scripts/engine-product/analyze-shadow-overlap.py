"""Check actual overlap work and full ordinary-window throughput before adoption."""
import copy
import hashlib
import json
import math
import sys
from pathlib import Path

ROOT=Path.cwd()
BASE=ROOT/'artifacts/engine-product/N08'
def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8-sig'))
def sha(path):
    with Path(path).open('rb') as f:
        return hashlib.file_digest(f,'sha256').hexdigest()

def window(raw, mode):
    assert raw['status']=='PASS' and raw['sourcePreserved']
    assert raw['exit']==dict(code=0,signal=None) and raw['retirement']==dict(checked=11,alive=[])
    assert len(raw['negativeControls'])==len(set(raw['negativeControls']))==12
    assert raw['draws']['failedDraws']==0 and len(raw['draws']['frames'])==4200
    assert not raw['rendererBefore']['worker'] and not raw['workerAfterStop']
    assert raw['rendererBefore']['attributes']['preserveDrawingBuffer'] and not raw['rendererBefore']['attributes']['desynchronized']
    profile=raw['measurement']['profile']
    assert profile['objects']==1198 and profile['rendererBackend']=='direct' and profile['shadowPreparation']==mode
    work=raw['shadowOverlap']
    assert work['identity']=='n08-shadow-overlap-observation/1' and not work['active']
    assert work['errors']==work['animatedRows']==0
    assert all(isinstance(work[k],int) and work[k]>=0 for k in ['hooks','staticRows','reusedRows','casters'])
    assert math.isfinite(work['cpuMs']) and work['cpuMs']>=0
    if mode=='during-animation-wait/1':
        assert work['hooks']>100 and 0<work['staticRows']<=work['hooks']*4096
        assert work['reusedRows']>0 and 0<=work['staticRows']-work['reusedRows']<=4096
        assert work['casters']>0 and work['cpuMs']>0
    else:
        assert all(work[k]==0 for k in ['hooks','staticRows','reusedRows','casters','cpuMs'])
    frames=raw['draws']['frames']; times=[f['drawStartMs'] for f in frames]
    assert all(math.isfinite(t) for t in times) and all(a<b for a,b in zip(times,times[1:]))
    seconds=(times[-1]-times[599])/1000
    fresh=sum(not f['reusedPixels'] for f in frames[600:])
    return dict(seconds=seconds,successfulCallbacksPerSecond=3600/seconds,freshPictures=fresh,
        freshPicturesPerSecond=fresh/seconds,work=work,
        meanOverlapCpuMs=work['cpuMs']/work['hooks'] if work['hooks'] else 0,
        unconsumedStaticRowsAtCapture=work['staticRows']-work['reusedRows'],
        nativeHz=raw['measurement']['commitWindow']['commitsPerSecond'])

def analyze(a,b):
    left,right=window(a,'after-animation/1'),window(b,'during-animation-wait/1')
    profiles=[{k:v for k,v in r['measurement']['profile'].items() if k!='shadowPreparation'} for r in [a,b]]
    assert profiles[0]==profiles[1]
    gain=right['successfulCallbacksPerSecond']/left['successfulCallbacksPerSecond']-1
    fresh_gain=right['freshPicturesPerSecond']/left['freshPicturesPerSecond']-1
    return dict(windows=[left,right],relativeGain=gain,freshRelativeGain=fresh_gain,requiredGain=.05,
        decision='ELIGIBLE_FOR_INPUT_ABBA' if gain>=.05 and fresh_gain>=0 else 'REJECT_ORDINARY_BENEFIT',qualification='NOT_RUN')

if __name__=='__main__':
    paths=[Path(p).resolve() for p in sys.argv[1:3]];assert len(paths)==2
    a,b=map(read,paths);result=analyze(a,b);negatives=[]
    for name,mutate in [
        ('no-overlap',lambda r:r['shadowOverlap'].update(hooks=0)),
        ('animation-cached-before-validation',lambda r:r['shadowOverlap'].update(animatedRows=1)),
        ('missing-reuse',lambda r:r['shadowOverlap'].update(reusedRows=0)),
        ('duplicate-reuse',lambda r:r['shadowOverlap'].update(reusedRows=r['shadowOverlap']['staticRows']+1)),
        ('incomplete-hook',lambda r:r['shadowOverlap'].update(active=True)),
        ('observer-error',lambda r:r['shadowOverlap'].update(errors=1)),
        ('missing-frame',lambda r:r['draws']['frames'].pop()),
        ('retained-process',lambda r:r['retirement']['alive'].append(1)),
        ('missing-original-negative',lambda r:r['negativeControls'].pop()),
        ('unsafe-context',lambda r:r['rendererBefore']['attributes'].update(desynchronized=True)),
    ]:
        damaged=copy.deepcopy(b);mutate(damaged)
        try:analyze(a,damaged)
        except AssertionError:negatives.append(name)
        else:raise AssertionError('CORRUPTION_ACCEPTED:'+name)
    result.update(identity='n08-shadow-overlap-analysis/1',negativeControls=negatives,
        bindings={str(p):sha(p) for p in paths+[Path(__file__),ROOT/'docs/development/contracts/N08-SHADOW-OVERLAP.json']})
    output=BASE/'shadow-overlap-analysis.json';output.write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps(dict(result=str(output),**result),indent=2))
