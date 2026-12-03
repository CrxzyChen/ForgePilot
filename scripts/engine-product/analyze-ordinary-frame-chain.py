"""Reconstruct exact candidate timelines; observed fences are not GPU self-time."""
import copy
import hashlib
import json
import math
import statistics
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path.cwd()
BASE = ROOT / 'artifacts/engine-product/N08'
PATHS = [BASE / 'studio-engine-profile-prepared-CIrYiG/capture-1FDi0Z/result.json',
         BASE / 'studio-engine-profile-prepared-K60KSN/capture-k0rODQ/result.json']


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8-sig'))


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def stats(values):
    values = sorted(values)
    assert values and all(math.isfinite(x) and x >= -1e-6 for x in values)
    return dict(count=len(values), mean=statistics.mean(values), median=statistics.median(values),
                p95=values[math.ceil(len(values) * .95) - 1], maximum=values[-1])


def analyze(raw):
    assert raw['status'] == 'PASS' and raw['sourcePreserved']
    assert raw['exit'] == dict(code=0, signal=None) and raw['retirement'] == dict(checked=11, alive=[])
    assert len(raw['negativeControls']) == len(set(raw['negativeControls'])) == 12
    assert raw['measurement']['profile']['objects'] == 1198
    assert raw['measurement']['profile']['rendererBackend'] == 'direct'
    assert raw['draws']['failedDraws'] == 0 and len(raw['draws']['frames']) == 4200
    assert len(raw['runningProcesses']['nativeIdentities']) == 1
    assert '--run-loop' in raw['runningProcesses']['nativeIdentities'][0]['args']
    trace = raw['frameChain']
    assert trace['identity'] == 'n08-ordinary-frame-chain/1' and trace['overflow'] == 0
    assert trace['window'] == [600, 1202] and trace['published'] >= 1202
    rows = trace['rows']
    assert 0 < len(rows) <= 131072
    assert all(len(r) == 5 and isinstance(r[1], str) and
               all(isinstance(r[i], (int, float)) and math.isfinite(r[i]) for i in [0, 2, 3, 4]) for r in rows)
    assert all(a[0] <= b[0] for a, b in zip(rows, rows[1:]))
    assert all(r[4] in [37146, 37147, 37148] for r in rows if r[1] == 'fence-poll')
    meta = {r[0]: r[1:] for r in trace['meta']}
    assert len(meta) == len(trace['meta']) == 602
    by_candidate, fences = defaultdict(list), defaultdict(list)
    publications = []
    for r in rows:
        by_candidate[r[2]].append(r)
        if r[1] in ['fence-submit', 'fence-poll', 'validate-start', 'validate-end']:
            fences[r[3]].append(r)
        if r[1] == 'publish':
            publications.append(r)
    assert len(publications) == 602 and len({r[2] for r in publications}) == 602
    assert {r[2] for r in publications} == set(meta)
    # Confirm each candidate publication belongs to the actual ordinary Game draw.
    frames = raw['draws']['frames']
    for r in publications:
        matched = [f for f in frames if f['drawStartMs'] <= r[0] <= f['drawEndMs'] and
                   not f['reusedPixels'] and f['tick'] == meta[r[2]][0]]
        assert len(matched) == 1, ('AMBIGUOUS_GAME_PUBLICATION', r, matched)

    def one(events, kind):
        found = [r for r in events if r[1] == kind]
        assert len(found) == 1, (kind, len(found))
        return found[0]

    def completed_fence(fid):
        events = fences[fid]
        submit = one(events, 'fence-submit')
        start, end = one(events, 'validate-start'), one(events, 'validate-end')
        polls = [r for r in events if r[1] == 'fence-poll']
        assert polls and all(r[4] == 37147 for r in polls[:-1])
        assert polls[-1][4] in [37146, 37148]
        assert submit[0] <= polls[0][0] <= polls[-1][0] <= start[0] <= end[0]
        return dict(submit=submit[0], signal=polls[-1][0], validationStart=start[0],
                    end=end[0], polls=len(polls),
                    lastPending=polls[-2][0] if len(polls) > 1 else None)

    cycles = []
    for previous, published in zip(publications, publications[1:]):
        cid = published[2]
        events = by_candidate[cid]
        starts = [r for r in events if r[1] == 'step-start']
        ends = [r for r in events if r[1] == 'step-end']
        assert len(starts) == len(ends) >= 2
        assert all(a[0] <= b[0] and a[3] == b[3] for a, b in zip(starts, ends))
        assert all(a[0] <= b[0] for a, b in zip(ends, starts[1:]))
        assert ends[-1][4] == 2 and ends[-2][4] == 1
        assert all(r[4] == 0 for r in ends[:-2])
        assert starts[-1][3] == 1  # visible draw remains in RAF
        old_events = by_candidate[previous[2]]
        old_main = [r for r in old_events if r[1] == 'fence-submit' and r[4] == 1]
        assert len(old_main) == 1
        main = completed_fence(old_main[0][3])
        prior_ready = one(old_events, 'prior-ready')[0]
        assert previous[0] <= main['signal'] <= main['end'] <= prior_ready <= starts[0][0]
        phases = dict(
            priorMainObservedWait=main['signal']-previous[0],
            priorMainPostSignalChecks=prior_ready-main['signal'],
            admissionAfterMainReady=starts[0][0]-prior_ready,
            preparationActive=sum(b[0]-a[0] for a, b in zip(starts[:-1], ends[:-1])),
            preparationYieldWait=sum(b[0]-a[0] for a, b in zip(ends[:-2], starts[1:-1])),
            readyToRafDraw=starts[-1][0]-ends[-2][0],
            drawSubmission=ends[-1][0]-starts[-1][0],
            publicationBookkeeping=published[0]-ends[-1][0])
        interval = published[0]-previous[0]
        assert all(x >= -1e-6 for x in phases.values())
        assert abs(sum(phases.values())-interval) < 1e-6
        animation = [completed_fence(r[3]) for r in events if r[1] == 'fence-submit' and r[4] == 0]
        certificates = [r for r in events if r[1] == 'certificate-start']
        certificate_ends = [r for r in events if r[1] == 'certificate-end']
        assert len(animation) == len(certificates) == len(certificate_ends)
        assert len(animation) <= 1  # fail on an unmodeled multi-fence chain
        for a, b in zip(certificates, certificate_ends):
            assert a[0] <= b[0] and a[3] == b[3] == 49152
            assert a[4] == 128 and b[4] == 384
        cycles.append(dict(candidate=cid, tick=meta[cid][0], intervalMs=interval, phases=phases,
                           preparationOrigin=starts[0][3], steps=len(starts), main=main,
                           animation=animation,
                           certificateCpuMs=sum(b[0]-a[0] for a, b in zip(certificates, certificate_ends))))
    assert len(cycles) == 601
    groups = {}
    for name, selected in [('all', cycles), ('withAnimation', [c for c in cycles if c['animation']]),
                            ('withoutAnimation', [c for c in cycles if not c['animation']])]:
        assert selected
        groups[name] = dict(intervalMs=stats([c['intervalMs'] for c in selected]),
                            phasesMs={key: stats([c['phases'][key] for c in selected]) for key in cycles[0]['phases']},
                            firstStepOrigins=dict(Counter(c['preparationOrigin'] for c in selected)))
    animations = [c['animation'][0] for c in cycles if c['animation']]
    animation_stats = dict(
        observedWaitMs=stats([a['signal']-a['submit'] for a in animations]),
        postSignalGlChecksMs=stats([a['validationStart']-a['signal'] for a in animations]),
        validateMs=stats([a['end']-a['validationStart'] for a in animations]),
        pollCount=dict(Counter(a['polls'] for a in animations)),
        certificateCpuMs=stats([c['certificateCpuMs'] for c in cycles if c['animation']]))
    return dict(groups=groups, animation=animation_stats, cycles=cycles,
                events=dict(Counter(r[1] for r in rows)), publicationsMatchedToGameDraws=602,
                qualification='NOT_RUN', interpretation='Observed completion includes queue and callback delay; not GPU self-time.')


if __name__ == '__main__':
    raws = list(map(read, PATHS))
    outputs = list(map(analyze, raws))
    negative = []
    for name, mutate in [
        ('overflow', lambda r: r['frameChain'].update(overflow=1)),
        ('missing-publication', lambda r: r['frameChain']['rows'].pop(next(i for i, e in enumerate(r['frameChain']['rows']) if e[1] == 'publish'))),
        ('duplicate-candidate', lambda r: r['frameChain']['meta'].__setitem__(1, r['frameChain']['meta'][0])),
        ('nonfinite-clock', lambda r: r['frameChain']['rows'][3].__setitem__(0, math.nan)),
        ('wrong-game-tick', lambda r: r['frameChain']['meta'][2].__setitem__(1, 999999)),
        ('unretired-process', lambda r: r['retirement']['alive'].append(1)),
        ('missing-original-negative', lambda r: r['negativeControls'].pop()),
        ('false-fence-success', lambda r: next(e for e in r['frameChain']['rows'] if e[1] == 'fence-poll' and e[4] != 37147).__setitem__(4, 0)),
        ('missing-step-end', lambda r: r['frameChain']['rows'].pop(next(i for i, e in enumerate(r['frameChain']['rows']) if e[1] == 'step-end' and e[2] == r['frameChain']['meta'][1][0]))),
        ('publication-outside-raf', lambda r: next(e for e in r['frameChain']['rows'] if e[1] == 'step-start' and e[3] == 1 and e[2] == r['frameChain']['meta'][1][0]).__setitem__(3, 2)),
        ('missing-main-fence', lambda r: r['frameChain']['rows'].pop(next(i for i, e in enumerate(r['frameChain']['rows']) if e[1] == 'fence-submit' and e[4] == 1))),
        ('wrong-vertex-load', lambda r: next(e for e in r['frameChain']['rows'] if e[1] == 'certificate-start').__setitem__(3, 1)),
    ]:
        damaged = copy.deepcopy(raws[1]); mutate(damaged)
        try:
            analyze(damaged)
        except AssertionError:
            negative.append(name)
        else:
            raise AssertionError('CORRUPTION_ACCEPTED:'+name)
    output = BASE/'ordinary-frame-chain-analysis.json'
    bindings = {str(p): sha(p) for p in PATHS + [Path(__file__), ROOT/'docs/development/contracts/N08-ORDINARY-FRAME-CHAIN.json']}
    output.write_text(json.dumps(dict(identity='n08-ordinary-frame-chain-analysis/1', arms=outputs,
                                     bindings=bindings, negativeControls=negative,
                                     decision='DIAGNOSTIC_ONLY_NO_ADOPTION', qualification='NOT_RUN'), ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps(dict(result=str(output), groups=[r['groups'] for r in outputs],
                          animation=[r['animation'] for r in outputs], negativeControls=negative), indent=2))
