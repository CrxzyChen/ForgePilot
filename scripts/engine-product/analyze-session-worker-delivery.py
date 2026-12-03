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
    assert host['identity']=='n08-session-worker-delivery-phases/1'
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
    assert host['cpuProfiler'] is False and host['deliveryWidth']==3 and host['deliveryOverflow']==0
    assert len(host['deliveries'])%3==0 and len(host['deliveries'])<=host['deliveryCapacity']*3
    deliveries={}
    for i in range(0,len(host['deliveries']),3):
        tick,posted,received=host['deliveries'][i:i+3]
        assert all(math.isfinite(v) for v in [tick,posted,received]) and tick==int(tick)
        assert tick in native and tick not in deliveries and posted<=received
        if tick in by_tick:
            events=by_tick[tick]['events']
            assert events[10][0]<=posted<=received
            assert events[20][0]<=received<=events[21][0]
        deliveries[tick]=(posted,received)
    assert set(deliveries)==set(native)
    for row in warm:
        tick=row['tick'];a,b=deliveries[tick];x,y=deliveries[tick-1]
        row.update(workerDeliveryMs=b-a,workerDeliveryGcMs=overlap(a,b),
            previousDeliveryMs=y-x,previousDeliveryGcMs=overlap(x,y))
    return dict(rows=warm,joinedTicks=len(by_tick),manualEvents=len(manual),gcEvents=len(host['gc'])//5,
        delivery=dict(samples=len(deliveries),clock='Equal PID and performance.timeOrigin checked at observation',cpuProfiler=False))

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
    ('duplicate-delivery',lambda h:h['deliveries'].extend(h['deliveries'][-3:])),
    ('future-posted-time',lambda h:h['deliveries'].__setitem__(1,h['deliveries'][2]+1)),
    ('clock-failure',lambda h:h['failures'].append('WORKER_DELIVERY_CLOCK_IDENTITY')),
]:
    bad=copy.deepcopy(host);mutate(bad)
    try:validate(bad,raw)
    except (AssertionError,KeyError):negative.append(name)
    else:raise AssertionError('Accepted corrupt diagnostic: '+name)
rows=data['rows']
summary={k:stats([r[k] for r in rows]) for k in ['nativeGapMs','simulationMs','mainEnclosedMs','mainEnclosedGcMs','residualIncludingPacingAndCurrentStepMs','workerDeliveryMs','workerDeliveryGcMs','previousDeliveryMs','previousDeliveryGcMs']}
summary['phases']={k:stats([r['phases'][k] for r in rows]) for k in rows[0]['phases']}
summary['phaseGcTotalsMs']={k:sum(r['phaseGcMs'][k] for r in rows) for k in rows[0]['phaseGcMs']}
summary['over25msWithPreviousDeliveryOver10ms']=sum(r['nativeGapMs']>25 and r['previousDeliveryMs']>10 for r in rows)
summary['over25msCount']=sum(r['nativeGapMs']>25 for r in rows)
paths=[raw_path,host_path,raw_path.parent/'owned.json',Path(__file__).resolve(),
    Path('docs/development/contracts/N08-SESSION-WORKER-DELIVERY-WAIT.json').resolve()]
record=dict(identity='n08-session-worker-delivery-analysis/1',status='VALIDATED_DIAGNOSTIC',qualification='NOT_RUN',
    summary=summary,delivery=data['delivery'],largest=sorted(rows,key=lambda r:-r['nativeGapMs'])[:20],
    joinedTicks=data['joinedTicks'],gcEvents=data['gcEvents'],rows=rows,negativeControls=negative,
    limitations=['Pre-post to main decode includes Worker serialization, cross-thread delivery and main queue time; not pure main task queue.',
        'GC overlap is measured on the same verified process clock, but cannot prove all GC duration was exclusive blocking.',
        'No CPU profiler. This is a diagnostic observation run, not full60Hz or input qualification.',
        'Residual includes intentional pacing, native/Worker work and callback wait; not all overhead.',
        'Conservative enclosed interval uses previous main response entry to next chunk begin; no subtraction of different clock origins.'],
    hashes={str(p):sha(p) for p in paths})
target=raw_path.parent/'session-worker-delivery-analysis.json'
target.write_text(json.dumps(record,ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps(dict(result=str(target),summary=summary,delivery=data['delivery'],negativeControls=negative),ensure_ascii=False))
