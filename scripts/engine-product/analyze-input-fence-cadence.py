"""Describe observed fence polling gaps; never infer unobserved GPU completion."""
import hashlib
import json
import math
import pathlib
import statistics
import sys


def sha(p):
    return hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()


def stats(values):
    a = sorted(values)
    return dict(samples=len(a), p50=statistics.median(a), p95=a[math.ceil(len(a)*.95)-1], maximum=a[-1]) if a else dict(samples=0)


path = pathlib.Path(sys.argv[1]).resolve()
raw = json.loads(path.read_text(encoding='utf8'))
stages_path = path.parent / 'input-tail-stage-analysis.json'
stages = json.loads(stages_path.read_text(encoding='utf8'))
assert stages['status'] == 'ALL120_STAGES_VALIDATED' and len(stages['negativeControls']) == 3
for p, h in stages['hashes'].items():
    assert sha(p) == h, p
trace = raw['presentationInputTrace']
assert trace['overflow'] == 0
rows = trace['rows']
fences, active, created_in_draw = {}, None, []
for kind, time, identity, value, extra in rows:
    if kind in (5, 7):
        assert active is None
        active = 'draw' if kind == 5 else 'task'
        if kind == 5:
            created_in_draw = []
    elif kind in (6, 8):
        assert active == ('draw' if kind == 6 else 'task')
        if kind == 6 and extra == 0 and created_in_draw:
            fences[created_in_draw[-1]]['role'] = 'main'
        active = None
    elif kind == 1:
        assert identity not in fences
        fences[identity] = dict(id=identity, created=time, role='animation', polls=[])
        if active == 'draw':
            created_in_draw.append(identity)
    elif kind == 2:
        if identity not in fences:
            continue  # Already in flight when trace begins.
        assert value in (37146, 37147, 37148) and active in ('task', 'draw')
        fences[identity]['polls'].append(dict(time=time, status=value, callback=active, elapsed=extra))
completed = []
for fence in fences.values():
    polls = fence['polls']
    if not polls or polls[-1]['status'] == 37147:
        continue  # Still in flight when trace ends, not a failed completion.
    assert all(p['status'] == 37147 for p in polls[:-1])
    ready = polls[-1]
    previous = polls[-2] if len(polls) > 1 else None
    completed.append(dict(id=fence['id'], role=fence['role'], polls=len(polls),
        observedCompletionMs=ready['time']-fence['created'], readyCallback=ready['callback'],
        lastPendingToReadyGapMs=ready['time']-previous['time'] if previous else None,
        lastPendingCallback=previous['callback'] if previous else None))
summary = {}
for role in ('main', 'animation'):
    group = [f for f in completed if f['role'] == role]
    gaps = [f['lastPendingToReadyGapMs'] for f in group if f['lastPendingToReadyGapMs'] is not None]
    summary[role] = dict(completed=len(group), observedCompletionMs=stats([f['observedCompletionMs'] for f in group]),
        lastPendingToReadyGapMs=stats(gaps),
        readyInDraw=sum(f['readyCallback'] == 'draw' for f in group),
        taskPendingToDrawReadyOver8ms=sum(f['lastPendingCallback'] == 'task' and f['readyCallback'] == 'draw' and (f['lastPendingToReadyGapMs'] or 0)>8 for f in group))
record = dict(identity='n08-input-fence-cadence/1', status='OBSERVED_CALLBACK_GAPS_ONLY', raw=str(path),
    scope='Main fences identified by final fence creation inside a successful draw callback; other newly observed fences are animation. Completion is first observed readiness, not hardware completion. A gap does not prove earlier polling would help. Boundary in-flight fences are excluded explicitly.',
    observedFences=len(fences), incompleteAtEnd=len(fences)-len(completed), summary=summary, completed=completed,
    hashes={str(p):sha(p) for p in [path, stages_path, pathlib.Path(__file__).resolve()]})
out = path.parent / 'input-fence-cadence.json'
assert not out.exists()
out.write_text(json.dumps(record, indent=2)+'\n', encoding='utf8')
print(json.dumps({k:v for k,v in record.items() if k not in ('completed', 'hashes')}))
