"""Attribute complete candidates without interpreting scheduled waits as GPU time."""
import copy
import hashlib
import json
import math
import pathlib
import subprocess
import sys

read = lambda p: json.loads(pathlib.Path(p).read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
raw = pathlib.Path(sys.argv[1]).resolve()
r = read(raw)


def stats(values):
    values = sorted(values)
    return dict(samples=len(values), p50=values[math.ceil(len(values)*.5)-1],
                p95=values[math.ceil(len(values)*.95)-1], maximum=values[-1]) if values else None


def validate(record):
    trace = record['presentationInputTrace']
    events = trace['rows']
    assert trace['overflow'] == 0 and 0 < len(events) <= 32768
    assert all(len(e) == 5 and all(isinstance(x, (int, float)) and math.isfinite(x) for x in e) for e in events)
    assert all(e[0] in list(range(1, 22))+[24, 25] for e in events)
    assert all(b[1] >= a[1] for a, b in zip(events, events[1:]))
    active, started, candidates, initial = None, False, [], []
    for e in events:
        kind, at, _, tick, _ = e
        if kind in [11, 24]:
            assert active is None
            active = dict(tick=tick, start=at, startKind='warm-task' if kind == 11 else 'raf')
            started = True
        elif kind in [13, 25]:
            if active is None:
                assert not started
                initial.append(e)
                continue
            assert active['tick'] == tick and 'ready' not in active
            active.update(ready=at, readyKind='task' if kind == 13 else 'raf')
        elif kind == 14:
            if active is None:
                assert not started
                initial.append(e)
                continue
            assert active['tick'] == tick and 'ready' in active
            assert active['start'] <= active['ready'] <= at
            active.update(published=at)
            candidates.append(active)
            active = None
    assert candidates
    return candidates, initial, active


candidates, initial, trailing = validate(r)
negative = []


def first(record, kinds):
    return next(e for e in record['presentationInputTrace']['rows'] if e[0] in kinds)


def corrupt_complete(record, action):
    target = candidates[2]
    events = record['presentationInputTrace']['rows']
    start = next(e for e in events if e[0] in [11, 24] and e[1] == target['start'])
    ready = next(e for e in events if e[0] in [13, 25] and e[1] == target['ready'])
    publication = next(e for e in events if e[0] == 14 and e[1] == target['published'])
    if action == 'missing-start': events.remove(start)
    elif action == 'duplicate-start': events.insert(events.index(start), start.copy())
    elif action == 'missing-ready': events.remove(ready)
    elif action == 'wrong-tick': ready[3] += 100000
    elif action == 'publish-before-ready': publication[1] = ready[1]-1
    elif action == 'start-after-ready': start[1] = ready[1]+1


for name, mutate in [
    *[(name, lambda x, name=name: corrupt_complete(x, name)) for name in
      ['missing-start', 'duplicate-start', 'missing-ready', 'wrong-tick', 'publish-before-ready', 'start-after-ready']],
    ('unknown-event', lambda x: first(x, [24, 25]).__setitem__(0, 26)),
    ('nonfinite-time', lambda x: first(x, [11, 24]).__setitem__(1, float('nan'))),
    ('overflow', lambda x: x['presentationInputTrace'].__setitem__('overflow', 1)),
]:
    broken = copy.deepcopy(r); mutate(broken)
    try: validate(broken)
    except AssertionError: negative.append(name)
    else: raise AssertionError(name)

# Keep original input, timeline and scheduling validators unchanged.
projected = copy.deepcopy(r)
projected['presentationInputTrace']['rows'] = [e for e in projected['presentationInputTrace']['rows'] if e[0] <= 21]
projected['diagnosticTraceProjection'] = dict(source=str(raw), sha256=sha(raw), removedKinds=[24, 25])
folder = raw.parent/'original-candidate-event-projection'
folder.mkdir()
projection = folder/'result.json'
projection.write_text(json.dumps(projected)+'\n', encoding='utf8')
original = pathlib.Path('scripts/engine-product/analyze-current-presentation-queue.py').resolve()
subprocess.run([sys.executable, str(original), str(projection)], check=True, stdout=subprocess.DEVNULL)
previous_path = folder/'current-presentation-queue-analysis.json'
previous = read(previous_path)
assert len(previous['negativeControls']) == 6 and len(previous['queueNegativeControls']) == 8
events = r['presentationInputTrace']['rows']
for candidate in candidates:
    start, ready, published = candidate['start'], candidate['ready'], candidate['published']
    submissions = [e for e in events if e[0] == 1 and e[3] == 0 and start <= e[1] <= ready]
    fences = []
    for submission in submissions:
        observed = [e for e in events if e[0] == 2 and e[2] == submission[2] and e[3] in [37146, 37148]]
        validated = [e for e in events if e[0] == 4 and e[2] == submission[2]]
        assert len(observed) == len(validated) == 1
        assert submission[1] <= observed[0][1] <= validated[0][1] <= ready
        fences.append(dict(id=submission[2], submitted=submission[1], observedReady=observed[0][1], validated=validated[0][1]))
    candidate.update(startToReadyMs=ready-start, readyToPublicationMs=published-ready,
                     totalMs=published-start, animationFences=fences)
cohort = []
for old in previous['cohort']:
    commit = next(e for e in events if e[0] == 9 and e[4] == old['inputSequence'])
    target = next(c for c in candidates if c['published'] >= commit[1] and c['tick'] >= commit[3])
    assert target['tick'] == old['publishedTick'] and target['start'] >= commit[1]
    older = [c for c in candidates if c['tick'] < commit[3] and c['published'] >= commit[1] and c['published'] < target['published']]
    before_start_waits = [e for e in events if e[0] == 15 and commit[1] <= e[1] <= target['start']]
    cohort.append(dict(**old, candidate=target, commitToCandidateStartMs=target['start']-commit[1],
        startToReadyMs=target['startToReadyMs'], readyToPublicationMs=target['readyToPublicationMs'],
        olderCandidateSpanMs=sum(c['published']-max(c['start'], commit[1]) for c in older),
        olderCandidates=len(older), mainPendingPollsBeforeStart=len(before_start_waits)))
summary = dict(original=previous['summary'],
    candidatePhases={key: stats([c[key] for c in candidates]) for key in ['startToReadyMs', 'readyToPublicationMs', 'totalMs']},
    inputPhases={key: stats([c[key] for c in cohort]) for key in ['commitToCandidateStartMs', 'startToReadyMs', 'readyToPublicationMs', 'olderCandidateSpanMs']},
    candidateKinds={start: {ready: sum(c['startKind'] == start and c['readyKind'] == ready for c in candidates) for ready in ['task', 'raf']} for start in ['warm-task', 'raf']},
    animationFenceCount={str(n): sum(len(c['animationFences']) == n for c in candidates) for n in sorted(set(len(c['animationFences']) for c in candidates))},
    inputsWithMainPendingPolls=sum(c['mainPendingPollsBeforeStart'] > 0 for c in cohort),
    inputsWithOlderCandidates=sum(c['olderCandidates'] > 0 for c in cohort),
    tailInputs=[c for c in cohort if c['upperBoundMs'] > 100])
paths = [raw, pathlib.Path(__file__).resolve(), projection, previous_path, original,
         pathlib.Path('docs/development/contracts/N08-INPUT-CANDIDATE-BOUNDARIES.json').resolve()]
report = dict(identity='n08-input-candidate-boundaries-analysis/1', status='FULL120_CANDIDATE_PHASES_ATTRIBUTED',
    qualification='NOT_RUN', summary=summary, cohort=cohort, candidates=candidates, initialUnattributed=initial,
    trailingCandidate=trailing, negativeControls=negative,
    originalNegativeControls=previous['negativeControls']+previous['queueNegativeControls'],
    limitations=['Fence observed-ready duration includes scheduling and service; it is not GPU elapsed time.',
                'Ready-to-publication includes subsequent RAF wait and synchronous draw submission, not physical presentation.',
                'Independent phase percentiles must not be added. Original PNG observation and upper bounds remain unchanged.'],
    hashes={str(p): sha(p) for p in paths})
out = raw.parent/'input-candidate-boundaries-analysis.json'
assert not out.exists()
out.write_text(json.dumps(report, indent=2)+'\n', encoding='utf8')
print(json.dumps(dict(path=str(out), summary={k:v for k,v in summary.items() if k != 'tailInputs'}, tailCount=len(summary['tailInputs']), negativeControls=negative)))
