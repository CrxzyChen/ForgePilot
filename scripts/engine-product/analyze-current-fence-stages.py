"""Partition original fence/query/validation intervals without inventing GPU self time."""
import copy
import hashlib
import json
import math
import pathlib
import statistics
import sys

def stats(v):
    v = sorted(v)
    return None if not v else dict(samples=len(v), p50=statistics.median(v), p95=v[math.ceil(len(v)*.95)-1], maximum=v[-1])

def analyze(raw):
    report = raw['fenceStages']
    assert report['identity'] == 'n08-current-fence-stages/2'
    assert report['retired'] and report['overflow'] == report['invalid'] == 0
    assert len(report['rows']) <= 65536 and len(report['fences']) <= 4096
    assert report['characters'] == sum(map(len,report['scopes'])) <= 1048576
    fences = {}
    for meta in report['fences']:
        assert meta['id'] not in fences
        assert type(meta['scope']) is int and 0 <= meta['scope'] < len(report['scopes'])
        assert type(meta['main']) is bool and all(type(meta[k]) is int and meta[k] >= 0 for k in ('tick','sequence'))
        fences[meta['id']] = dict(**meta, polls=[])
    last = -math.inf
    for kind, at, identifier, value in report['rows']:
        assert math.isfinite(at) and at >= last
        last = at
        f = fences[identifier]
        assert 'closed' not in f
        if kind == 1:
            assert not f['leftCensored'] and 'submitted' not in f
            f['submitted'] = at
        elif kind == 2:
            assert 'pollStart' not in f
            f['pollStart'] = at
        elif kind == 3:
            start = f.pop('pollStart')
            assert start <= at and value in (1, 2, 3)
            f['polls'].append(dict(start=start, end=at, status=value))
            if value == 2:
                assert 'ready' not in f
                f['ready'] = at
        elif kind == 4:
            assert 'ready' in f and 'validationStart' not in f
            f['validationStart'] = at
        elif kind == 5:
            assert f['validationStart'] <= at
            f['validationEnd'] = f['closed'] = at
        else:
            assert kind == 6
            f['canceled'] = f['closed'] = at
    assert all('pollStart' not in f for f in fences.values())
    candidates = {}
    for kind, at, tick, sequence, identifier in raw['publicationMilestones']['rows']:
        if kind == 3:
            assert identifier not in candidates
            candidates[identifier] = dict(id=identifier, tick=tick, sequence=sequence, start=at)
        elif kind in (4, 5) or kind == 6 and identifier:
            c = candidates[identifier]
            assert (tick, sequence) == (c['tick'], c['sequence'])
            c[{4:'ready',5:'complete',6:'publication'}[kind]] = at
    keys = {(c['sequence'], c['tick']) for c in candidates.values()}
    ordered = list(candidates.values())
    assert all(a.get('complete', math.inf) <= b['start'] for a,b in zip(ordered,ordered[1:]))
    callbacks = {}
    for kind, at, identifier, arg in raw['candidateGap']['rows']:
        if kind in (1, 5):
            callbacks[identifier] = dict(kind=kind, queued=at, delay=arg)
        elif kind in (2, 3, 4, 6, 7, 8):
            callbacks[identifier][{2:'entered',3:'returned',4:'canceled',6:'entered',7:'returned',8:'canceled'}[kind]] = at
    def exposure(left, right):
        totals = dict(callbackRunning=0, taskBeforeDeadline=0, taskAfterDeadline=0, rafWaitingOnly=0, noObservedHandle=0)
        cuts = {left, right}
        for c in callbacks.values():
            for t in [c['queued'], c['queued']+c['delay'], c.get('entered'), c.get('returned'), c.get('canceled')]:
                if t is not None and left < t < right:
                    cuts.add(t)
        cuts = sorted(cuts)
        for a, b in zip(cuts, cuts[1:]):
            mid = (a+b)/2
            running = any(c.get('entered', math.inf) <= mid < c.get('returned', -math.inf) for c in callbacks.values())
            queued = [c for c in callbacks.values() if c['queued'] <= mid < min(c.get('entered', math.inf), c.get('canceled', math.inf))]
            tasks = [c for c in queued if c['kind'] == 5]
            key = 'callbackRunning' if running else ('taskBeforeDeadline' if mid < tasks[0]['queued']+tasks[0]['delay'] else 'taskAfterDeadline') if tasks else 'rafWaitingOnly' if queued else 'noObservedHandle'
            totals[key] += b-a
        assert abs(sum(totals.values())-(right-left)) < 1e-6
        return totals
    output = []
    for c in candidates.values():
        if 'publication' not in c:
            continue
        assert c['start'] <= c['ready'] <= c['complete'] <= c['publication']
        selected = sorted([f for f in fences.values() if not f['main'] and (f['sequence'], f['tick']) == (c['sequence'], c['tick']) and c['start'] <= f.get('submitted', -math.inf) <= c['ready']], key=lambda f:f.get('submitted', -math.inf))
        assert all(not f['leftCensored'] and 'validationEnd' in f and 'canceled' not in f for f in selected)
        phases = dict(preSubmitMs=0, knownPendingMs=0, readinessUnknownMs=0, readyToValidationMs=0, validationMs=0, afterValidationMs=0)
        unknown_exposure = dict(callbackRunning=0, taskBeforeDeadline=0, taskAfterDeadline=0, rafWaitingOnly=0, noObservedHandle=0)
        cursor = c['start']
        for index, f in enumerate(selected):
            assert cursor <= f['submitted'] <= f['ready'] <= f['validationStart'] <= f['validationEnd'] <= c['ready']
            phases['preSubmitMs' if index == 0 else 'afterValidationMs'] += f['submitted']-cursor
            pending = [p for p in f['polls'] if p['status'] == 1]
            lower = pending[-1]['start'] if pending else f['submitted']
            phases['knownPendingMs'] += lower-f['submitted']
            phases['readinessUnknownMs'] += f['ready']-lower
            phases['readyToValidationMs'] += f['validationStart']-f['ready']
            phases['validationMs'] += f['validationEnd']-f['validationStart']
            for key, value in exposure(lower, f['ready']).items():
                unknown_exposure[key] += value
            cursor = f['validationEnd']
        phases['afterValidationMs' if selected else 'preSubmitMs'] += c['ready']-cursor
        assert abs(sum(phases.values())-(c['ready']-c['start'])) < 1e-6
        raf = [r for r in callbacks.values() if r['kind'] == 1 and r.get('entered', math.inf) <= c['complete'] <= r.get('returned', -math.inf)]
        if not raf:
            assert c['id'] == ordered[0]['id'] and c['complete'] <= min(r['queued'] for r in callbacks.values())
            raf_wait = draw = None  # RAF was queued before observation began.
        else:
            assert len(raf) == 1
            raf_wait = max(0, raf[0]['entered']-c['ready'])
            draw = c['complete']-max(c['ready'], raf[0]['entered'])
            assert abs(raf_wait+draw-(c['complete']-c['ready'])) < 1e-6
        output.append(dict(**c, fences=len(selected), candidateToReadyMs=c['ready']-c['start'], phases=phases, unknownExposure=unknown_exposure, readyToRafMs=raf_wait, rafDrawAfterReadyMs=draw, candidateToPublicationMs=c['publication']-c['start']))
    assert output
    tail = sorted(output, key=lambda c:c['candidateToPublicationMs'])[-6:]
    animation = [f for f in fences.values() if not f['main']]
    def means(rows, group):
        return {k:statistics.mean(r[group][k] for r in rows) for k in rows[0][group]}
    publications = [c['publication'] for c in output]
    return dict(candidates=output, completeCandidates=len(output), repeatedCandidateOccurrences=len(candidates)-len(keys), leftCensoredRafCandidates=[c['id'] for c in output if c['readyToRafMs'] is None], openCandidates=[c for c in candidates.values() if 'publication' not in c], fenceCounts=dict(total=len(fences), animation=len(animation), main=sum(f['main'] for f in fences.values()), leftCensored=sum(f['leftCensored'] for f in fences.values()), open=sum('closed' not in f for f in fences.values()), canceled=sum('canceled' in f for f in fences.values())), unjoinedAnimation=[f for f in animation if (f['sequence'],f['tick']) not in keys], phases={k:stats([c['phases'][k] for c in output]) for k in output[0]['phases']}, queryDurationMs=stats([p['end']-p['start'] for f in animation for p in f['polls']]), validationMs=stats([f['validationEnd']-f['validationStart'] for f in animation if 'validationEnd' in f]), candidateToReadyMs=stats([c['candidateToReadyMs'] for c in output]), readyToRafMs=stats([c['readyToRafMs'] for c in output if c['readyToRafMs'] is not None]), rafDrawAfterReadyMs=stats([c['rafDrawAfterReadyMs'] for c in output if c['rafDrawAfterReadyMs'] is not None]), candidateToPublicationMs=stats([c['candidateToPublicationMs'] for c in output]), publicationIntervalsMs=stats([b-a for a,b in zip(publications,publications[1:])]), slowestSix=tail, slowestSixPhaseMeans=means(tail,'phases'), slowestSixUnknownExposureMeans=means(tail,'unknownExposure'))

if __name__ == '__main__':
    path = pathlib.Path(sys.argv[1]).resolve()
    raw = json.loads(path.read_text(encoding='utf8'))
    assert raw['status'] == 'PASS'
    result = analyze(raw)
    controls = []
    changes = [
        ('overflow', lambda r:r['fenceStages'].__setitem__('overflow',1)),
        ('nonmonotonic-time', lambda r:r['fenceStages']['rows'][-1].__setitem__(1,-1)),
        ('foreign-fence-id', lambda r:r['fenceStages']['rows'][0].__setitem__(2,999999)),
        ('missing-query-start', lambda r:r['fenceStages'].__setitem__('rows',[x for i,x in enumerate(r['fenceStages']['rows']) if i != next(j for j,y in enumerate(r['fenceStages']['rows']) if y[0]==2)])),
        ('missing-validation-start', lambda r:r['fenceStages'].__setitem__('rows',[x for i,x in enumerate(r['fenceStages']['rows']) if i != next(j for j,y in enumerate(r['fenceStages']['rows']) if y[0]==4)])),
        ('wrong-identity-accounting', lambda r:r['fenceStages'].__setitem__('characters',0)),
    ]
    for name, mutate in changes:
        bad = copy.deepcopy(raw)
        mutate(bad)
        try:
            analyze(bad)
        except (AssertionError, KeyError, ValueError):
            controls.append(name)
        else:
            raise AssertionError(name)
    hashes = {}
    for p in [path,pathlib.Path(__file__).resolve(),pathlib.Path('docs/development/contracts/N08-CURRENT-FENCE-STAGES-v2.json').resolve(),path.parent/'input-latency-analysis.json',path.parent/'input-publication-milestones-analysis.json',path.parent/'input-candidate-gap-analysis.json']:
        with p.open('rb') as f:
            hashes[str(p)] = hashlib.file_digest(f,'sha256').hexdigest()
    record = dict(identity='n08-current-fence-stages-analysis/1',status='VALIDATED_EXISTING_QUERY_AND_VALIDATION_INTERVALS',qualification='NOT_RUN',raw=str(path),negativeControls=controls,limitations=['No extra GL queries; readiness remains interval-censored. Unknown interval is not GPU self time.','Wall call durations include preemption/GC; instrumentation may perturb diagnostic latency. Independent P95s must not be added.','Candidate-tail cohort differs from input-tail cohort. Partial boundary candidates/fences retained explicitly.'],**result,hashes=hashes)
    out=path.parent/'current-fence-stages-analysis.json'
    assert not out.exists()
    out.write_text(json.dumps(record,indent=2)+'\n',encoding='utf8')
    print(json.dumps({k:v for k,v in record.items() if k not in ['candidates','slowestSix','hashes','unjoinedAnimation']}))
