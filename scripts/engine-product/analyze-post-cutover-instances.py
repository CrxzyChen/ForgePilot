"""Pair preparation instances and existing fences without assuming tick uniqueness."""
import collections
import copy
import hashlib
import json
import math
import pathlib
import sys


def read(path):
    return json.loads(pathlib.Path(path).read_text(encoding='utf-8-sig'))


def stats(values):
    values = sorted(values)
    return dict(samples=len(values), totalMs=sum(values), meanMs=sum(values)/len(values),
                p50Ms=values[math.ceil(len(values)*.5)-1], p95Ms=values[math.ceil(len(values)*.95)-1],
                maxMs=values[-1]) if values else None


def analyze(raw):
    assert raw['status'] == 'PASS'
    scalar = raw['presentationInputTrace']
    trace = scalar['instances']
    assert scalar['overflow'] == trace['overflow'] == 0
    assert trace['version'] == 'n08-presentation-instance-trace/1' and trace['active'] == 0
    assert 0 < len(trace['rows']) <= 32768
    instances, fences = {}, {}
    active, previous_at = None, -math.inf
    for row in trace['rows']:
        assert len(row) == 6 and all(isinstance(v, (int, float)) and math.isfinite(v) for v in row)
        kind, at, ident, a, b, c = row
        assert at >= previous_at and ident > 0 and int(ident) == ident
        previous_at = at
        if kind == 1:
            assert ident == len(instances)+1 and c in (0, 1, 2)
            assert 0 <= a <= raw['pause']['tick'] and int(a) == a and b >= 0 and int(b) == b
            if c == 2 and instances:
                previous = instances[len(instances)]
                assert 'canceledAt' in previous and previous['canceledAt'] <= at
                assert previous['steps'] and previous['steps'][-1]['stage'] == 2
            instances[ident] = dict(id=ident, startedAt=at, tick=a, sequence=b, origin=c, steps=[], fences=[])
            continue
        assert ident in instances
        frame = instances[ident]
        assert 'publishedAt' not in frame and 'canceledAt' not in frame
        if kind == 2:
            assert active is None
            assert not frame['steps'] or frame['steps'][-1]['stage'] in (0, 1)
            active = (ident, at)
        elif kind == 3:
            assert active is not None and active[0] == ident and at >= active[1] and a in (0, 1, 2, 3)
            frame['steps'].append(dict(start=active[1], end=at, stage=a))
            active = None
        elif kind == 4:
            assert active is None
            frame['canceledAt'] = at
        elif kind == 5:
            assert active is None and frame['steps'] and frame['steps'][-1]['stage'] == 2
            frame['publishedAt'] = at
        elif kind == 6:
            assert a > 0 and int(a) == a and a not in fences and b in (0, 1)
            if b == 0:
                assert active is not None and active[0] == ident
            else:
                assert active is None and frame['steps'] and frame['steps'][-1]['stage'] == 2
            fence = dict(id=a, instance=ident, role=b, boundAt=at)
            fences[a] = fence
            frame['fences'].append(fence)
        else:
            raise AssertionError('INSTANCE_KIND')
    assert active is None and len(instances) == trace['created']
    submissions = {r[2]: r for r in scalar['rows'] if r[0] == 1}
    assert len(submissions) == sum(r[0] == 1 for r in scalar['rows'])
    polls = collections.defaultdict(list)
    for row in scalar['rows']:
        if row[0] == 2:
            polls[row[2]].append(row)
    for ident, fence in fences.items():
        assert ident in submissions
        submitted = submissions[ident]
        frame = instances[fence['instance']]
        assert submitted[3] == fence['role']
        assert frame['startedAt'] <= submitted[1] <= fence['boundAt']
        ready = [r for r in polls[ident] if r[3] in (37146, 37148)]
        assert all(r[3] in (37146, 37147, 37148) and r[1] >= submitted[1] for r in polls[ident])
        fence.update(submittedAt=submitted[1], readyAt=ready[0][1] if ready else None,
                     observedReadyAfterMs=ready[0][1]-submitted[1] if ready else None,
                     pendingPolls=sum(r[3] == 37147 for r in polls[ident]))
    completed, canceled, intervals, paired_publications = [], [], [], set()
    for frame in instances.values():
        if 'publishedAt' not in frame and 'canceledAt' not in frame:
            continue
        ident, steps = frame['id'], frame['steps']
        published = 'publishedAt' in frame
        ended = frame['publishedAt'] if published else frame['canceledAt']
        assert steps and ended >= steps[-1]['end']
        assert sum(f['role'] == 1 for f in frame['fences']) == (1 if published else 0)
        if published:
            publication = next((r for r in scalar['rows'] if r[0] == 14 and r[1] >= frame['publishedAt']), None)
            assert publication and publication[3] == frame['tick'] and publication[1] not in paired_publications
            paired_publications.add(publication[1])
        parts = [dict(kind='beforeFirstStep', start=frame['startedAt'], end=steps[0]['start'])]
        for i, step in enumerate(steps):
            parts.append(dict(kind='activeStep', start=step['start'], end=step['end']))
            if i+1 < len(steps):
                assert step['stage'] in (0, 1)
                if step['stage'] == 1:
                    assert steps[i+1]['stage'] == 2
                parts.append(dict(kind='suspendedPreparation' if step['stage'] == 0 else 'readyForRaf',
                                  start=step['end'], end=steps[i+1]['start']))
        parts.append(dict(kind='afterFinalStep', start=steps[-1]['end'], end=ended))
        assert all(p['end'] >= p['start'] for p in parts)
        totals = collections.Counter()
        for part in parts:
            totals[part['kind']] += part['end']-part['start']
            intervals.append(dict(instance=ident, **part))
        lifetime = ended-frame['startedAt']
        assert abs(sum(totals.values())-lifetime) < 1e-7
        (completed if published else canceled).append(dict(**frame, lifetimeMs=lifetime, phaseMs=dict(totals)))
    assert completed
    between, unmatched = [], []
    ordered = list(instances.values())
    for previous, frame in zip(ordered, ordered[1:]):
        if 'canceledAt' in previous:
            assert frame['startedAt'] >= previous['canceledAt']
            intervals.append(dict(instance=frame['id'],kind='betweenInstancesAfterCancellation',start=previous['canceledAt'],end=frame['startedAt']))
            continue
        if 'publishedAt' not in previous:
            unmatched.append(dict(previous=previous['id'], next=frame['id'], reason='PREVIOUS_NOT_PUBLISHED'))
            continue
        assert frame['startedAt'] >= previous['publishedAt']
        main = next(f for f in previous['fences'] if f['role'] == 1)
        start, end, ready = previous['publishedAt'], frame['startedAt'], main['readyAt']
        assert ready is not None and start <= ready <= end
        between.append(dict(previous=previous['id'], next=frame['id'], start=start, end=end,
                            waitMs=end-start, untilMainObservedReadyMs=ready-start,
                            afterMainObservedReadyMs=end-ready))
        intervals.append(dict(instance=frame['id'], kind='betweenInstancesBeforeReady', start=start, end=ready))
        intervals.append(dict(instance=frame['id'], kind='betweenInstancesAfterReady', start=ready, end=end))
    kinds = ['beforeFirstStep', 'activeStep', 'suspendedPreparation', 'readyForRaf', 'afterFinalStep']
    return dict(created=len(instances), published=len(completed), canceled=sum('canceledAt' in f for f in instances.values()),
                trailing=[f for f in instances.values() if 'publishedAt' not in f and 'canceledAt' not in f],
                untrackedBoundarySteps=trace['untrackedSteps'],
                unassociatedFenceIds=sorted(set(submissions)-set(fences)),
                repeatedTickInstances=sum(n-1 for n in collections.Counter(f['tick'] for f in instances.values()).values()),
                lifetimeMs=stats([f['lifetimeMs'] for f in completed]),
                phases={k: stats([f['phaseMs'].get(k, 0) for f in completed]) for k in kinds},
                betweenInstances={k: stats([r[k] for r in between]) for k in ('waitMs', 'untilMainObservedReadyMs', 'afterMainObservedReadyMs')},
                fenceRoles={str(role): stats([f['observedReadyAfterMs'] for f in fences.values() if f['role'] == role and f['readyAt'] is not None]) for role in (0, 1)},
                frames=completed, canceledFrames=canceled, intervals=intervals, between=between, unmatchedBetween=unmatched)


if __name__ == '__main__':
    path = pathlib.Path(sys.argv[1]).resolve()
    raw = read(path)
    result = analyze(raw)
    negative = []
    rows = lambda r: r['presentationInputTrace']['instances']['rows']
    for name, mutate in [
        ('missing-start', lambda r: rows(r).remove(next(v for v in rows(r) if v[0] == 1))),
        ('duplicate-instance', lambda r: rows(r).insert(0, copy.deepcopy(next(v for v in rows(r) if v[0] == 1)))),
        ('wrong-fence-role', lambda r: next(v for v in rows(r) if v[0] == 6).__setitem__(4, 9)),
        ('missing-main-association', lambda r: rows(r).remove(next(v for v in rows(r) if v[0] == 6 and v[4] == 1))),
        ('missing-step-entry', lambda r: rows(r).remove(next(v for v in rows(r) if v[0] == 2))),
        ('wrong-tick', lambda r: next(v for v in rows(r) if v[0] == 1).__setitem__(3, 999999)),
        ('unknown-stage', lambda r: next(v for v in rows(r) if v[0] == 3).__setitem__(3, 9)),
        ('overflow', lambda r: r['presentationInputTrace']['instances'].__setitem__('overflow', 1)),
        ('wrong-created-count', lambda r: r['presentationInputTrace']['instances'].__setitem__('created', 0)),
        ('backward-time', lambda r: rows(r)[2].__setitem__(1, -1)),
    ]:
        broken = copy.deepcopy(raw)
        mutate(broken)
        try:
            analyze(broken)
        except AssertionError:
            negative.append(name)
        else:
            raise AssertionError(name)
    files = [path, pathlib.Path(__file__).resolve(), pathlib.Path('docs/development/contracts/N08-POST-CUTOVER-INSTANCE-ANALYSIS.json').resolve()]
    record = dict(identity='n08-presentation-instances-analysis/1', status='ACTUAL_INSTANCE_AND_FENCE_PAIRS_MEASURED',
                  qualification='NOT_RUN', raw=str(path), negativeControls=negative, **result,
                  limitations=['Generator active wall time includes native/driver/GC work; it is not exclusive JavaScript CPU.',
                               'Suspension and main observed-ready intervals include scheduling; they do not measure actual GPU completion time.',
                               'Publication is the GL/renderer boundary, not compositor or physical scanout.',
                               'Diagnostic tracing adds cost. These distributions are not ordinary performance qualification.'],
                  hashes={str(p): hashlib.sha256(p.read_bytes()).hexdigest() for p in files})
    out = path.parent/'presentation-instances-analysis.json'
    with out.open('x', encoding='utf-8') as stream:
        json.dump(record, stream, indent=2)
    print(json.dumps(dict(path=str(out), **{k: result[k] for k in ('created', 'published', 'canceled', 'repeatedTickInstances', 'untrackedBoundarySteps', 'unassociatedFenceIds', 'lifetimeMs', 'phases', 'betweenInstances', 'fenceRoles')}, negativeControls=negative)))
