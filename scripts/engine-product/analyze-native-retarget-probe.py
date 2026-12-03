"""Paired diagnostic only; explicit wall times and signed differences."""
from pathlib import Path
import copy,hashlib,json,math,statistics,sys
def analyze(r):
    assert r['status']=='PASS' and r['qualification']=='NOT_RUN' and r['productionChanged'] is False
    d=r['data'];assert (d['samples'],d['actors'],d['comparisons'],d['hits'],d['misses'])==(120,32,7680,3720,120)
    assert d['phaseNames']==['sourceValidation','retarget','ik']
    rows=d['rows'];assert [x['tick'] for x in rows]==list(range(120))
    for x in rows:
        for key in ['baselineMs','candidateMs']:
            assert len(x[key])==3 and all(math.isfinite(v) and v>=0 for v in x[key])
    means={key:[statistics.mean(x[key][i] for x in rows) for i in range(3)] for key in ['baselineMs','candidateMs']}
    before=sum(means['baselineMs']);after=sum(means['candidateMs']);assert before>0
    return dict(meanPer32ActorsMs=means,totalMeanMs=dict(baseline=before,candidate=after),savedMeanMs=before-after,savedFraction=(before-after)/before,
        orderHalves=[dict(baselineFirst=bool(n==0),savedMeanMs=statistics.mean(sum(x['baselineMs'])-sum(x['candidateMs']) for x in rows if x['tick']%2==n)) for n in [0,1]],
        decision='JUSTIFIES_ORDINARY_PATH_CANDIDATE' if (before-after)/before>=0.15 else 'DO_NOT_PROMOTE')
path=Path(sys.argv[1]).resolve();r=json.loads(path.read_text());summary=analyze(r);controls=[]
def reject(name,fn):
    test=copy.deepcopy(r);fn(test['data'])
    try:analyze(test)
    except AssertionError:controls.append(dict(name=name,status='REJECTED'))
    else:raise AssertionError('NEGATIVE_ACCEPTED:'+name)
reject('missing-row',lambda d:d['rows'].pop())
reject('duplicate-tick',lambda d:d['rows'][0].update(tick=1))
reject('negative-duration',lambda d:d['rows'][0]['baselineMs'].__setitem__(0,-1))
reject('nonfinite-duration',lambda d:d['rows'][0]['candidateMs'].__setitem__(1,float('nan')))
reject('wrong-hit-count',lambda d:d.update(hits=3840))
result=dict(identity='n08-native-retarget-probe-analysis/1',status='PASS',qualification='NOT_RUN',productionChanged=False,summary=summary,negativeControls=controls,
    limits=['Synthetic120x32 actor microprobe using ordinary admitted resource profiles; not recorded game state or real input timing','32actor aggregate per synthetic Tick; cannot subtract these means from the ordinary native trace cohort','Experimental one-entry exact-key reuse, independent IK each actor,7680 original result comparisons; not production cache acceptance','No user window, GPU, publication settings or production executable changed'],
    hashes={str(p):hashlib.sha256(p.read_bytes()).hexdigest() for p in [path,Path(__file__).resolve()]})
out=path.with_name('analysis.json');out.write_text(json.dumps(result,indent=2),encoding='utf-8');print(json.dumps(dict(path=str(out),**summary)))
