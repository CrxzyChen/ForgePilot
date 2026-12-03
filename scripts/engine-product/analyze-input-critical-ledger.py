"""Correlate measured input RPCs with committed native tick durations."""
from pathlib import Path
import copy,hashlib,json,math,statistics,sys
folder=Path(sys.argv[1]).resolve();root=Path.cwd()
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8-sig'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
raw=read(folder/'result.json');ledger=read(folder/'ledger.json')['report']
host=read(folder/'input-critical-host-analysis.json')
rpc=read(folder/'input-worker-stages-analysis.json')
critical=read(folder/'input-critical-path-analysis.json')
gate=read(folder/'input-publication-gate-analysis.json')
for p,h in gate['hashes'].items():assert sha(p)==h,p

def validate(l):
    assert l['version']=='studio-native-commit-ledger/1' and l['status']=='COMPLETE'
    assert l['failure'] is None and l['closed'] and l['omitted']==0
    assert l['session']==raw['finalRuntime']['sessionId'] and l['revision']==raw['finalRuntime']['executionRevision']
    commits=l['commits']
    assert [c['tick']for c in commits]==list(range(l['beforeTick']+1,l['afterTick']+1))
    assert all(isinstance(c['simulationMs'],(float,int))and math.isfinite(c['simulationMs'])and c['simulationMs']>=0 for c in commits)
    by={c['tick']:c['simulationMs']for c in commits};result=[]
    for item,w in zip(raw['inputs'],rpc['cohort']):
        assert item['index']==w['index'] and item['ack']['tick']==w['tick']
        tick=w['tick']+1;native=w['durationsMs']['native:native-request->native-returned']
        simulation=by[tick];assert native>=simulation
        result.append(dict(index=w['index'],committedTick=tick,simulationWallMs=simulation,
                           nativeRequestWallMs=native,nativeRequestNonTickRemainderMs=native-simulation))
    assert len(result)==120
    return result
rows=validate(ledger);negative=[]
for name,mutation in [
    ('missing-commit',lambda l:l['commits'].pop()),
    ('wrong-tick',lambda l:l['commits'][0].__setitem__('tick',999)),
    ('wrong-session',lambda l:l.__setitem__('session','wrong')),
    ('wrong-revision',lambda l:l.__setitem__('revision','wrong')),
    ('negative-duration',lambda l:l['commits'][0].__setitem__('simulationMs',-1)),
    ('nonfinite-duration',lambda l:l['commits'][0].__setitem__('simulationMs',math.nan)),
    ('failed-ledger',lambda l:l.__setitem__('failure','NATIVE_TICK_FAILED')),
    ('truncated-ledger',lambda l:l.__setitem__('omitted',1)),
]:
    broken=copy.deepcopy(ledger);mutation(broken)
    try:validate(broken)
    except(AssertionError,KeyError):negative.append(name)
    else:raise AssertionError(name)
def stats(values):
    v=sorted(values);return dict(n=len(v),mean=statistics.mean(v),p50=v[math.ceil(len(v)*.5)-1],
                                 p95=v[math.ceil(len(v)*.95)-1],maximum=v[-1])
def summarize(indices):
    return {k:stats(rows[i][k]for i in indices)for k in ['simulationWallMs','nativeRequestWallMs','nativeRequestNonTickRemainderMs']}
indices=[r['index']for r in critical['rows']]
browser={}
for key in critical['rows'][0]['phases']['invocationToApplied']['browserWall']['exclusiveMs']:
    browser[key]=stats(r['phases']['invocationToApplied']['browserWall']['exclusiveMs'][key]for r in critical['rows'])
files=[folder/name for name in ['result.json','ledger.json','input-critical-host-analysis.json','input-worker-stages-analysis.json',
                               'input-critical-path-analysis.json','input-publication-gate-analysis.json']]
files += [Path(__file__),root/'studio/runtime-host/native-commit-ledger.ts',root/'crates/engine-runtime/src/native_session/timing.rs',
          root/'studio/runtime-host/native-host-scheduler.ts',root/'studio/workspace/runtime-control-service.ts']
report=dict(identity='n08-input-critical-ledger/1',status='IDENTITY_BOUND_NATIVE_TICK_AND_REQUEST_DURATIONS',
            qualification='NOT_RUN',productionChanged=False,all120=summarize(range(120)),rendererSubset=summarize(indices),
            rows=rows,browserInvocationToApplied=browser,negativeControls=negative,
            limitations=['Tick duration is native elapsed wall time, not CPU time. The remainder includes command/response processing, pipe waiting and JS parsing; it is not all native execution.',
                        'Native completion clock is session-relative and is never subtracted from host or renderer timestamps.',
                        'Host queue duration contains wait for an authoritative scheduler permit and any delivery/busy delay; current probes cannot separately measure these causes. Early input-triggered ticks would change the schedule and are not an admissible shortcut.',
                        'GC and deserialization values are same-window renderer wall intersections, not delays assigned to every input or causes of native RPC time.',
                        'No performance candidate was justified or adopted by this attribution. Ordinary performance and new human flicker acceptance remain unmeasured.'],
            hashes={str(p.resolve()):sha(p)for p in files})
out=folder/'input-critical-ledger-analysis.json'
with out.open('x',encoding='utf-8')as f:json.dump(report,f,indent=2);f.write('\n')
print(json.dumps(dict(path=str(out),all120=report['all120'],rendererSubset=report['rendererSubset'],browser=browser,negativeControls=len(negative))))
