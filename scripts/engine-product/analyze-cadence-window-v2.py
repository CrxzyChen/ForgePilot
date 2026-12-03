"""Exact callback identity plus unioned browser wall spans; never CPU attribution."""
from pathlib import Path
import collections,copy,hashlib,json,math,statistics,sys
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8-sig'))
def sha(p):
    with Path(p).open('rb')as f:return hashlib.file_digest(f,'sha256').hexdigest()
def stats(xs):
    xs=sorted(xs)
    return dict(n=len(xs),mean=statistics.mean(xs),p50=statistics.median(xs),p95=xs[math.ceil(len(xs)*.95)-1],maximum=xs[-1])if xs else dict(n=0)
def union(rows):
    result=[]
    for a,b in sorted(rows):
        assert math.isfinite(a)and math.isfinite(b)and a<=b
        if a==b:continue
        if result and a<=result[-1][1]:result[-1]=(result[-1][0],max(b,result[-1][1]))
        else:result.append((a,b))
    return result
def length(rows):return sum(b-a for a,b in union(rows))
def clip(rows,a,b):return union((max(a,l),min(b,h))for l,h in rows if h>a and l<b)
def analyze(raw,seal,trace):
    census=raw['runningProcesses']['processes'];assert all(p['status']=='MEASURED'for p in census)
    identities={(p['pid'],p['birth'])for p in census};assert len(identities)==len(census)and identities
    assert raw['status']=='PASS'and raw['retirement']==dict(checked=len(identities),alive=[])and raw['exit']==dict(code=0,signal=None)and not raw.get('forcedCleanup')
    assert seal['status']=='SEALED'and not seal['dataLossOccurred']and 0<seal['bytes']<=33554432
    scalar=seal['scalar'];assert scalar['status']=='CAPTURED'and scalar['frames']==256 and scalar['overflow']==0 and scalar['capacity']==16384
    rows=scalar['rows'];assert 0<len(rows)<=16384 and all(len(r)==5 for r in rows)
    assert all(math.isfinite(r[1])and r[2]>0 for r in rows)and all(a[1]<=b[1]for a,b in zip(rows,rows[1:]))
    marks=[e for e in trace['traceEvents']if e.get('name','').startswith('n08-cadence-')]
    assert len(marks)==2 and {e['name']for e in marks}=={'n08-cadence-start','n08-cadence-end'}
    marks.sort(key=lambda e:e['ts']);renderer=(marks[0]['pid'],marks[0]['tid'])
    assert all((e['pid'],e['tid'])==renderer and e['cat']=='blink.user_timing'and e['ph']=='I'for e in marks)
    names=[e['args']['name']for e in trace['traceEvents']if e.get('name')=='thread_name'and(e['pid'],e['tid'])==renderer]
    assert names==['CrRendererMain']
    offsets=[]
    for e,m in zip(marks,scalar['marks']):
        assert e['name']==m['name']and abs(e['args']['data']['startTime']-m['at'])<1e-5
        assert json.loads(e['args']['data']['detail'])==dict(frames=m['frames'])
        offsets.append(e['ts']-m['at']*1000)
    assert max(offsets)-min(offsets)<=2
    offset=statistics.mean(offsets);lo,hi=marks[0]['ts'],marks[1]['ts'];assert lo<hi and scalar['marks'][1]['frames']==256
    spans=[];encoding=collections.Counter()
    for e in trace['traceEvents']:
        if(e.get('pid'),e.get('tid'))!=renderer:continue
        if e.get('ph')=='X':
            assert math.isfinite(e['ts'])and math.isfinite(e['dur'])and e['dur']>=0
            if e['ts']<hi and e['ts']+e['dur']>lo:spans.append(e)
        elif lo<=e.get('ts',-1)<=hi:encoding[e['ph']]+=1
    assert spans
    groups={name:[]for name in ['gc','message','script','styleLayoutPaint','otherObserved']}
    script={'FunctionCall','RunMicrotasks','EvaluateScript','EvaluateModule'}
    rendering={'UpdateLayoutTree','Layout','PrePaint','Paint','Layerize','UpdateLayerTree'}
    message_names=collections.Counter()
    for e in spans:
        name=e['name'];low=name.lower()
        if name in {'MinorGC','MajorGC'}or name.startswith('V8.GC'):group='gc'
        elif 'deserialize'in low or 'dispatchmessage'in low or 'messageport::onmessage'in low:
            group='message';message_names[name]+=1
        elif name in script:group='script'
        elif name in rendering:group='styleLayoutPaint'
        else:group='otherObserved'
        groups[group].append((e['ts'],e['ts']+e['dur']))
    groups={k:union(v)for k,v in groups.items()}
    def partition(a,b):
        assert a<=b
        covered=[];result={}
        for name,v in groups.items():
            merged=union(covered+clip(v,a,b));result[name+'Ms']=(length(merged)-length(covered))/1000;covered=merged
        result['uncoveredMs']=((b-a)-length(covered))/1000
        assert abs(sum(result.values())-(b-a)/1000)<1e-7 and all(v>=-1e-8 for v in result.values())
        return result
    byid=collections.defaultdict(list)
    for row in rows:byid[row[2]].append(row)
    def pair(kind):
        result=[];excluded=collections.Counter()
        for id,events in byid.items():
            starts=[r for r in events if r[0]==kind+'-start'];ends=[r for r in events if r[0]==kind+'-end']
            if not starts and not ends:continue
            assert len(starts)<=1 and len(ends)<=1
            if not starts or not ends:excluded['boundaryIncomplete']+=1;continue
            a,b=starts[0][1],ends[0][1];assert a<=b
            queued=[r for r in events if r[0]==kind+'-queue'];assert len(queued)<=1
            q=queued[0]if queued else None
            if q:assert q[1]<=a
            result.append(dict(id=id,start=a,end=b,costMs=b-a,queued=q[1]if q else None,delay=q[3]if q else None,queueMs=a-q[1]if q else None,
                               queuePartition=partition(q[1]*1000+offset,a*1000+offset)if q else None))
        return sorted(result,key=lambda r:r['start']),dict(excluded)
    rafs,rafexcluded=pair('raf');tasks,taskexcluded=pair('task')
    assert len(rafs)==256 and not rafexcluded
    draws=[]
    for id,events in byid.items():
        starts=[r for r in events if r[0]=='draw-begin'];ends=[r for r in events if r[0]in ['draw-success','draw-pending','draw-failed']]
        if not starts and not ends:continue
        assert len(starts)==len(ends)==1
        a,b=starts[0],ends[0];assert a[1]<=b[1]and b[0]!='draw-failed'
        owners=[r for r in rafs if r['start']<=a[1]<=b[1]<=r['end']]
        assert len(owners)==1
        draws.append(dict(id=id,start=a[1],end=b[1],tick=b[3],result=b[0],reuse=b[4],raf=owners[0]['id']))
    draws.sort(key=lambda r:r['start']);assert draws
    counts=collections.Counter(r['raf']for r in draws);assert all(v==1 for v in counts.values())
    success=[d for d in draws if d['result']=='draw-success'];assert len(success)>1
    gaps=[]
    for a,b in zip(success,success[1:]):
        mid=[r for r in rafs if a['start']<r['start']<b['start']and r['id']!=b['raf']]
        pending=[d for d in draws if a['start']<d['start']<b['start']and d['result']=='draw-pending']
        gap=b['start']-a['start'];gaps.append(dict(gapMs=gap,betweenDrawMs=b['start']-a['end'],pendingRAFs=len(pending),otherRAFs=len(mid)-len(pending),tickDelta=b['tick']-a['tick'],partition=partition(a['end']*1000+offset,b['start']*1000+offset)))
    def bracket(before,after):
        result=[]
        for id,events in byid.items():
            active=None
            for e in events:
                if e[0]==before:assert active is None;active=e[1]
                elif e[0]==after:
                    assert active is not None and active<=e[1];result.append(e[1]-active);active=None
            assert active is None
        return stats(result)
    long=[g for g in gaps if g['gapMs']>25]
    totals=lambda values:{k:sum(v[k]for v in values)for k in next(iter(values),{})}
    return dict(status='EXACT256RAF_WALL_SPAN_DIAGNOSTIC',qualification='NOT_RUN',windowMs=(hi-lo)/1000,renderer=renderer,markSpreadUs=max(offsets)-min(offsets),
        rafs=rafs,tasks=tasks,taskExcluded=taskexcluded,draws=draws,gaps=gaps,
        summary=dict(rafCadenceMs=stats(b['start']-a['start']for a,b in zip(rafs,rafs[1:])),rafCostMs=stats(r['costMs']for r in rafs),
          drawResults=dict(collections.Counter(d['result']for d in draws)),successfulDrawGapMs=stats(g['gapMs']for g in gaps),
          longGaps=len(long),longGapsWithPendingRAF=sum(g['pendingRAFs']>0 for g in long),longGapsWithoutPendingRAF=sum(g['pendingRAFs']==0 for g in long),
          allBetweenDrawPartitionMs=totals([g['partition']for g in gaps]),longBetweenDrawPartitionMs=totals([g['partition']for g in long]),
          task0QueueMs=stats(r['queueMs']for r in tasks if r['delay']==0 and r['queueMs']is not None),task4QueueMs=stats(r['queueMs']for r in tasks if r['delay']==4 and r['queueMs']is not None),
          task0QueuePartitionMs=totals([r['queuePartition']for r in tasks if r['delay']==0 and r['queuePartition']is not None]),
          fencePollWallMs=bracket('fence-poll-begin','fence-poll-end'),fenceGetErrorWallMs=bracket('fence-error-begin','fence-error-end'),
          mainBackpressureEvents=sum(r[0]=='backpressure'for r in rows)),
        browser=dict(wholeWindow=partition(lo,hi),spanNames=dict(collections.Counter(e['name']for e in spans)),messageNames=dict(message_names),nonXEncoding=dict(encoding)),
        limitations=['Bounded diagnostic with passive observer overhead; no ordinary/input/physicaldisplay qualification.','GC/message only as observed trace spans; nested priorityGC,message,script,rendering,other,uncovered. Missing/B-E events not inferred.','Queue windows may overlap; totals across queues are not unique CPU time. Between successfuldraw intervals are disjoint.','Temporal overlap is not proof of unique blocker; fence wallcalls include browser service/driver waits, not hardwareGPUduration.'])
if __name__=='__main__':
    folder=Path(sys.argv[1]).resolve().parent;raw=read(folder/'result.json');seal=read(folder/'cadence-browser-result.json');trace=read(folder/'cadence-browser-trace.json')
    result=analyze(raw,seal,trace);controls=[]
    for name in ['missingmark','offsetdrift','negativebrowserduration','reversedscalartime','missingRAFend','badframecount','overflow','foreignthread','badretirementcensus']:
        s=copy.deepcopy(seal);t=copy.deepcopy(trace);r=copy.deepcopy(raw)
        if name=='missingmark':t['traceEvents']=[e for e in t['traceEvents']if e.get('name')!='n08-cadence-end']
        if name=='offsetdrift':next(e for e in t['traceEvents']if e.get('name')=='n08-cadence-end')['ts']+=1000
        if name=='negativebrowserduration':next(e for e in t['traceEvents']if e.get('ph')=='X'and(e.get('pid'),e.get('tid'))==tuple(result['renderer']))['dur']=-1
        if name=='reversedscalartime':s['scalar']['rows'][1][1]=s['scalar']['rows'][0][1]-1
        if name=='missingRAFend':s['scalar']['rows'].remove(next(e for e in s['scalar']['rows']if e[0]=='raf-end'))
        if name=='badframecount':s['scalar']['frames']=255
        if name=='overflow':s['scalar']['overflow']=1
        if name=='foreignthread':next(e for e in t['traceEvents']if e.get('name')=='n08-cadence-end')['tid']+=1
        if name=='badretirementcensus':r['retirement']['checked']-=1
        try:analyze(r,s,t)
        except AssertionError:controls.append(name)
        else:raise AssertionError('negative control accepted: '+name)
    result['negativeControls']=controls
    paths=[folder/n for n in ['result.json','cadence-browser-result.json','cadence-browser-trace.json','cadence-browser-config.json']]+[Path(__file__).resolve(),Path('docs/development/contracts/N08-CADENCE-BROWSER-WINDOW.json').resolve()]
    result['hashes']={str(p):sha(p)for p in paths}
    output=folder/'cadence-analysis.json';output.write_text(json.dumps(result,indent=2)+'\n',encoding='utf-8')
    print(json.dumps(dict(path=str(output),summary=result['summary'],browser=result['browser'],negativeControls=controls)))
