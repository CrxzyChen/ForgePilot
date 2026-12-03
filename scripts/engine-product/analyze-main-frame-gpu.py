"""Associate four nonblocking GPU intervals with actual completed viewport draws."""
from pathlib import Path
import copy,hashlib,json,math,statistics,sys
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8-sig'))
stages=['clear-shadow','main-setup','main-draw','overlay-composite']
def stats(v):
    v=sorted(v);return dict(n=len(v),meanMs=statistics.mean(v),p50Ms=statistics.median(v),p95Ms=v[math.ceil(len(v)*.95)-1],maxMs=max(v))
def analyze(raw,probe):
    assert raw['status']=='PASS'and raw['exit']==dict(code=0,signal=None)and not raw.get('forcedCleanup')
    census=raw['runningProcesses']['processes'];assert all(p['status']=='MEASURED'for p in census)
    owners={(p['pid'],p['birth'])for p in census};assert len(owners)==len(census)and raw['retirement']==dict(checked=len(owners),alive=[])
    assert probe['version']=='n08-main-frame-gpu/1'and probe['status']=='COMPLETE'and not probe['errors']
    assert probe['limit']==probe['frames']==len(probe['rows'])==128 and probe['created']==probe['deleted']==512 and probe['live']==0
    ids=set();drawids=set();rows=[];lasttick=-1
    for r in probe['rows']:
        assert r['id']not in ids and r['id']==len(ids)+1;ids.add(r['id'])
        assert isinstance(r['tick'],int)and r['tick']>=lasttick;lasttick=r['tick']
        assert [p['stage']for p in r['stages']]==stages
        assert isinstance(r['pendingPolls'],int)and r['pendingPolls']>=0
        prior=-1;gpu={}
        for p in r['stages']:
            values=[p[k]for k in ['beginMs','endMs','nanoseconds','resultAtMs']]
            assert all(isinstance(v,(int,float))and math.isfinite(v)and v>=0 for v in values)
            assert prior<=p['beginMs']<=p['endMs']<=p['resultAtMs'];prior=p['endMs'];gpu[p['stage']]=p['nanoseconds']/1e6
        begin=r['stages'][0]['beginMs'];end=r['stages'][-1]['endMs']
        assert end<=r['fenceAtMs']<=r['readyAtMs']and all(math.isfinite(r[k])for k in ['fenceAtMs','readyAtMs'])
        matches=[f for f in raw['draws']['frames']if f['tick']==r['tick']and f['drawStartMs']<=begin<=end<=f['drawEndMs']]
        assert len(matches)==1 and matches[0]['drawId']not in drawids;drawids.add(matches[0]['drawId'])
        rows.append(dict(id=r['id'],tick=r['tick'],drawId=matches[0]['drawId'],gpuMs=gpu,totalGpuMs=sum(gpu.values()),cpuSubmissionSpanMs=end-begin,
                         observedFenceReadyMs=r['readyAtMs']-r['fenceAtMs'],pendingPolls=r['pendingPolls']))
    total=sum(r['totalGpuMs']for r in rows)
    return dict(status='ALL128_MAIN_FRAMES_FOUR_GPU_INTERVALS_MATCH_ACTUAL_DRAWS',qualification='NOT_RUN',frames=128,intervals=512,rows=rows,
                gpuStages={name:stats(r['gpuMs'][name]for r in rows)for name in stages},
                gpuStageTotalShare={name:sum(r['gpuMs'][name]for r in rows)/total for name in stages}if total else None,
                totalGpu=stats(r['totalGpuMs']for r in rows),cpuSubmissionSpan=stats(r['cpuSubmissionSpanMs']for r in rows),
                observedFenceReady=stats(r['observedFenceReadyMs']for r in rows),normalRetirements=len(owners),
                limitations=['Sequential GPU command timer intervals, including possible GPU idle between commands; not hardwareunit utilization.','Same-frame observedfence readiness includes polling cadence and all earlier queuework; GPUtotal mustnotbesubtracted toinventdriverqueue duration.','Deformation/preparation before drawready,2Dcanvas/browserraster/OSpresentation not covered; not fullframe/inputqualification.','Bounded diagnostic instrumentation; no pairedordinary speedup claim.'])
if __name__=='__main__':
    folder=Path(sys.argv[1]).resolve().parent;raw=read(folder/'result.json');probe=read(folder/'main-frame-gpu.json');r=analyze(raw,probe);controls=[]
    for name in ['missing-stage','duplicate-frame','negative-gpu','reported-error','reversed-clock','unknown-stage','leaked-query','foreign-tick']:
        p=copy.deepcopy(probe)
        if name=='missing-stage':p['rows'][0]['stages'].pop()
        if name=='duplicate-frame':p['rows'][1]['id']=p['rows'][0]['id']
        if name=='negative-gpu':p['rows'][0]['stages'][0]['nanoseconds']=-1
        if name=='reported-error':p['errors'].append('INJECTED_DISJOINT')
        if name=='reversed-clock':p['rows'][0]['readyAtMs']=p['rows'][0]['fenceAtMs']-1
        if name=='unknown-stage':p['rows'][0]['stages'][0]['stage']='unknown'
        if name=='leaked-query':p['deleted']-=1
        if name=='foreign-tick':p['rows'][0]['tick']+=100000
        try:analyze(raw,p)
        except AssertionError:controls.append(name)
        else:raise AssertionError(name)
    r['negativeControls']=controls
    paths=[folder/'result.json',folder/'main-frame-gpu.json',Path(__file__).resolve(),Path('docs/development/contracts/N08-MAIN-FRAME-GPU.json').resolve()]
    r['hashes']={str(p):hashlib.sha256(p.read_bytes()).hexdigest()for p in paths}
    out=folder/'main-frame-gpu-analysis.json';out.write_text(json.dumps(r,indent=2)+'\n',encoding='utf-8')
    print(json.dumps({k:v for k,v in r.items()if k not in ['rows','hashes']}))
