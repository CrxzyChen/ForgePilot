"""Close all four actual input timelines and retain the final control budget failure."""
import hashlib,json,math,statistics
from collections import Counter
from pathlib import Path
root=Path.cwd();base=root/'artifacts/engine-product/N08'
paths=[Path(json.loads((base/f'pose-dependency-input-{arm}.log').read_text(encoding='utf-8-sig').splitlines()[-1])['raw']) for arm in ['A1','B1','B2','A2']]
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
    arms.append(dict(path=str(path),phasesMs=stats,events=dict(Counter(e['event'] for e in raw['poseLead']['events'])),changedInputConsumed=sum(e['consumed'] and e['changedInput'] for e in raw['poseLead']['events'] if e['event']=='dependency'),lifetime=raw['poseLeadAfterStop']))
reference=statistics.mean(arms[i]['phasesMs']['fullUpperBound']['p95'] for i in [0,3])
for i in [1,2]:
    assert arms[i]['phasesMs']['fullUpperBound']['p95']<=100 and arms[i]['phasesMs']['fullUpperBound']['p95']<=reference+5
    assert arms[i]['changedInputConsumed']>0 and arms[i]['lifetime']==dict(active=0,maxActive=1,errors=0)
result=dict(identity='n08-pose-dependency-input-abba/1',decision='PASS_CANDIDATE_INPUT_ABBA_REQUIRES_ORDINARY_AND_LIFECYCLE',
    arms=arms,referenceP95=reference,controlAbsoluteBudgets=[arms[i]['phasesMs']['fullUpperBound']['p95']<=100 for i in [0,3]],order=['A1','B1','B2','A2'],ordinaryAdopted=False,qualification='NOT_RUN',
    scope='Closed external observation intervals only; publication observation and capturePage/decode include tool, scheduling, driver and compositor time. Not GPU self-time or physical latency.',
    hashes={str(p):hashlib.sha256(p.read_bytes()).hexdigest() for p in paths+[Path(__file__)]})
(base/'pose-dependency-input-analysis.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps(dict(result=str(base/'pose-dependency-input-analysis.json'),decision=result['decision'],arms=arms),indent=2))
