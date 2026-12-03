"""Close each actual input timeline; keep the failed absolute budget explicit."""
import hashlib,json,math,statistics
from collections import Counter
from pathlib import Path
root=Path.cwd();base=root/'artifacts/engine-product/N08'
paths=[base/'input-capture-page-prepared-3KSXiM/capture-XIH2y7/result.json',base/'input-capture-page-prepared-GbSoZS/capture-Ovfy9k/result.json']
arms=[]
for path in paths:
    raw=json.loads(path.read_text(encoding='utf-8'));assert raw['status']=='PASS'
    assert raw['sourcePreserved'] and raw['exit']==dict(code=0,signal=None) and raw['retirement']==dict(checked=11,alive=[])
    rows=raw['inputs'];assert len(rows)==120
    phases={'dispatchToAck':[],'ackToPublicationObserved':[],'publicationToPixelDecoded':[],'fullUpperBound':[]}
    for i,r in enumerate(rows):
        assert r['index']==i and r['value']==int(i%2==0)
        points=[r['startedAt'],r['ackedAt'],r['publicationGate']['readyAt'],r['accepted']['completedAt']]
        assert all(math.isfinite(v) for v in points) and points==sorted(points)
        assert abs(points[-1]-points[0]-r['upperBoundMs'])<1e-7
        for key,v in zip(list(phases)[:3],[b-a for a,b in zip(points,points[1:])]):phases[key].append(v)
        phases['fullUpperBound'].append(r['upperBoundMs'])
    stats={k:dict(mean=statistics.mean(v),p95=sorted(v)[113],maximum=max(v)) for k,v in phases.items()}
    assert raw['inputSummary']['p95UpperBoundMs']==stats['fullUpperBound']['p95']
    arms.append(dict(path=str(path),phasesMs=stats,events=dict(Counter(e['event'] for e in raw['poseLead']['events'])),lifetime=raw['poseLeadAfterStop']))
assert arms[0]['phasesMs']['fullUpperBound']['p95']<=100<arms[1]['phasesMs']['fullUpperBound']['p95']
assert arms[1]['events']['cancel']>0 and arms[1]['lifetime']==dict(active=0,maxActive=1,errors=0)
result=dict(identity='n08-pose-lead-task-input-failure/1',decision='REJECT_ABSOLUTE_INPUT_BUDGET_STOP_ABBA_AFTER_B1',
    arms=arms,remainingArms='B2_AND_A2_NOT_RUN_AFTER_ABSOLUTE_FAILURE',ordinaryAdopted=False,qualification='NOT_RUN',
    scope='Closed external observation intervals only; publication observation and capturePage/decode include tool, scheduling, driver and compositor time. Not GPU self-time or physical latency.',
    hashes={str(p):hashlib.sha256(p.read_bytes()).hexdigest() for p in paths+[Path(__file__)]})
(base/'pose-lead-task-input-failure.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps(dict(result=str(base/'pose-lead-task-input-failure.json'),decision=result['decision'],arms=arms),indent=2))
