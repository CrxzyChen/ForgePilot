"""Current co-located schedule: exact Tick joins, conservative waits and sampled CPU."""
from pathlib import Path
import bisect, collections, copy, hashlib, json, math, statistics, sys

read=lambda p:json.loads(Path(p).read_text(encoding='utf-8-sig'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
def stats(values):
    values=sorted(values)
    assert values and all(math.isfinite(v) for v in values)
    return dict(samples=len(values),mean=statistics.mean(values),p95=values[math.ceil(.95*len(values))-1],maximum=values[-1])

def validate(host,raw):
    assert host['identity']=='n08-session-main-wait-phases/1'
    assert host['pid']==raw['startup']['pid'] and host['clock']=='node:perf_hooks.performance.now'
    assert host['width']==6 and host['gcWidth']==5 and not host['forcedGc']
    assert not host['failures'] and host['overflow']==host['gcOverflow']==host['activeOwner']==0
    assert len(host['rows'])%6==len(host['gc'])%5==0
    assert len(host['rows'])<=host['capacity']*6 and len(host['gc'])<=host['gcCapacity']*5
    ledger=raw['ledger']['report']
    assert ledger['status']==ledger['completionClock']['status']=='COMPLETE'
    assert ledger['closed'] and ledger['omitted']==ledger['completionClock']['omitted']==0
    native={r['tick']:r['simulationMs'] for r in ledger['commits']}
    assert list(native)==list(range(1,ledger['afterTick']+1))
    clocks={r['tick']:int(r['completedAtNs']) for r in ledger['completionClock']['commits']}
    assert list(clocks)==list(native) and len(clocks)==len(ledger['completionClock']['commits'])
    assert all(b>=a for a,b in zip(clocks.values(),list(clocks.values())[1:]))
    groups=collections.defaultdict(dict);manual=[];last=-math.inf
    for i in range(0,len(host['rows']),6):
        t,kind,owner,epoch,permit,value=host['rows'][i:i+6]
        assert all(math.isfinite(v) for v in [t,kind,owner,epoch,permit,value]) and t>=last
        assert all(v==int(v) for v in [kind,owner,epoch,permit,value]);last=t
        if owner and epoch and permit:
            assert kind not in groups[owner,epoch,permit]
            groups[owner,epoch,permit][kind]=(t,value)
        else:
            assert owner==epoch==permit==0 and kind in [10,11,12,13,14,15,16,20,21]
            manual.append((t,kind,value))
    gc=[]
    for i in range(0,len(host['gc']),5):
        start,duration,kind,flags,observed=host['gc'][i:i+5]
        assert all(math.isfinite(v) for v in [start,duration,kind,flags,observed])
        assert duration>=0 and observed>=start+duration-.01
        if gc and start<=gc[-1][1]: gc[-1][1]=max(gc[-1][1],start+duration)
        else: gc.append([start,start+duration])
    ends=[b for a,b in gc]
    def overlap(a,b):
        assert b>=a
        total=0
        for x,y in gc[bisect.bisect_right(ends,a):]:
            if x>=b:break
            total+=max(0,min(y,b)-max(x,a))
        return total
    order=[1,10,11,12,20,21,13,14,15,16,2]
    names=['dispatch','prepareAndPost','priorPublication','nativeWorkerAndCallbackWait',
        'hostReceiptAdmission','promiseContinuation','accountingAndUi','summaryEmit','busyRelease','advanceUnwind']
    by_tick={}
    for key,g in groups.items():
        assert set(g)==set(order) and g[2][1]==1
        assert all(g[b][0]>=g[a][0] for a,b in zip(order,order[1:]))
        tick=g[10][1]+1
        assert tick in native and tick not in by_tick
        phases={name:g[b][0]-g[a][0] for name,a,b in zip(names,order,order[1:])}
        assert abs(sum(phases.values())-(g[2][0]-g[1][0]))<1e-7
        by_tick[tick]=dict(tick=tick,key=key,events=g,phases=phases,
            phaseGcMs={name:overlap(g[a][0],g[b][0]) for name,a,b in zip(names,order,order[1:])})
    assert set(by_tick)==set(range(2,ledger['afterTick']+1))
    warm=[]
    for tick in range(601,4201):
        row=by_tick[tick];prev=by_tick[tick-1]
        assert row['key'][:2]==prev['key'][:2] and row['key'][2]==prev['key'][2]+1
        # Previous native commit precedes its main response; next main request
        # has not yet been posted at event10. This whole interval is enclosed.
        a,b=prev['events'][20][0],row['events'][10][0]
        gap=(clocks[tick]-clocks[tick-1])/1e6;enclosed=b-a
        assert enclosed>=0 and gap-enclosed>=native[tick]-.05
        warm.append(dict(tick=tick,nativeGapMs=gap,simulationMs=native[tick],
            mainEnclosedMs=enclosed,mainEnclosedGcMs=overlap(a,b),
            residualIncludingPacingAndCurrentStepMs=gap-enclosed,
            phases=row['phases'],phaseGcMs=row['phaseGcMs']))
    assert host['profileState']=='COMPLETE'
    bounds=host['profileBounds']
    assert bounds['startBefore']<=bounds['startAfter']<=bounds['stopBefore']<=bounds['stopAfter']
    # Inspector enable/start are asynchronous. Preserve their measured cost;
    # do not assume they complete before the first request is posted.
    assert by_tick[601]['events'][10][0]<=bounds['startBefore']
    assert bounds['stopBefore']>=by_tick[4201]['events'][10][0]
    setup=[bounds['startBefore'],bounds['startAfter']]
    shutdown=[bounds['stopBefore'],bounds['stopAfter']]
    for row in warm:
        tick=row['tick']
        a,b=by_tick[tick-1]['events'][20][0],by_tick[tick]['events'][2][0]
        row['profilerTransitionOverlap']=any(max(a,x)<min(b,y) for x,y in [setup,shutdown])
    profile=host['profile'];nodes={n['id']:n for n in profile['nodes']}
    assert len(nodes)==len(profile['nodes'])<=50000
    assert len(profile['samples'])==len(profile['timeDeltas'])<=100000
    assert profile['endTime']>profile['startTime']
    assert all(n in nodes for n in profile['samples'])
    assert all(math.isfinite(v) and v>=0 for v in profile['timeDeltas'])
    assert sum(profile['timeDeltas'])<=profile['endTime']-profile['startTime']+1000
    parent={}
    for n in nodes.values():
        for child in n.get('children',[]):
            assert child in nodes and child not in parent
            parent[child]=n['id']
    weights=collections.defaultdict(float);inclusive=collections.defaultdict(float)
    for node,delta in zip(profile['samples'],profile['timeDeltas']):
        weights[node]+=delta/1000
        seen=set()
        while node:
            assert node not in seen;seen.add(node)
            inclusive[node]+=delta/1000;node=parent.get(node)
    def ranked(values):
        return [dict(sampledMs=v,node=k,**nodes[k]['callFrame'])
            for k,v in sorted(values.items(),key=lambda p:-p[1])[:40]]
    return dict(rows=warm,joinedTicks=len(by_tick),manualEvents=len(manual),
        gcEvents=len(host['gc'])//5,profile=dict(samples=len(profile['samples']),
        durationMs=(profile['endTime']-profile['startTime'])/1000,
        accountedSampleMs=sum(weights.values()),self=ranked(weights),inclusive=ranked(inclusive)))

raw_path=Path(sys.argv[1]).resolve();raw=read(raw_path)
host_path=raw_path.parent/'session-main-wait.json';host=read(host_path)
assert raw['status']=='PASS' and raw['measurement']['drawCallbacks']==4200
assert raw['exit']==dict(code=0,signal=None) and not raw.get('forcedCleanup')
census=read(raw_path.parent/'owned.json')
assert raw['retirement']==dict(checked=len(census),alive=[]) and len(raw['negativeControls'])==12
data=validate(host,raw)
negative=[]
for name,mutate in [
    ('wrong-main-pid',lambda h:h.__setitem__('pid',h['pid']+1)),
    ('row-overflow',lambda h:h.__setitem__('overflow',1)),
    ('active-owner',lambda h:h.__setitem__('activeOwner',1)),
    ('duplicate-phase',lambda h:h['rows'].extend(h['rows'][-6:])),
    ('wrong-tick',lambda h:h['rows'].__setitem__(next(i+5 for i in range(0,len(h['rows']),6) if h['rows'][i+1]==10 and h['rows'][i+2]>0),999999)),
    ('negative-gc-duration',lambda h:h['gc'].extend([0,-1,0,0,0])),
    ('missing-cpu-node',lambda h:h['profile']['samples'].__setitem__(0,-999)),
    ('negative-sample-duration',lambda h:h['profile']['timeDeltas'].__setitem__(0,-1)),
    ('unfinished-profile',lambda h:h.__setitem__('profileState','RUNNING')),
]:
    bad=copy.deepcopy(host);mutate(bad)
    try:validate(bad,raw)
    except (AssertionError,KeyError):negative.append(name)
    else:raise AssertionError('Accepted corrupt diagnostic: '+name)
rows=data['rows']
summary={k:stats([r[k] for r in rows]) for k in ['nativeGapMs','simulationMs','mainEnclosedMs','mainEnclosedGcMs','residualIncludingPacingAndCurrentStepMs']}
summary['phases']={k:stats([r['phases'][k] for r in rows]) for k in rows[0]['phases']}
summary['phaseGcTotalsMs']={k:sum(r['phaseGcMs'][k] for r in rows) for k in rows[0]['phaseGcMs']}
summary['profilerTransitionTicks']=[r['tick'] for r in rows if r['profilerTransitionOverlap']]
summary['profileStartBracketMs']=host['profileBounds']['startAfter']-host['profileBounds']['startBefore']
paths=[raw_path,host_path,raw_path.parent/'owned.json',Path(__file__).resolve(),
    Path('docs/development/contracts/N08-SESSION-MAIN-WAIT-PROFILE.json').resolve()]
record=dict(identity='n08-session-main-wait-analysis/1',status='VALIDATED_DIAGNOSTIC',qualification='NOT_RUN',
    summary=summary,profile=data['profile'],largest=sorted(rows,key=lambda r:-r['nativeGapMs'])[:20],
    joinedTicks=data['joinedTicks'],gcEvents=data['gcEvents'],rows=rows,negativeControls=negative,
    limitations=['Sampled main CPU is statistical wall-time attribution, including idle and GC; it is not native/Worker CPU or exact duration of a call.',
        'Profiler changes workload. This run is diagnostic, not a new uninstrumented performance qualification. All3600 intervals remain in statistics; profiler start/stop overlap is explicitly tagged, not blamed on production.',
        'Residual includes intentional pacing, native/Worker work and callback wait; not all overhead.',
        'Conservative enclosed interval uses previous main response entry to next chunk begin; no subtraction of different clock origins.'],
    hashes={str(p):sha(p) for p in paths})
target=raw_path.parent/'session-main-wait-analysis.json'
target.write_text(json.dumps(record,ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps(dict(result=str(target),summary=summary,profile=data['profile'],negativeControls=negative),ensure_ascii=False))
