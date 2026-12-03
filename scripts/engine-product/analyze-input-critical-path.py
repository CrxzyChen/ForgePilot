"""Same-input, same-renderer critical phases; keep host observation separately."""
from pathlib import Path
import collections,copy,hashlib,importlib.util,json,math,statistics,sys
folder=Path(sys.argv[1]).resolve();root=Path.cwd()
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8-sig'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
hashes={}
def bound(p):
    p=Path(p).resolve();hashes[str(p)]=sha(p);return read(p)
raw=bound(folder/'result.json');seal=bound(folder/'cadence-browser-result.json');trace=bound(folder/'cadence-browser-trace.json')
browser=bound(folder/'layout-invalidation-scopes-analysis.json')
pixels=bound(folder/'input-latency-analysis.json');publication=bound(folder/'input-publication-gate-analysis.json')
for report in [browser,pixels,publication]:
    for p,h in report['hashes'].items():assert sha(p)==h,p;hashes[p]=h
assert pixels['status']=='COLLECTION_VALIDATED' and len(pixels['negativeControls'])==5
assert publication['status']=='FULL120_METADATA_ADMISSION_AND_REAL_PIXELS_VERIFIED' and len(publication['negativeControls'])==8
helper=Path(next(p for p in browser['hashes']if p.endswith('analyze-native-cache-task-scopes.py')))
spec=importlib.util.spec_from_file_location('critical_cache',helper);cache=importlib.util.module_from_spec(spec);spec.loader.exec_module(cache)
parent=cache.calls.parent
def validate(r,s,required=()):
    assert r['status']=='PASS' and len(r['inputs'])==len(r['inputRendererTimes'])==120
    census=r['runningProcesses']['processes'];identities={(p['pid'],p['birth'])for p in census}
    assert len(identities)==len(census)>=13 and all(p['status']=='MEASURED'for p in census)
    assert r['retirement']==dict(checked=len(identities),alive=[]) and r['exit']==dict(code=0,signal=None)
    scalar=s['scalar'];assert scalar['status']=='CAPTURED' and scalar['frames']==64 and scalar['overflow']==0
    rows=scalar['rows'];assert all(len(x)==5 and math.isfinite(x[1])for x in rows)
    assert all(a[1]<=b[1]for a,b in zip(rows,rows[1:]))
    marks=sorted([e for e in trace['traceEvents']if e.get('name')in ['n08-cadence-start','n08-cadence-end']],key=lambda e:e['ts'])
    assert len(marks)==len(scalar['marks'])==2
    offsets=[]
    for e,m in zip(marks,scalar['marks']):
        assert e['name']==m['name'] and abs(e['args']['data']['startTime']-m['at'])<1e-5
        assert(e['pid'],e['tid'])==tuple(browser['renderer'])
        offsets.append(e['ts']-m['at']*1000)
    assert max(offsets)-min(offsets)<=2
    lo,hi=[m['at']for m in scalar['marks']];assert lo<hi
    indexed=[dict(kind=x[0],at=x[1],id=x[2],value=x[3],extra=x[4],index=i)for i,x in enumerate(rows)]
    completeRows=[x for x in indexed if x['kind']=='candidate-complete']
    for pub in [x for x in indexed if x['kind']=='frame-published']:
        previous=[x for x in completeRows if x['index']<pub['index']]
        if previous:
            latest=previous[-1];assert(latest['value'],latest['extra'])==(pub['value'],pub['extra'])
            assert 0<=pub['at']-latest['at']<=2
    result=[];excluded=[]
    for index,(item,time)in enumerate(zip(r['inputs'],r['inputRendererTimes'])):
        assert item['index']==index and time['tick']==item['ack']['tick'] and time['started']<=time['ended']
        if not lo<=time['started']<=time['ended']<=hi:
            excluded.append(dict(index=index,reason='invocation-or-ack-outside-window'));continue
        applied=[x for x in indexed if x['kind']=='input-applied' and x['value']==item['ack']['inputSequence']]
        if not applied:excluded.append(dict(index=index,reason='applied-outside-window-or-missing'));continue
        assert len(applied)==1;a=applied[0]
        assert time['started']<=a['at'] and a['extra']>item['ack']['tick']
        pubs=[x for x in indexed if x['kind']=='frame-published' and x['index']>a['index'] and x['value']>=a['extra']]
        if not pubs:excluded.append(dict(index=index,reason='new-frame-outside-window-or-missing'));continue
        p=pubs[0]
        completions=[x for x in completeRows if a['index']<x['index']<p['index'] and(x['value'],x['extra'])==(p['value'],p['extra'])]
        assert len(completions)==1;c=completions[0]
        starts=[x for x in indexed if x['kind']=='candidate-start' and x['id']==c['id']]
        ready=[x for x in indexed if x['kind']=='candidate-ready' and x['id']==c['id']]
        if not starts or not ready:excluded.append(dict(index=index,reason='candidate-boundary-incomplete'));continue
        assert len(starts)==len(ready)==1;b,d=starts[0],ready[0]
        assert a['index']<b['index']<d['index']<c['index']<p['index']
        assert all((x['value'],x['extra'])==(p['value'],p['extra'])for x in [b,d,c])
        times=[time['started'],a['at'],b['at'],d['at'],c['at'],p['at']]
        assert all(x<=y for x,y in zip(times,times[1:]))
        phaseNames=['invocationToApplied','appliedToCandidateStart','candidateStartToReady','readyToTransactionComplete','transactionCompleteToPublished']
        phases={name:dict(start=x,end=y,ms=y-x)for name,x,y in zip(phaseNames,times,times[1:])}
        assert abs(sum(x['ms']for x in phases.values())-(p['at']-time['started']))<1e-8
        result.append(dict(index=index,inputSequence=item['ack']['inputSequence'],ackTick=item['ack']['tick'],appliedTick=a['extra'],publishedTick=p['value'],
            publishedSequence=p['extra'],candidate=c['id'],rendererAckMs=time['ended']-time['started'],ackToAppliedSignedMs=a['at']-time['ended'],
            invocationToPublishedMs=p['at']-time['started'],phases=phases,
            hostObservation=dict(upperBoundMs=item['upperBoundMs'],acceptedCaptureMs=item['accepted']['observerMs'],attempts=len(item['attempts'])),
            eventIndices=dict(applied=a['index'],start=b['index'],ready=d['index'],complete=c['index'],published=p['index'])))
    assert len(result)>=3,'insufficient complete input intervals'
    assert set(required)<=set(x['index']for x in result),'required input lost'
    return result,excluded,statistics.mean(offsets)
rows,excluded,offset=validate(raw,seal)
required=[r['index']for r in rows];first=rows[0];controls=[]
for name in ['wrong-input-sequence','missing-applied','duplicate-applied','missing-ready','missing-candidate','missing-publication','wrong-published-tick','backwards-clock','foreign-mark-clock','overflow','false-retirement']:
    r=copy.deepcopy(raw);s=copy.deepcopy(seal);events=s['scalar']['rows'];ids=first['eventIndices']
    if name=='wrong-input-sequence':r['inputs'][first['index']]['ack']['inputSequence']+=100000
    if name=='missing-applied':events.pop(ids['applied'])
    if name=='duplicate-applied':events.insert(ids['applied'],copy.deepcopy(events[ids['applied']]))
    if name=='missing-ready':events.pop(ids['ready'])
    if name=='missing-candidate':events.pop(ids['start'])
    if name=='missing-publication':s['scalar']['rows']=[x for x in events if x[0]!='frame-published']
    if name=='wrong-published-tick':events[ids['published']][3]+=100000
    if name=='backwards-clock':events[ids['start']][1]=events[0][1]-1
    if name=='foreign-mark-clock':s['scalar']['marks'][1]['at']+=1
    if name=='overflow':s['scalar']['overflow']=1
    if name=='false-retirement':r['retirement']['alive'].append(1)
    try:validate(r,s,required)
    except AssertionError:controls.append(name)
    else:raise AssertionError('accepted '+name)
thread=tuple(browser['renderer'])
spans=[e for e in trace['traceEvents']if(e.get('pid'),e.get('tid'))==thread and e.get('ph')=='X' and e.get('dur',0)>0]
cacheWaits=parent.union((r['start'],r['end'])for r in browser['cacheSegments'])
scalar=seal['scalar']['rows']
fenceIntervals=[]
for fence in browser['cacheFences']:
    submits=[x for x in scalar if x[0]=='fence-submit'and x[2]==fence['id']]
    polls=[x for x in scalar if x[0]=='fence-poll-end'and x[2]==fence['id']]
    assert len(submits)==1 and polls and polls[-1][3]in [37146,37148]
    start,end=submits[0][1],polls[-1][1]
    assert abs(end-start-fence['totalMs'])<1e-6
    fenceIntervals.append({**fence,'startMs':start,'endMs':end})
for row in rows:
    for phase in row['phases'].values():
        a,b=phase['start']*1000+offset,phase['end']*1000+offset
        phase['browserWall']=cache.calls.partition([(a,b)],spans)
        phase['cacheWaitOverlapMs']=parent.length(parent.clip(cacheWaits,a,b))/1000
    start=row['phases']['candidateStartToReady']['start'];ready=row['phases']['candidateStartToReady']['end']
    own=[f for f in fenceIntervals if f['role']==0 and start-.110<=f['startMs']<=f['endMs']<=ready+.110]
    row['animationFences']=own
    a=row['phases']['readyToTransactionComplete']['start'];b=row['phases']['readyToTransactionComplete']['end']
    rafs=[x for x in scalar if x[0]=='raf-start'and a<=x[1]<=b]
    row['readyToFirstRAFMsec']=rafs[0][1]-a if rafs else None
stats=parent.stats
summary={name:stats(r['phases'][name]['ms']for r in rows)for name in rows[0]['phases']}
summary['invocationToPublished']=stats(r['invocationToPublishedMs']for r in rows)
summary['rendererAck']=stats(r['rendererAckMs']for r in rows)
result=dict(identity='n08-input-critical-path-analysis/1',status='SEVEN_OR_MORE_SAME_CLOCK_PHASES'if len(rows)>=7 else 'AT_LEAST_THREE_SAME_CLOCK_PHASES',
    productionChanged=False,qualification='NOT_RUN',traceWindowMs=seal['scalar']['marks'][1]['at']-seal['scalar']['marks'][0]['at'],completeInputs=len(rows),
    rows=rows,excluded=excluded,summary=summary,negativeControls=controls,clockOffsetUs=offset,
    existingValidation=dict(pixelNegativeControls=5,publicationNegativeControls=8,browserNegativeControls=len(browser['negativeControls']),normalProcessRetirements=raw['retirement']['checked']),
    limitations=['All phase differences use the same renderer performance clock. Host upperbound/capture durations are reported separately; no cross-clock remainder attributed to capture.',
        'Candidate complete and dataset publication mean draw command submission, not GPU hardware completion, compositor presentation or photons.',
        'Invocation-to-applied includes authoritative tick scheduling, native execution, publication transport and renderer delivery; this capture does not separate those owners.',
        'Browser intervals are wall enclosures. Phase/browser/cache overlaps are nested and cannot be added. Fences are temporally associated, not Chrome-exposed query identities.',
        'Only complete inputs inside one64RAF diagnostic window are analyzed; later inputs and partial boundary cases remain excluded. No ordinary qualification or stable speedup.'],
    hashes={**hashes,str(Path(__file__).resolve()):sha(__file__),str(root/'docs/development/contracts/N08-INPUT-CRITICAL-WINDOW.json'):sha(root/'docs/development/contracts/N08-INPUT-CRITICAL-WINDOW.json')})
out=folder/'input-critical-path-analysis.json'
with out.open('x',encoding='utf-8')as f:json.dump(result,f,ensure_ascii=False,indent=2);f.write('\n')
print(json.dumps(dict(path=str(out),completeInputs=len(rows),summary=summary,negativeControls=len(controls))))
