"""Bracket native/main clock offset and partition each exact input's permit wait."""
from pathlib import Path
import copy,hashlib,importlib.util,json,math,sys
spec=importlib.util.spec_from_file_location('host',Path(__file__).with_name('analyze-host-input-trace.py'));host=importlib.util.module_from_spec(spec);spec.loader.exec_module(host)
def ns(value):
    assert isinstance(value,str) and value.isdecimal();n=int(value);assert 0<=n<=9007199254740991;return n/1e6
def analyze(raw,trace):
    inputs=host.analyze(raw,trace);events=trace['rows']
    identity=host.unique([r for r in raw['runningProcesses']['nativeIdentities'] if '--trace-host-permits' in r['args']]);pid=identity['pid']
    replies=[e for e in events if e['kind']=='scheduleReply'];sends=[e for e in events if e['kind']=='scheduleSend'];assert replies and sends
    assert len({e['owner'] for e in replies})==1;scheduler=replies[0]['owner']
    for e in replies:
        assert e['pid']==pid and e['owner']==scheduler and e['arrival']<=e['t'] and math.isfinite(e['arrival'])
        n=e['native'];assert n['version']=='n08-host-permit/1';at=ns(n['atNs'])
        if e['status']=='ack':assert set(n)=={'version','atNs','handledNs'} and ns(n['handledNs'])<=at
        else:
            assert e['status']=='tick' and set(n)=={'version','atNs','dueNs','decisionNs','wait'}
            assert ns(n['dueNs'])<=ns(n['decisionNs'])<=at
            w=n['wait'];assert w and set(w)=={'startNs','endNs','requestedNs','timeout'} and type(w['timeout'])is bool
            assert ns(w['startNs'])<=ns(w['endNs'])<=ns(n['decisionNs'])
            if w['requestedNs'] is not None:assert ns(w['requestedNs'])>0
    offsets=[];orphans=[]
    for e in replies:
        if e['status']!='ack':continue
        matches=[s for s in sends if s['id']==e['id'] and s['pid']==pid and s['owner']==scheduler]
        if not matches:orphans.append(e['id']);continue
        s=host.unique(matches);assert s['t']<=e['arrival'];native=ns(e['native']['atNs'])
        offsets.append(dict(id=e['id'],lower=s['t']-native,upper=e['arrival']-native))
    assert len(offsets)>=120
    permits=[e for e in replies if e['status']=='tick'];assert len({(e['epoch'],e['permit']) for e in permits})==len(permits)
    lower=max(x['lower'] for x in offsets);upper=min([x['upper'] for x in offsets]+[e['arrival']-ns(e['native']['atNs']) for e in permits])
    assert lower<=upper,('CLOCK_BRACKETS_DISJOINT',lower,upper)
    dispatches=[e for e in events if e['kind']=='scheduleDispatch'];mapping={};used=set()
    for d in dispatches:
        assert d['scheduler']==scheduler
        before=[e for e in permits if e['t']<=d['t']];assert before
        p=max(before,key=lambda e:e['t']);key=(p['epoch'],p['permit']);assert key not in used;used.add(key);mapping[id(d)]=p
    rows=[]
    for i in inputs:
        q=host.unique([e for e in events if e['kind']=='queueReturn' and e['owner']==i['owner'] and e['auditId']==i['auditId'] and e['sequence']==i['sequence']])
        a=host.unique([e for e in events if e['kind']=='advanceBegin' and e['owner']==i['owner'] and e['auditId']==i['auditId'] and any(i['sequence'] in s for s in e['sequences'])])
        d=host.unique([d for d in dispatches if d['owner']==i['owner'] and d['tick']==a['first'] and d['status']=='running' and not d['busy']]);p=mapping[id(d)];n=p['native'];w=n['wait']
        assert q['t']<=p['arrival']<=p['t']<=d['t']<=a['t']
        due,decision,emitted=[ns(n[k]) for k in ['dueNs','decisionNs','atNs']]
        partitions=[]
        for offset in [lower,upper]:
            points=[q['t'],*[max(q['t'],min(p['arrival'],v+offset)) for v in [due,decision,emitted]],p['arrival'],p['t'],d['t'],a['t']]
            assert all(x<=y+1e-8 for x,y in zip(points,points[1:]))
            names=['beforeEligibility','eligibleToNativeDecision','nativeDecisionToEmit','emitToMainCallback','mainCallbackToParsed','parsedToRuntimeDispatch','runtimeDispatchToAdvance']
            part={k:b-a for k,a,b in zip(names,points,points[1:])};assert abs(sum(part.values())-i['phasesMs']['schedulerAfterQueueReturn'])<1e-7;partitions.append(part)
        bounds={k:dict(lower=min(p[k] for p in partitions),upper=max(p[k] for p in partitions)) for k in names}
        rows.append(dict(index=i['index'],auditId=i['auditId'],sequence=i['sequence'],tick=i['tick'],epoch=p['epoch'],permit=p['permit'],scheduler=scheduler,pid=pid,totalWaitMs=i['phasesMs']['schedulerAfterQueueReturn'],boundsMs=bounds,
            nativeLatenessMs=decision-due,waitKind='timed-timeout' if w['timeout'] and w['requestedNs']is not None else 'completion-or-control',nativeWaitMs=ns(w['endNs'])-ns(w['startNs']),nativeRequestedWaitMs=None if w['requestedNs']is None else ns(w['requestedNs']),nativeWakeToDecisionMs=decision-ns(w['endNs'])))
    return rows,dict(offsetLowerMs=lower,offsetUpperMs=upper,uncertaintyMs=upper-lower,matchedAcks=len(offsets),orphanAcks=orphans,permits=len(permits),dispatches=len(dispatches),pid=pid)
if __name__=='__main__':
    path=Path(sys.argv[1]).resolve();tp=path.parent/'host-input-trace.json';read=lambda p:json.loads(p.read_text(encoding='utf-8-sig'));raw=read(path);trace=read(tp);rows,clock=analyze(raw,trace);controls=[]
    def reject(name,fn):
        t=copy.deepcopy(trace);fn(t['rows'])
        try:analyze(raw,t)
        except (AssertionError,IndexError,KeyError):controls.append(dict(name=name,status='REJECTED'))
        else:raise AssertionError('NEGATIVE_ACCEPTED:'+name)
    tick=lambda r:next(e for e in r if e['kind']=='scheduleReply' and e['status']=='tick')
    ack=lambda r:next(e for e in r if e['kind']=='scheduleReply' and e['status']=='ack')
    reject('wrong-native-pid',lambda r:tick(r).update(pid=-1))
    reject('duplicate-permit',lambda r:r.append(copy.deepcopy(tick(r))))
    reject('decision-before-eligibility',lambda r:tick(r)['native'].update(dueNs=str(int(tick(r)['native']['decisionNs'])+1000000)))
    reject('negative-native-clock',lambda r:tick(r)['native'].update(atNs='-1'))
    reject('wrong-dispatch-owner',lambda r:next(e for e in r if e['kind']=='scheduleDispatch').update(scheduler=-1))
    reject('missing-wait-metadata',lambda r:tick(r)['native'].pop('wait'))
    reject('reversed-native-wait',lambda r:tick(r)['native']['wait'].update(startNs=str(int(tick(r)['native']['wait']['endNs'])+1)))
    reject('invalid-requested-wait',lambda r:tick(r)['native']['wait'].update(requestedNs='0'))
    reject('ack-before-handling',lambda r:ack(r)['native'].update(atNs='0'))
    def disjoint(r):
        n=ack(r)['native'];n['atNs']=str(int(n['atNs'])+1000000000);n['handledNs']=str(int(n['handledNs'])+1000000000)
    reject('disjoint-clock-brackets',disjoint)
    reject('main-callback-after-parse',lambda r:tick(r).update(arrival=tick(r)['t']+1))
    summary={k:{edge:host.stats([r['boundsMs'][k][edge] for r in rows]) for edge in ['lower','upper']} for k in rows[0]['boundsMs']}
    result=dict(identity='n08-host-permit-analysis/1',status='PASS_BOUNDED_CLOCK_PARTITION',qualification='NOT_RUN',inputs=len(rows),clock=clock,summary=summary,totalWaitMs=host.stats([r['totalWaitMs'] for r in rows]),nativeLatenessMs=host.stats([r['nativeLatenessMs'] for r in rows]),waitKinds={kind:sum(r['waitKind']==kind for r in rows) for kind in ['timed-timeout','completion-or-control']},rows=rows,negativeControls=controls,
        limits=['Isolated native scheduler copy with exact production core/OS wait; main game executable remains ordinary Release. Diagnostic only, not product performance qualification','Offset is an interval constrained by every observed request/ACK and native-emission-before-main-callback; no point-estimate or absolute crossclock subtraction','Native late-decision interval can include preceding in-flight completion; wait kind retained. Emit-to-callback includes pipe/OS/main dispatch, not solely browser CPU','Only same-input portions of native intervals partition the observed wait. Native full lateness is separate; per-phase bounds are correlated, do not sum independent minima/maxima'],
        hashes={str(p):hashlib.sha256(p.read_bytes()).hexdigest() for p in [path,tp,Path(__file__).resolve(),Path(host.__file__)]})
    output=path.parent/'host-permit-analysis.json';output.write_text(json.dumps(result,indent=2),encoding='utf-8');print(json.dumps({k:v for k,v in result.items() if k not in ['rows','hashes']}))
