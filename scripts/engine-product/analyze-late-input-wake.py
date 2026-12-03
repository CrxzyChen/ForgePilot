from pathlib import Path
import copy, hashlib, json, math, re, statistics, sys
path=Path(sys.argv[1]).resolve()
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8-sig'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
raw=read(path)
trace_paths=[p for p in path.parent.glob('late-input-wake-*.json') if re.fullmatch(r'late-input-wake-\d+-\d+\.json',p.name)]
traces=[read(p) for p in trace_paths]
def analyze(raw,traces):
    assert raw['status']=='PASS' and raw['measurement']['drawCallbacks']==4200
    owners=[t for t in traces if t['rows']]
    assert len(owners)==1
    for t in traces:
        assert t['version']=='n08-late-input-wake/1' and t['overflow']==0 and len(t['rows'])<=50000
        times=[r[1] for r in t['rows']]
        assert times==sorted(times) and all(math.isfinite(v) for v in times)
        assert all(math.isfinite(r[2]) for r in t['rows'])
    ledger=raw['ledger']['report']
    assert ledger['status']=='COMPLETE' and ledger['closed'] and ledger['omitted']==0
    cc=ledger['completionClock']
    assert cc['status']=='COMPLETE' and cc['omitted']==0
    simulation={r['tick']:r['simulationMs'] for r in ledger['commits']}
    clocks={r['tick']:int(r['completedAtNs']) for r in cc['commits']}
    assert len(clocks)==len(cc['commits'])
    rows=[];pending=None;active=None;cancelled=0
    for r in owners[0]['rows']:
        kind,at,value,epoch=r
        if kind=='planned':
            if pending:
                assert 'woke' not in pending
                cancelled+=1
            pending=dict(planned=at,deadline=value,epoch=epoch)
        elif kind=='idle-published':
            assert pending and pending['deadline']==value and pending['epoch']==epoch
            assert 'idle' not in pending and 'woke' not in pending
            pending['idle']=at
        elif kind=='woke':
            assert pending and pending['deadline']==value and pending['epoch']==epoch
            assert 'woke' not in pending
            assert at>=value
            pending['woke']=at
        elif kind=='advance-start':
            assert active is None and value not in [x['tick'] for x in rows]
            active=dict(start=at,tick=int(value))
            if pending:
                assert 'woke' in pending
                active.update(pending);pending=None
        elif kind=='advance-received':
            assert active and active['tick']==value
            active['received']=at
            if 'woke' in active:rows.append(active)
            active=None
        else:raise AssertionError(kind)
    assert active is None
    if pending:
        assert 'woke' not in pending
        cancelled+=1
    selected=[r for r in rows if 600<=r['tick']<4200]
    assert len(selected)==3600 and [r['tick'] for r in selected]==list(range(600,4200))
    result=[]
    for r in selected:
        end=r['tick']+1; planned=r['planned']; deadline=r['deadline']; woke=r['woke']
        native_gap=(clocks[end]-clocks[end-1])/1e6
        assert native_gap>0
        idle=r.get('idle',planned)
        result.append(dict(tick=end,plannedLeadMs=deadline-planned,hadFutureWait=planned<deadline,
            wakeLatenessMs=woke-deadline,idleWorkMs=idle-planned,
            idlePastDeadlineMs=max(0,idle-deadline),
            wakeAfterReadyMs=woke-max(deadline,idle,planned),
            dispatchAfterWakeMs=r['start']-woke,advanceAwaitMs=r['received']-r['start'],
            simulationMs=simulation[end],nativeGapMs=native_gap))
    assert all(r['wakeAfterReadyMs']>=0 and r['dispatchAfterWakeMs']>=0 and r['advanceAwaitMs']>=r['simulationMs'] for r in result)
    return result,cancelled
rows,cancelled=analyze(raw,traces)
controls=[]
def owner(ts):return next(t for t in ts if t['rows'])
def reject(name,edit):
    ts=copy.deepcopy(traces);edit(ts)
    try:analyze(raw,ts)
    except (AssertionError,KeyError,StopIteration):controls.append(name)
    else:raise AssertionError(name)
reject('overflow',lambda ts:owner(ts).__setitem__('overflow',1))
reject('two-owning-threads',lambda ts:ts.append(copy.deepcopy(owner(ts))))
reject('nonfinite-deadline',lambda ts:next(r for r in owner(ts)['rows'] if r[0]=='planned').__setitem__(2,float('nan')))
reject('missing-wake',lambda ts:owner(ts)['rows'].remove(next(r for r in owner(ts)['rows'] if r[0]=='woke')))
reject('wrong-epoch',lambda ts:next(r for r in owner(ts)['rows'] if r[0]=='woke').__setitem__(3,-123))
reject('duplicate-reply',lambda ts:owner(ts)['rows'].append(copy.deepcopy(next(r for r in owner(ts)['rows'] if r[0]=='advance-received'))))
def stats(v):
    v=sorted(v);return dict(mean=statistics.mean(v),p95=v[math.ceil(len(v)*.95)-1],maximum=v[-1])
summary={k:stats([r[k] for r in rows]) for k in rows[0] if k not in ['tick','hadFutureWait']}
summary['futureWaits']=sum(r['hadFutureWait'] for r in rows)
summary['idleCrossedDeadline']=sum(r['idlePastDeadlineMs']>0 for r in rows)
summary['nativeGapsOver25ms']=sum(r['nativeGapMs']>25 for r in rows)
summary['over25WithWakeLatenessOver5ms']=sum(r['nativeGapMs']>25 and r['wakeLatenessMs']>5 for r in rows)
out=dict(identity='n08-late-input-wake-analysis/1',status='VALIDATED_DIAGNOSTIC',summary=summary,
    cancelledUnposted=cancelled,rows=rows,largest=sorted(rows,key=lambda r:r['nativeGapMs'],reverse=True)[:20],
    negativeControls=controls,hashes={str(p):sha(p) for p in [path,Path(__file__).resolve(),*trace_paths]},
    scope='Planned and actual wake use the same Worker performance clock. Native gap uses only native completion-clock differences. WakeAfterReady includes timer and Worker task scheduling; it is not an exclusive timer or driver measurement. Diagnostic only.')
target=path.parent/'late-input-wake-analysis.json';target.write_text(json.dumps(out,ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps(dict(result=str(target),summary=summary,controls=controls)))
