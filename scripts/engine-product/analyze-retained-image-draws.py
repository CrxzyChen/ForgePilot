"""Explain successful draw gaps using existing RAF, publication and fence events."""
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
    rows = trace['rows']
    assert r['status'] == 'PASS' and trace['version'] == 'n08-current-presentation-queue/1'
    assert trace['overflow'] == 0 and 0 < len(rows) <= 32768
    assert all(len(e) == 5 and all(isinstance(x, (int, float)) and math.isfinite(x) for x in e) for e in rows)
    assert all(a[1] <= b[1] for a, b in zip(rows, rows[1:]))
    assert all(1 <= e[0] <= 21 for e in rows)
    roles = {e[2]: e[3] for e in rows if e[0] == 1}
    assert len(roles) == sum(e[0] == 1 for e in rows)
    draws, current, prep = [], None, False
    for i, e in enumerate(rows):
        k, at, ident, value, extra = e
        if k == 7:
            assert not prep and current is None
            prep = True
        elif k == 8:
            assert prep and current is None
            prep = False
        elif k == 5:
            assert current is None and not prep
            current = dict(start=at, startIndex=i)
        elif k == 14:
            assert current is not None and not prep
        elif k == 6:
            assert current is not None and not prep and at >= current['start'] and extra in (0, 1)
            events = rows[current['startIndex']:i+1]
            publications = [x for x in events if x[0] == 14]
            assert len(publications) <= 1
            if publications:
                assert extra == 0 and publications[0][3] == value
            pending_roles = [roles.get(x[2]) for x in events if x[0] == 2 and x[3] == 37147]
            causes = []
            if any(x[0] == 15 for x in events):
                causes.append('previous-main-fence-observed-pending')
            if 0 in pending_roles:
                causes.append('controller-output-fence-observed-pending')
            if extra and any(x[0] == 1 and x[3] == 0 for x in events):
                causes.append('new-controller-output-submitted')
            if extra and not causes:
                causes.append('pending-without-attributed-fence')
            current.update(end=at, endIndex=i, tick=value, pending=bool(extra), published=bool(publications), causes=causes)
            draws.append(current)
            current = None
    assert current is None and not prep and draws
    successes = [d for d in draws if not d['pending']]
    assert len(successes) > 2
    assert all(a['tick'] <= b['tick'] for a, b in zip(successes, successes[1:]))
    gaps = []
    for previous, following in zip(successes, successes[1:]):
        between = [d for d in draws if previous['startIndex'] < d['startIndex'] < following['startIndex']]
        assert all(d['pending'] for d in between)
        deliveries = [e for e in rows[:following['startIndex']] if e[0] == 10 and e[3] > previous['tick']]
        known = [e for e in deliveries if e[1] <= previous['start']]
        demand = previous['start'] if known else deliveries[0][1] if deliveries else None
        gaps.append(dict(fromTick=previous['tick'], toTick=following['tick'], start=previous['start'], end=following['start'], gapMs=following['start']-previous['start'], pendingDraws=len(between),
            pendingCauses=sorted({c for d in between for c in d['causes']}), newTickObserved=demand is not None,
            noNewTickObservedMs=(demand-previous['start']) if demand is not None else following['start']-previous['start'],
            afterNewTickObservedMs=following['start']-demand if demand is not None else 0))
    assert all(abs(g['noNewTickObservedMs']+g['afterNewTickObservedMs']-g['gapMs']) < .00001 for g in gaps)
    return draws, gaps


draws, gaps = analyze(raw)
controls = []
for name, mutate in (
    ('missing-draw-start', lambda r: r['presentationInputTrace']['rows'].remove(next(e for e in r['presentationInputTrace']['rows'] if e[0] == 5))),
    ('false-pending-publication', lambda r: next(e for e in r['presentationInputTrace']['rows'] if e[0] == 6 and e[1] >= next(x[1] for x in r['presentationInputTrace']['rows'] if x[0] == 14)).__setitem__(4, 1)),
    ('publication-outside-raf', lambda r: r['presentationInputTrace']['rows'].insert(0, [14, r['presentationInputTrace']['rows'][0][1], 0, 1, 0])),
    ('unknown-event', lambda r: r['presentationInputTrace']['rows'][0].__setitem__(0, 99)),
    ('overflow', lambda r: r['presentationInputTrace'].__setitem__('overflow', 1)),
    ('nonfinite', lambda r: r['presentationInputTrace']['rows'][0].__setitem__(1, float('nan'))),
):
    broken = copy.deepcopy(raw)
    mutate(broken)
    try:
        analyze(broken)
    except AssertionError:
        controls.append(name)
    else:
        raise AssertionError(name)
pending = [d for d in draws if d['pending']]
groups = {}
for name, selected in (
    ('with-intervening-pending-draw', [g for g in gaps if g['pendingDraws']]),
    ('without-intervening-pending-draw', [g for g in gaps if not g['pendingDraws']]),
    ('over25ms-diagnostic-group-not-budget', [g for g in gaps if g['gapMs'] > 25]),
):
    groups[name] = dict(count=len(selected), gapMs=stats([g['gapMs'] for g in selected]), withPending=sum(g['pendingDraws'] > 0 for g in selected), withNewTick=sum(g['newTickObserved'] for g in selected),
        afterNewTickMs=stats([g['afterNewTickObservedMs'] for g in selected]), noNewTickMs=stats([g['noNewTickObservedMs'] for g in selected]))
sha = lambda p: hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
result = dict(identity='n08-retained-image-draw-gaps/1', status='SCALAR_DRAW_GAPS_ATTRIBUTED', qualification='NOT_RUN', draws=len(draws), successful=len(draws)-len(pending), publications=sum(d['published'] for d in draws), pending=len(pending),
    pendingCauses={name:sum(name in d['causes'] for d in pending) for name in sorted({c for d in pending for c in d['causes']})},
    allCallbackCadenceMs=stats([b['start']-a['start'] for a,b in zip(draws,draws[1:])]), successfulCallbackCadenceMs=stats([g['gapMs'] for g in gaps]),
    groups=groups, callbacks=draws, gaps=gaps, negativeControls=controls,
    limitations=['Successful draws are CPU callback completions, not scanout. No-new-Tick means no traced viewport delivery newer than the preceding successful Tick; it does not prove all content unchanged or browser idle.',
        'Pending fence was observed during that callback. It does not prove hardware was busy throughout the gap. Causes may overlap and are not exclusive durations.',
        'The25ms grouping describes multi-refresh-sized gaps only; it does not replace the16.7ms frame budget. Trace-start unobserved deliveries are not fabricated.'],
    hashes={str(p):sha(p) for p in [path, pathlib.Path(__file__).resolve()]})
out = path.parent / 'retained-image-draw-gaps-v2.json'
with out.open('x', encoding='utf8') as f:
    json.dump(result, f, indent=2)
    f.write('\n')
print(json.dumps({k:v for k,v in result.items() if k not in ('callbacks','gaps','hashes')}))
