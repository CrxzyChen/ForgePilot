"""Account actual publication cycles with the same candidate cohort throughout."""
import copy
import hashlib
import json
import pathlib
import statistics
import sys
from math import ceil

def stats(v):
    v=sorted(v)
    return None if not v else dict(samples=len(v),p50=statistics.median(v),p95=v[ceil(len(v)*.95)-1],maximum=v[-1])

def analyze(d):
    rows=d['candidates']
    assert len(rows)==d['completeCandidates'] and len(rows)>1
    cycles=[]
    seen=set()
    for i,c in enumerate(rows):
        assert abs(sum(c['phases'].values())-c['candidateToReadyMs'])<1e-6
        assert abs(c['candidateToReadyMs']-(c['ready']-c['start']))<1e-6
        key=(c['sequence'],c['tick']);repeated=key in seen;seen.add(key)
        if i==0:
            continue
        previous=rows[i-1]['publication']
        assert previous<=c['start']<=c['ready']<=c['complete']<=c['publication']
        assert c['readyToRafMs'] is not None and c['rafDrawAfterReadyMs'] is not None
        phases=dict(previousPublicationToCandidateMs=c['start']-previous,candidatePreparationMs=c['candidateToReadyMs'],readyToRafMs=c['readyToRafMs'],rafDrawAfterReadyMs=c['rafDrawAfterReadyMs'],completeToPublicationMs=c['publication']-c['complete'])
        interval=c['publication']-previous
        assert abs(sum(phases.values())-interval)<1e-6
        cycles.append(dict(id=c['id'],tick=c['tick'],sequence=c['sequence'],animationFences=c['fences'],repeatedSnapshot=repeated,intervalMs=interval,phases=phases,preparationPhases=c['phases'],unknownExposure=c['unknownExposure']))
    def group(selected):
        return dict(count=len(selected),intervalMs=stats([r['intervalMs'] for r in selected]),phaseMeans={k:statistics.mean(r['phases'][k] for r in selected) for k in selected[0]['phases']} if selected else None)
    tail=sorted(cycles,key=lambda r:r['intervalMs'])[-6:]
    return dict(cycles=cycles,all=group(cycles),withAnimationFence=group([c for c in cycles if c['animationFences']]),withoutAnimationFence=group([c for c in cycles if not c['animationFences']]),repeatedSnapshot=group([c for c in cycles if c['repeatedSnapshot']]),slowestSix=tail,slowestSixMeans=group(tail),slowestSixPreparationMeans={k:statistics.mean(r['preparationPhases'][k] for r in tail) for k in tail[0]['preparationPhases']})

if __name__=='__main__':
    path=pathlib.Path(sys.argv[1]).resolve();d=json.loads(path.read_text(encoding='utf8'));r=analyze(d);controls=[]
    for name,change in [
        ('wrong-preparation-sum',lambda x:x['candidates'][1]['phases'].__setitem__('preSubmitMs',9999)),
        ('wrong-raf-partition',lambda x:x['candidates'][1].__setitem__('readyToRafMs',9999)),
        ('overlapping-candidate',lambda x:x['candidates'][1].__setitem__('start',0)),
        ('missing-candidate',lambda x:x['candidates'].pop()),
    ]:
        bad=copy.deepcopy(d);change(bad)
        try:analyze(bad)
        except (AssertionError,KeyError):controls.append(name)
        else:raise AssertionError(name)
    record=dict(identity='n08-current-fence-cycle-cohorts/1',status='EXACT_SAME_CYCLE_PARTITION_VALIDATED',qualification='NOT_RUN',negativeControls=controls,limits=['Diagnostic publication markers, not OS scanout.','No animation fence does not establish an output-cache hit: there may be no requested GPU output.','Groups are observed cohorts, not randomized causal arms. Repeated snapshot identities are distinct non-overlapping candidates.'],**r,hashes={str(p):hashlib.sha256(p.read_bytes()).hexdigest() for p in [path,pathlib.Path(__file__).resolve()]})
    out=path.parent/'current-fence-cycle-cohorts.json';assert not out.exists();out.write_text(json.dumps(record,indent=2)+'\n',encoding='utf8');print(json.dumps({k:v for k,v in record.items() if k not in ['cycles','slowestSix','hashes']}))
