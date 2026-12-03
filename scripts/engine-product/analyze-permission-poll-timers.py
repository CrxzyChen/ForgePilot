"""Separate requested timer delay, eligible queue wait and callback work."""
import collections, copy, hashlib, json, pathlib, sys
raw_path=pathlib.Path(sys.argv[1]).resolve()
read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
sha=lambda p:hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
raw=read(raw_path);path=raw_path.parent/'fence-poll-callbacks.json';a=read(path)
for p,h in a['hashes'].items():assert sha(p)==h
fence=read(raw_path.parent/'fence-callback-analysis.json')

def analyze(r,groups):
    rows=r['presentationInputTrace']['rows'];assert not r['presentationInputTrace']['overflow']
    result=[]
    for kind in ('task0','task4'):
        for row in groups[kind]['rows']:
            i=row['rowIndex'];poll=rows[i];assert poll[0]==2 and poll[2]==row['fence'] and poll[3]==row['status']
            start=next(x for x in reversed(rows[:i]) if x[0]==19)
            queued=[x for x in rows[:i] if x[0]==18 and x[2]==start[2]];assert len(queued)==1
            q=queued[0];delay=int(kind[4:]);assert q[3]==delay and q[1]<=start[1]<=poll[1]
            permission=(row['cacheTaskEnd']-fence['clock']['offsetUs'])/1000
            assert permission<=poll[1]+.000001
            assert abs(poll[1]-permission-row['permissionToPollMs'])<.000001
            due=q[1]+delay;parts={}
            def clip(lo,hi):return max(0,min(hi,poll[1])-max(lo,permission))
            parts['beforeRequestMs']=clip(permission,q[1])
            parts['requestedDelayMs']=clip(q[1],min(due,start[1]))
            parts['eligibleQueueMs']=clip(max(q[1],due),start[1])
            parts['callbackToObservedPollMs']=clip(start[1],poll[1])
            assert abs(sum(parts.values())-row['permissionToPollMs'])<.000001
            result.append(dict(kind=kind,fence=row['fence'],status=row['status'],permissionMs=permission,
                requestAt=q[1],requestedDelay=delay,dueAt=due,entryAt=start[1],pollAt=poll[1],
                entryMinusDueMs=start[1]-due,permissionToPollMs=row['permissionToPollMs'],parts=parts))
    return result

rows=analyze(raw,a['groups']);totals={}
for kind in ('task0','task4'):
    selected=[r for r in rows if r['kind']==kind]
    totals[kind]=dict(polls=len(selected),ready=sum(r['status'] in (37146,37148) for r in selected),
        totalMs=sum(r['permissionToPollMs'] for r in selected),
        parts={key:sum(r['parts'][key] for r in selected) for key in selected[0]['parts']},
        earlyEntryOffsets=[r['entryMinusDueMs'] for r in selected if r['entryMinusDueMs']<0])
negative=[]
def wrong_delay(r,g):
    values=r['presentationInputTrace']['rows'];i=g['task4']['rows'][0]['rowIndex']
    start=next(x for x in reversed(values[:i]) if x[0]==19)
    next(x for x in values[:i] if x[0]==18 and x[2]==start[2])[3]=99
for name,edit in [('missing-request',lambda r,g:r['presentationInputTrace'].__setitem__('rows',[x for x in r['presentationInputTrace']['rows'] if x[0]!=18])),
    ('wrong-permission-duration',lambda r,g:g['task4']['rows'][0].__setitem__('permissionToPollMs',999)),
    ('wrong-delay',wrong_delay),
    ('wrong-poll-status',lambda r,g:g['task0']['rows'][0].__setitem__('status',-1))]:
    r,g=copy.deepcopy(raw),copy.deepcopy(a['groups']);edit(r,g)
    try:analyze(r,g)
    except (AssertionError,StopIteration):negative.append(name)
    else:raise AssertionError(name)
record=dict(identity='n08-permission-poll-timers/1',status='REQUESTED_DELAY_SEPARATED_WITHOUT_GPU_READINESS_INFERENCE',qualification='NOT_RUN',
    totals=totals,rows=rows,negativeControls=negative,originalNegativeControls=13,
    limitations=['Requested due time is computed from the existing queue marker and requested timeout, not a browser-native task eligibility timestamp.',
        'Renderer timestamps are quantized; early-entry offsets are retained, never silently zeroed.',
        'Native cache permission is not GPU readiness. Moving a timer earlier may return pending and worsen the next RAF; this analysis is not a claimed saving.',
        'RAF rows are not assigned to timer delay and remain in the original enclosing-callback analysis.'],
    hashes={str(p):sha(p) for p in [raw_path,path,raw_path.parent/'fence-callback-analysis.json',pathlib.Path(__file__).resolve()]})
out=raw_path.parent/'permission-poll-timers.json'
with out.open('x',encoding='utf8') as f:json.dump(record,f,indent=2);f.write('\n')
print(json.dumps(dict(path=str(out),totals=totals,negativeControls=17)))
