"""Join completed costs only to unique first20 target Ticks; retain omissions."""
import copy,hashlib,json,math,statistics,sys
from pathlib import Path
def read(p):return json.loads(Path(p).read_text(encoding='utf-8-sig'))
def stats(v):
    v=sorted(v);return dict(samples=len(v),meanMs=statistics.mean(v),p95Ms=v[math.ceil(.95*len(v))-1],maxMs=v[-1]) if v else None
def analyze(raw,costs,instances):
    assert raw['status']=='PASS' and len(raw['inputs'])==120
    assert raw['targetPreparationCosts']['inputs']==20 and raw['targetPreparationCosts']['rows']==len(costs) and 0<len(costs)<=128
    for r in costs:
        assert isinstance(r['tick'],int) and r['tick']>=0
        assert all(math.isfinite(v) and v>=0 for g in ['phases','subcosts','work'] for v in r[g].values())
        assert math.isfinite(r['elapsedMs']) and r['elapsedMs']>=0 and abs(sum(r['phases'].values())-r['elapsedMs'])<.001
    assert all(a['tick']<=b['tick'] for a,b in zip(costs,costs[1:]))
    rows=[];unmatched=[];matched_costs=[]
    scalar=raw['presentationInputTrace']['rows']
    for i in range(20):
        ack=raw['inputs'][i]['ack'];assert ack['inputSequence']==i+1
        commits=[e for e in scalar if e[0]==9 and e[4]==i+1];assert len(commits)==1;commit=commits[0]
        assert commit[3]>ack['tick'] and commit[1]>=raw['inputRendererTimes'][i]['started']
        pubs=[e for e in scalar if e[0]==14 and e[1]>=commit[1] and e[3]>=commit[3]];assert pubs;pub=pubs[0]
        frames=[f for f in instances['frames'] if f['tick']==pub[3] and commit[1]<=f['publishedAt']<=pub[1]];assert len(frames)==1
        candidates=[(j,r)for j,r in enumerate(costs)if r['tick']==pub[3] and not r['work'].get('retained_picture')]
        if len(candidates)!=1:
            unmatched.append(dict(index=i,tick=pub[3],reason='absent-from-bounded-ring' if not candidates else 'ambiguous-completed-tick',candidates=len(candidates)));continue
        j,cost=candidates[0];assert j not in matched_costs;matched_costs.append(j)
        frame=frames[0]
        rows.append(dict(index=i,sequence=i+1,tick=pub[3],costIndex=j,instance=frame['id'],elapsedMs=cost['elapsedMs'],phases=cost['phases'],subcosts=cost['subcosts'],work=cost['work']))
    assert rows and len(rows)+len(unmatched)==20
    summary={g:{k:stats([r[g].get(k,0)for r in rows])for k in sorted({k for r in rows for k in r[g]})}for g in ['phases','subcosts']}
    return dict(targetInputs=20,matched=len(rows),unmatched=unmatched,unusedCostRows=[i for i in range(len(costs))if i not in matched_costs],elapsed=stats([r['elapsedMs']for r in rows]),summary=summary,rows=rows)
if __name__=='__main__':
    folder=Path(sys.argv[1]).resolve();raw=read(folder/'result.json');costpath=Path(raw['targetPreparationCosts']['path']);costs=read(costpath);instances=read(folder/'presentation-instances-analysis.json');result=analyze(raw,costs,instances);controls=[]
    for name,change in [
      ('negative-phase',lambda r,c,f:c[0]['phases'].__setitem__('bad',-1)),
      ('false-conservation',lambda r,c,f:c[0].__setitem__('elapsedMs',c[0]['elapsedMs']+1)),
      ('invalid-tick',lambda r,c,f:c[0].__setitem__('tick',-1)),
      ('false-count',lambda r,c,f:r['targetPreparationCosts'].__setitem__('rows',0)),
      ('wrong-input-sequence',lambda r,c,f:r['inputs'][0]['ack'].__setitem__('inputSequence',999)),
      ('missing-commit',lambda r,c,f:r['presentationInputTrace'].__setitem__('rows',[e for e in r['presentationInputTrace']['rows']if e[0]!=9])),
      ('wrong-frame-tick',lambda r,c,f:[x.__setitem__('tick',-1)for x in f['frames']])]:
        r,c,f=copy.deepcopy(raw),copy.deepcopy(costs),copy.deepcopy(instances);change(r,c,f)
        try:analyze(r,c,f)
        except (AssertionError,KeyError):controls.append(dict(name=name,status='REJECTED'))
        else:raise AssertionError(name)
    paths=[folder/'result.json',costpath,folder/'presentation-instances-analysis.json',Path(__file__).resolve(),Path('docs/development/contracts/N08-TARGET-PREPARATION-COSTS.json').resolve()]
    record=dict(identity='n08-target-preparation-costs-analysis/1',status='UNIQUE_TARGET_TICKS_WITH_EXPLICIT_UNMATCHED',qualification='NOT_RUN',productionChanged=False,**result,negativeControls=controls,
      limitations=['Completed target preparation only; canceled work and unmatched ticks remain outside this cost cohort.','Wall-time spans include driver/native/GC/preemption and observer overhead. No exact CPU claim.','Subcosts overlap phases and one another; never sum them into total latency.','No browser or sampling profiler active. Full120 pixel gate is separate from first20 matched costs.'],hashes={str(p):hashlib.sha256(p.read_bytes()).hexdigest()for p in paths})
    out=folder/'target-preparation-analysis.json'
    with out.open('x',encoding='utf-8')as f:json.dump(record,f,indent=2)
    print(json.dumps({k:v for k,v in record.items()if k not in ['rows','hashes']}))
