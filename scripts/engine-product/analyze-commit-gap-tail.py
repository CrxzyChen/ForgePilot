"""Consecutive commit gaps and causally enclosed main-thread work, not clock-origin guesses."""
from pathlib import Path
import copy, hashlib, json, math, statistics, sys

root=Path.cwd()
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8-sig'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
helper_path=root/'scripts/engine-product/analyze-host-wait-phases.py'
source=helper_path.read_text(encoding='utf-8')
marker='\nraw_path = Path(sys.argv[1]).absolute()'
assert source.count(marker)==1
# Reuse the prior strict owner/permit/Tick/phase/GC validation, without running
# its old command-line capture or selecting historical work as the scheduler.
helpers={}
exec(compile(source.split(marker)[0],str(helper_path),'exec'),helpers)
validate=helpers['validate']
stats=helpers['stats']

def analyze(raw,host):
    assert raw['status']=='PASS' and raw['measurement']['drawCallbacks']==4200
    assert raw['exit']==dict(code=0,signal=None) and raw['retirement']==dict(checked=13,alive=[])
    assert len(raw['negativeControls'])==12
    ledger=raw['ledger']['report']
    validated=validate(host,ledger,raw['startup']['pid'])
    by_tick={r['tick']:r for r in validated['rows']}
    clocks={r['tick']:int(r['completedAtNs']) for r in ledger['completionClock']['commits']}
    simulation={r['tick']:r['simulationMs'] for r in ledger['commits']}
    phases={}
    for i in range(0,len(host['rows']),6):
        t,kind,owner,epoch,permit,value=host['rows'][i:i+6]
        if owner and epoch and permit:
            row=phases.setdefault((owner,epoch,permit),{})
            assert kind not in row
            row[int(kind)]=t
    def gc_overlap(a,b):
        assert b>=a
        return sum(max(0,min(b,y)-max(a,x)) for x,y in validated['gcIntervals'])
    rows=[]
    for tick in range(601,4201):
        prev,current=by_tick[tick-1],by_tick[tick]
        assert (prev['owner'],prev['epoch'])==(current['owner'],current['epoch'])
        assert current['permit']==prev['permit']+1
        p=phases[prev['owner'],prev['epoch'],prev['permit']]
        c=phases[current['owner'],current['epoch'],current['permit']]
        # Mark 10 is BEFORE preparing and posting the next RPC. Mark 11 is
        # AFTER postMessage returns and may be delayed by preemption, so it is
        # deliberately not used as the upper bound of the enclosed interval.
        boundaries=[p[13],p[2],p[5],c[1],c[10]]
        assert all(b>=a for a,b in zip(boundaries,boundaries[1:]))
        names=['priorReceiptAccounting','priorCompleteQueue','completeWriteToNextPermit','nextPermitToChunk']
        pieces={name:b-a for name,a,b in zip(names,boundaries,boundaries[1:])}
        overlap={name:gc_overlap(a,b) for name,a,b in zip(names,boundaries,boundaries[1:])}
        gap=(clocks[tick]-clocks[tick-1])/1e6
        contained=boundaries[-1]-boundaries[0]
        residual=gap-contained
        # Different clock ORIGINS never enter a subtraction. Only wall durations
        # with the established millisecond units are compared (50us tolerance).
        assert contained>=0 and residual>=simulation[tick]-.05
        assert abs(sum(pieces.values())-contained)<1e-7
        assert abs(sum(overlap.values())-gc_overlap(boundaries[0],boundaries[-1]))<1e-7
        rows.append(dict(tick=tick,nativeGapMs=gap,nativeStepMs=simulation[tick],
            nativeOutsideCurrentStepMs=gap-simulation[tick],
            stepDurationChangeMs=simulation[tick]-simulation[tick-1],
            inferredStartSpacingMs=gap-simulation[tick]+simulation[tick-1],
            mainContainedMs=contained,mainContainedGcMs=sum(overlap.values()),
            residualIncludingCurrentStepMs=residual,phases=pieces,phaseGcOverlapMs=overlap,
            priorRpcMs=prev['rpcSpanMs'],currentRpcMs=current['rpcSpanMs'],
            priorRpcGcOverlapMs=prev['phaseGcOverlapMs']['receiptAwait'],
            currentRpcGcOverlapMs=current['phaseGcOverlapMs']['receiptAwait']))
    assert len(rows)==3600
    return rows,validated

raw_path=Path(sys.argv[1]).resolve()
raw=read(raw_path);host_path=raw_path.parent/'host-wait-phases.json';host=read(host_path)
rows,validated=analyze(raw,host)
negative=[]
for name,mutate in [
    ('wrong-main-pid',lambda h:h.__setitem__('pid',h['pid']+1)),
    ('row-overflow',lambda h:h.__setitem__('overflow',1)),
    ('active-owner',lambda h:h.__setitem__('activeOwner',1)),
    ('duplicate-phase',lambda h:h['rows'].extend(h['rows'][-6:])),
    ('wrong-tick',lambda h:h['rows'].__setitem__(next(i+5 for i in range(0,len(h['rows']),6) if h['rows'][i+1]==10 and h['rows'][i+2]>0),999999)),
    ('negative-gc-duration',lambda h:h['gc'].extend([0,-1,0,0,0])),
]:
    candidate=copy.deepcopy(host);mutate(candidate)
    try:analyze(raw,candidate)
    except (AssertionError,KeyError):negative.append(name)
    else:raise AssertionError('Accepted corrupt trace: '+name)

def summarize(group):
    result={name:stats([r[name] for r in group]) for name in [
        'nativeGapMs','nativeStepMs','nativeOutsideCurrentStepMs','stepDurationChangeMs',
        'inferredStartSpacingMs','mainContainedMs','mainContainedGcMs','residualIncludingCurrentStepMs']}
    result['phases']={name:stats([r['phases'][name] for r in group]) for name in group[0]['phases']}
    result['gcPhaseOverlapTotalsMs']={name:sum(r['phaseGcOverlapMs'][name] for r in group) for name in group[0]['phases']}
    return result

tail=sorted(rows,key=lambda r:(-r['nativeGapMs'],r['tick']))[:180]
over25=[r for r in rows if r['nativeGapMs']>25]
summary=dict(warm=summarize(rows),longestFivePercent=summarize(tail),over25msCount=len(over25),
    over25ms=(summarize(over25) if over25 else None),
    over25WithContainedGcOver10ms=sum(r['mainContainedGcMs']>10 for r in over25),
    joinedPermits=len(validated['rows']),gcEvents=validated['gcEvents'])
contract=root/'docs/development/contracts/N08-COMMIT-GAP-TAIL.json'
record=dict(identity='n08-commit-gap-tail-analysis/1',status='VALIDATED_DIAGNOSTIC',qualification='NOT_RUN',
    source=str(raw_path),sourceSha256=sha(raw_path),summary=summary,largest=tail[:20],rows=rows,
    negativeControls=negative,
    conservativeBoundary='Previous main receipt resolution -> next chunk begin (event10), strictly before posting the next native request. Event11 is after posting and is NOT used as a guaranteed enclosed endpoint.',
    limitations=[
        'Native gap minus current step includes intended pacing and prior pose/receipt work, not pure overhead or OS scheduling time.',
        'Inferred start spacing includes the unmeasured separation between elapsed sampling and completion-clock sampling; it is not a directly observed native start timestamp.',
        'Main GC intersections are temporal overlap; GC during intended idle need not cause a delayed permit. No renderer/Worker GC claim.',
        'Residual includes prior native-to-main reply delivery and next request preparation/Worker/native work; it is not assigned to a driver.',
        'This instrumented fixed window does not qualify complete frame/GPU/presentation, physical input, or 60-minute stability.',
    ],hashes={str(p.resolve()):sha(p) for p in [raw_path,host_path,Path(__file__),helper_path,contract]})
out=raw_path.parent/'commit-gap-tail-analysis.json'
with out.open('x',encoding='utf-8') as f:json.dump(record,f,indent=2)
print(json.dumps(dict(result=str(out),summary=summary,largest=tail[:6],negativeControls=negative)))
