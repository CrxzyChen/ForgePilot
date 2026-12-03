"""Attribute pending outcomes without labeling asynchronous waits as GPU time."""
from pathlib import Path
from collections import Counter
import json,hashlib,sys,copy,bisect,statistics,math
path=Path(sys.argv[1]).resolve()
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
raw=read(path);probe=read(path.parent/'pending-reasons.json')
assert probe==raw['pendingReasons']
kinds={'draw.previous-pending','draw.transaction-pending','draw.ready','draw.retained',
       'prepare.previous-pending','prepare.transaction-pending','prepare.transaction-ready','prepare.already-ready'}
def analyze(r):
    assert r['status']=='PASS'and len(r['negativeControls'])==12
    assert r['exit']==dict(code=0,signal=None)and not r.get('forcedCleanup')
    assert r['retirement']==dict(checked=13,alive=[])
    assert 600<=r['reasonStart']['frames']<4200
    p=r['pendingReasons'];assert p['version']=='n08-presentation-pending-reasons/1'
    assert not p['active']and p['overflow']==0 and 0<len(p['rows'])<=32768
    rows=p['rows']
    for i,row in enumerate(rows):
        assert len(row)==4 and row[0]in kinds
        assert all(isinstance(row[j],int)and row[j]>=0 for j in [1,2])
        assert math.isfinite(row[3])and row[3]>=0
        if i:assert rows[i-1][3]<=row[3]
    frames=r['draws']['frames'];assert len(frames)==4200
    ends=[f['drawEndMs']for f in frames]
    matched=[];excluded=[]
    for row in rows:
        if row[0]not in ['draw.ready','draw.retained']:continue
        index=bisect.bisect_left(ends,row[3])
        if index==len(frames):excluded.append(row);continue
        frame=frames[index]
        assert frame['drawStartMs']<=row[3]<=frame['drawEndMs']
        assert frame['tick']==row[1]and frame['reusedPixels']==(row[0]=='draw.retained')
        assert frame['ordinal']>r['reasonStart']['frames']
        matched.append((index,row))
    assert len(matched)>3000
    indices=[i for i,row in matched]
    assert indices==list(range(indices[0],4200))
    first=frames[indices[0]]['drawStartMs'];last=frames[-1]['drawEndMs']
    cohort=[row for row in rows if first<=row[3]<=last]
    counts=Counter(row[0]for row in cohort)
    assert counts['draw.ready']+counts['draw.retained']==len(matched)
    draw_pending=counts['draw.previous-pending']+counts['draw.transaction-pending']
    prep_pending=counts['prepare.previous-pending']+counts['prepare.transaction-pending']
    assert draw_pending>0 and prep_pending>0
    # Owner-local elapsed time since the last completed draw callback; includes
    # scheduling, browser execution, command queues and GPU work.
    waits={}
    for kind in ['draw.previous-pending','draw.transaction-pending','prepare.previous-pending','prepare.transaction-pending','prepare.transaction-ready']:
        values=[]
        for row in cohort:
            if row[0]!=kind:continue
            i=bisect.bisect_right(ends,row[3])-1
            if i>=0:values.append(row[3]-ends[i])
        if values:
            values.sort();waits[kind]=dict(samples=len(values),mean=statistics.mean(values),p95=values[math.ceil(.95*len(values))-1])
    return dict(firstCallback=indices[0]+1,lastCallback=4200,matchedCallbacks=len(matched),
        excludedTerminalDraws=len(excluded),cohortRows=len(cohort),counts=dict(counts),
        drawPendingSharePreviousFrame=counts['draw.previous-pending']/draw_pending,
        preparationPendingSharePreviousFrame=counts['prepare.previous-pending']/prep_pending,
        elapsedSincePreviousCallbackMs=waits,cohortDurationMs=last-first)
summary=analyze(raw);negative=[]
for name,edit in [
    ('overflow',lambda r:r['pendingReasons'].__setitem__('overflow',1)),
    ('unknown-outcome',lambda r:r['pendingReasons']['rows'][0].__setitem__(0,'unknown')),
    ('nonfinite-time',lambda r:r['pendingReasons']['rows'][0].__setitem__(3,float('nan'))),
    ('incorrect-draw-tick',lambda r:next(row for row in r['pendingReasons']['rows']if row[0]=='draw.ready').__setitem__(1,0)),
    ('missing-draw-outcome',lambda r:r['pendingReasons']['rows'].remove([row for row in r['pendingReasons']['rows']if row[0]=='draw.ready'][100])),
    ('capture-before-warmup',lambda r:r['reasonStart'].__setitem__('frames',0)),
    ('unretired-process',lambda r:r['retirement']['alive'].append(1)),
]:
    bad=copy.deepcopy(raw);edit(bad)
    try:analyze(bad)
    except AssertionError:negative.append(name)
    else:raise AssertionError(name)
result=dict(identity='n08-presentation-pending-reasons-analysis/1',status='POSTWARM_PENDING_BRANCHES_CORRELATED_WITH_DRAW_CALLBACKS',
    qualification='NOT_RUN',summary=summary,negativeControls=negative,originalNegativeControls=raw['negativeControls'],
    limits=['Scalar branch counts, not CPU/GPU occupancy. Elapsed since previous callback includes all asynchronous work and scheduling.',
            'Preparation never crosses draw-ready barrier; diagnostic retains original polls, two-task allowance and 0/4ms delays.',
            'Original callbacks and native commits retained. This instrumented window does not qualify full frame, GPU/compositor or input latency.'],
    hashes={str(p):sha(p)for p in [path,path.parent/'pending-reasons.json',Path(__file__).resolve()]})
out=path.parent/'pending-reasons-analysis.json'
with out.open('x',encoding='utf-8')as f:json.dump(result,f,indent=2)
print(json.dumps(dict(path=str(out),summary=summary,negativeControls=negative)))
