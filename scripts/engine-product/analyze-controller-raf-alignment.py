"""Join controller fence submission to existing callback and following RAF entry."""
import copy
import hashlib
import json
import math
import pathlib
import sys

path = pathlib.Path(sys.argv[1]).resolve()
raw = json.loads(path.read_text(encoding='utf8'))


def stats(values):
    v = sorted(values)
    return dict(samples=len(v), mean=sum(v)/len(v), p50=v[math.ceil(len(v)*.5)-1], p95=v[math.ceil(len(v)*.95)-1], maximum=v[-1]) if v else None


def analyze(r):
    trace = r['presentationInputTrace']
    ev = trace['rows']
    assert r['status'] == 'PASS' and trace['overflow'] == 0 and len(ev) <= 32768
    assert all(len(e) == 5 and all(isinstance(x, (int,float)) and math.isfinite(x) for x in e) for e in ev)
    assert all(a[1] <= b[1] for a,b in zip(ev,ev[1:]))
    scopes, active, queued = [], None, {}
    for i,e in enumerate(ev):
        k,t,ident,value,_ = e
        if k == 18:
            assert ident not in queued and value in (0,4)
            queued[ident] = value
        if k in (5,7):
            assert active is None
            active = dict(kind='raf' if k == 5 else 'task', start=t, first=i)
            if k == 7:
                # The unmodified scheduler emits task-entry immediately before7.
                if i == 0:
                    active['delay'] = None  # Callback queued before trace began.
                else:
                    assert ev[i-1][0] == 19
                    task_id = ev[i-1][2]
                    assert task_id in queued
                    active['delay'] = queued[task_id]
        elif k in (6,8):
            assert active and active['kind'] == ('raf' if k == 6 else 'task')
            active.update(end=t, last=i)
            scopes.append(active)
            active = None
    assert active is None
    submissions = [(i,e) for i,e in enumerate(ev) if e[0] == 1]
    assert len({e[2] for _,e in submissions}) == len(submissions)
    records, censored = [], []
    for index, submission in submissions:
        if submission[3] != 0:
            continue
        ident, at = submission[2], submission[1]
        enclosing = [s for s in scopes if s['first'] < index < s['last']]
        assert len(enclosing) == 1
        scope = enclosing[0]
        polls = [(i,e) for i,e in enumerate(ev) if e[0] == 2 and e[2] == ident]
        assert all(i > index and e[3] in (37146,37147,37148) for i,e in polls)
        ready = [(i,e) for i,e in polls if e[3] in (37146,37148)]
        assert len(ready) <= 1
        if not ready:
            censored.append(dict(id=ident,reason='no-ready-observation'))
            continue
        ri,re = ready[0]
        assert all(i <= ri for i,_ in polls)
        validations = [(i,e) for i,e in enumerate(ev) if e[0] == 4 and e[2] == ident]
        assert len(validations) == 1 and validations[0][0] > ri
        starts = [(i,e) for i,e in enumerate(ev[:index]) if e[0] == 11]
        pubs = [i for i,e in enumerate(ev[:index]) if e[0] == 14]
        if not starts or (pubs and starts[-1][0] < pubs[-1]):
            censored.append(dict(id=ident,reason='candidate-start-before-trace'))
            continue
        start = starts[-1][1]
        next_raf = next((s for s in scopes if s['kind'] == 'raf' and s['first'] > index), None)
        if next_raf is None:
            censored.append(dict(id=ident,reason='following-raf-not-observed'))
            continue
        prior_raf = [s for s in scopes if s['kind'] == 'raf' and s['first'] < index]
        next_polls = [e for i,e in polls if next_raf['first'] < i < next_raf['last']]
        status = 'ready-before-next-raf' if ri < next_raf['first'] else 'pending-at-next-raf' if any(e[3] == 37147 for e in next_polls) else 'ready-in-next-raf' if ri < next_raf['last'] else 'not-polled-in-next-raf'
        last_pending = max([at]+[e[1] for i,e in polls if i < ri and e[3] == 37147])
        records.append(dict(id=ident, candidateTick=start[3], callback=scope['kind'], requestedDelayMs=scope.get('delay'), submittedAt=at,
            candidateToSubmitMs=at-start[1], callbackToSubmitMs=at-scope['start'], sincePriorRafMs=at-prior_raf[-1]['start'] if prior_raf else None,
            untilNextRafMs=next_raf['start']-at, observedReadyMs=re[1]-at, lastPendingToReadyMs=re[1]-last_pending, statusAtNextRaf=status))
    assert records
    return records, censored


records,censored = analyze(raw)
controls = []
controller = next(e for e in raw['presentationInputTrace']['rows'] if e[0] == 1 and e[3] == 0)
cid = controller[2]
for name,mutate in (
    ('duplicate-fence', lambda r:r['presentationInputTrace']['rows'].insert(0, controller.copy())),
    ('missing-validation', lambda r:r['presentationInputTrace']['rows'].remove(next(e for e in r['presentationInputTrace']['rows'] if e[0] == 4 and e[2] == cid))),
    ('wrong-poll-result', lambda r:next(e for e in r['presentationInputTrace']['rows'] if e[0] == 2 and e[2] == cid).__setitem__(3,0)),
    ('invalid-task-delay', lambda r:next(e for e in r['presentationInputTrace']['rows'] if e[0] == 18).__setitem__(3,1)),
    ('missing-callback-end', lambda r:r['presentationInputTrace']['rows'].remove(next(e for e in r['presentationInputTrace']['rows'] if e[0] == 6))),
    ('overflow', lambda r:r['presentationInputTrace'].__setitem__('overflow',1)),
):
    bad=copy.deepcopy(raw)
    mutate(bad)
    try:
        analyze(bad)
    except AssertionError:
        controls.append(name)
    else:
        raise AssertionError(name)
groups={}
for key in sorted({(r['callback'],r['requestedDelayMs']) for r in records},key=str):
    selected=[r for r in records if (r['callback'],r['requestedDelayMs']) == key]
    groups[str(key)] = dict(count=len(selected), statuses={name:sum(r['statusAtNextRaf']==name for r in selected) for name in sorted({r['statusAtNextRaf'] for r in selected})},
        timing={name:stats([r[name] for r in selected if r[name] is not None]) for name in ('candidateToSubmitMs','callbackToSubmitMs','sincePriorRafMs','untilNextRafMs','observedReadyMs','lastPendingToReadyMs')})
sha=lambda p:hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
result=dict(identity='n08-controller-raf-alignment/1',status='EXISTING_FENCES_AND_CALLBACKS_JOINED',qualification='NOT_RUN',groups=groups,records=records,censored=censored,negativeControls=controls,
    limitations=['First observed readiness includes browser/driver/queue work and callback scheduling. It is not GPU execution duration or exact completion time.',
        'Following RAF means following recorded draw callback after submission, not a guaranteed hardware refresh deadline. Submission inside RAF already yielded that opportunity. An initial task with no traced entry has unknown requested delay and remains a separate group.',
        'Conditional timing groups identify scheduling alignment; shortening a delay or adding a poll is not established as beneficial.'],
    hashes={str(p):sha(p) for p in (path,pathlib.Path(__file__).resolve())})
out=path.parent/'controller-raf-alignment.json'
with out.open('x',encoding='utf8') as f:
    json.dump(result,f,indent=2)
    f.write('\n')
print(json.dumps({k:v for k,v in result.items() if k not in ('records','hashes')}))
