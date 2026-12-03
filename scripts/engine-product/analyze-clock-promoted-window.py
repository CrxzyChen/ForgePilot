"""Separate authoritative cadence, callback CPU and newly submitted Tick images."""
from pathlib import Path
import json,hashlib,statistics,math,sys,copy
path=Path(sys.argv[1]).resolve()
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
raw=read(path)
def stats(values):
    assert values and all(math.isfinite(x)and x>=0 for x in values)
    values=sorted(values)
    return dict(samples=len(values),mean=statistics.mean(values),p50=statistics.median(values),
                p95=values[math.ceil(.95*len(values))-1],maximum=values[-1])
def analyze(r):
    assert r['status']=='PASS'and not r.get('forcedCleanup')
    assert len(r['negativeControls'])==12
    assert r['retirement']==dict(checked=13,alive=[])
    assert r['exit']==dict(code=0,signal=None)
    assert r['rendererHardware']['attributes']['preserveDrawingBuffer']
    assert not r['rendererHardware']['attributes']['desynchronized']
    draw=r['draws'];frames=draw['frames']
    assert draw['status']=='CAPTURED'and len(frames)==4200
    assert draw['failedDraws']==0 and not draw.get('failure')
    assert [f['ordinal']for f in frames]==list(range(1,4201))
    for a,b in zip(frames,frames[1:]):
        assert a['drawStartMs']<=a['drawEndMs']<=b['drawStartMs']<=b['drawEndMs']
        assert a['tick']<=b['tick']<=b['committedThrough']
    selected=frames[600:]
    elapsed=selected[-1]['drawEndMs']-frames[599]['drawEndMs']
    assert elapsed>0
    changed=[f for i,f in enumerate(selected,600)if f['tick']>frames[i-1]['tick']]
    assert len(changed)>1
    clock=r['ledger']['report']['completionClock']['commits']
    assert [c['tick']for c in clock]==list(range(1,len(clock)+1))
    times={c['tick']:int(c['completedAtNs'])for c in clock}
    assert 600 in times and 4200 in times
    gaps=[(times[i]-times[i-1])/1e6 for i in range(601,4201)]
    assert all(g>=0 for g in gaps)
    rate=3600e9/(times[4200]-times[600])
    assert abs(rate-r['measurement']['commitWindow']['commitsPerSecond'])<1e-9
    return dict(nativeCommitsPerSecond=rate,nativeCommitGapsMs=stats(gaps),
        simulationMs=stats([c['simulationMs']for c in r['ledger']['report']['commits'][600:4200]]),
        callbackCpuMs=stats([f['drawEndMs']-f['drawStartMs']for f in selected]),
        callbackElapsedMs=elapsed,callbacksPerSecond=3600e3/elapsed,
        submittedNewTickImages=len(changed),newTickImageSubmissionsPerSecond=len(changed)*1e3/elapsed,
        newTickImageSubmissionGapsMs=stats([b['drawEndMs']-a['drawEndMs']for a,b in zip(changed,changed[1:])]),
        reusedPixelCallbacks=sum(f['reusedPixels']for f in selected),
        repeatedTickCallbacks=len(selected)-len(changed),pendingAttempts=draw['pending'])
summary=analyze(raw);negative=[]
for name,edit in [
    ('short-window',lambda r:r['draws']['frames'].pop()),
    ('backwards-draw-clock',lambda r:r['draws']['frames'][700].__setitem__('drawEndMs',0)),
    ('backwards-tick',lambda r:r['draws']['frames'][700].__setitem__('tick',0)),
    ('false-commit-rate',lambda r:r['measurement']['commitWindow'].__setitem__('commitsPerSecond',999)),
    ('missing-native-tick',lambda r:r['ledger']['report']['completionClock']['commits'].pop(700)),
    ('unsafe-composition',lambda r:r['rendererHardware']['attributes'].__setitem__('desynchronized',True)),
    ('unretired-process',lambda r:r['retirement']['alive'].append(1)),
]:
    bad=copy.deepcopy(raw);edit(bad)
    try:analyze(bad)
    except AssertionError:negative.append(name)
    else:raise AssertionError(name)
result=dict(identity='n08-clock-promoted-window-analysis/1',status='SUSTAINED_CALLBACK_AND_COMMIT_WINDOW_VALIDATED',
    qualification='NOT_RUN',summary=summary,negativeControls=negative,originalNegativeControls=raw['negativeControls'],
    hardware=raw['rendererHardware'],limits=[
        'Commit completion intervals and renderer intervals are measured in their own clocks; no absolute cross-clock subtraction.',
        'New Tick image means draw callback submission reporting a newer authoritative Tick. It is not GPU completion, compositor presentation or scanout.',
        'No one-frame-per-Tick assumption. Repeated callbacks, coalesced Ticks and pending attempts remain separate.',
        'Callback observation includes geometry checks. One mixed fixture window is not three repetitions/all presets, full-frame/GPU or long-term qualification.',
    ],hashes={str(p):sha(p)for p in [path,Path(__file__).resolve()]})
out=path.parent/'clock-promoted-window-analysis.json'
with out.open('x',encoding='utf-8')as f:json.dump(result,f,indent=2)
print(json.dumps(dict(path=str(out),summary=summary,negativeControls=negative)))
