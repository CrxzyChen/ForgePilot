"""Join exact input/candidate identities; bound cross-clock pixel relationships."""
import copy
import hashlib
import json
import math
import pathlib
import statistics
import sys


def stats(values):
    values = sorted(values)
    if not values:
        return None
    return dict(samples=len(values), p50=statistics.median(values),
                p95=values[math.ceil(len(values)*.95)-1], maximum=values[-1])


def analyze(raw):
    assert raw['status'] == 'PASS' and len(raw['inputs']) == len(raw['inputRendererTimes']) == 120
    trace = raw['publicationMilestones']
    assert trace['version'] == 'n08-input-publication-milestones/1'
    assert trace['retired'] is True and trace['overflow'] == trace['invalid'] == 0
    rows = trace['rows']
    assert 0 < len(rows) <= 8192
    candidates = {}
    last = -math.inf
    for row in rows:
        assert len(row) == 5 and row[0] in range(1, 7)
        kind, at, tick, sequence, identity = row
        assert math.isfinite(at) and at >= last
        last = at
        assert all(type(v) is int and v >= 0 for v in (tick, sequence, identity))
        if kind == 3:
            assert identity > 0 and identity not in candidates
            candidates[identity] = {3: row}
        elif kind in (4, 5) or kind == 6 and identity:
            assert identity in candidates
            c = candidates[identity]
            assert kind not in c and kind-1 in c
            assert row[2:4] == c[3][2:4] and at >= c[kind-1][1]
            c[kind] = row
    for partial in trace['open']:
        c = candidates[partial['id']]
        assert 5 not in c and partial['tick'] == c[3][2] and partial['sequence'] == c[3][3]
        assert partial['ready'] == (4 in c)
    per_input = []
    phase_names = ['inputToStoreMs', 'storeToCommittedFrameMs', 'frameToCandidateMs',
                   'candidateToReadyMs', 'readyToTransactionCompleteMs', 'completeToPublicationMs']
    for i, (sample, clock) in enumerate(zip(raw['inputs'], raw['inputRendererTimes'])):
        assert sample['index'] == i and clock['tick'] == sample['ack']['tick']
        assert clock['started'] <= clock['ended'] and sample['startedAt'] <= sample['ackedAt']
        stores = [r for r in rows if r[0] == 1 and r[4] == sample['ack']['inputSequence']]
        assert len(stores) == 1, (i, 'input identity')
        store = stores[0]
        assert store[2] > sample['ack']['tick'] and store[1] >= clock['started']-.2
        published = [r for r in rows if r[0] == 6 and r[4] and r[2] >= store[2] and r[1] >= clock['started']]
        assert published, (i, 'published input frame')
        publication = published[0]
        candidate = candidates[publication[4]]
        start, ready, complete = (candidate[k] for k in (3, 4, 5))
        frames = [r for r in rows if r[0] == 2 and r[2:4] == start[2:4] and r[1] <= start[1]]
        assert frames, (i, 'exact committed frame')
        frame = frames[-1]
        times = [clock['started'], store[1], frame[1], start[1], ready[1], complete[1], publication[1]]
        ordered = all(a <= b for a, b in zip(times, times[1:]))
        phases = dict(zip(phase_names, (b-a for a, b in zip(times, times[1:])))) if ordered else None
        if phases:
            assert abs(sum(phases.values())-(publication[1]-clock['started'])) < 1e-6
        # The collector starts before renderer command entry and receives its
        # result after renderer command exit. Use an interval, never one offset.
        offset_low = sample['startedAt']-clock['started']-.2
        offset_high = sample['ackedAt']-clock['ended']+.2
        assert offset_low <= offset_high, (i, 'clock envelope')
        publish_bounds = [publication[1]+offset_low, publication[1]+offset_high]
        attempts = []
        for n, attempt in enumerate(sample['attempts']):
            assert attempt['startedAt'] <= attempt['receivedAt'] <= attempt['completedAt']
            relation = 'after-js-publication' if attempt['startedAt'] > publish_bounds[1] else (
                'before-js-publication' if attempt['completedAt'] < publish_bounds[0] else 'overlap-or-clock-ambiguous')
            attempts.append(dict(index=n, accepted=n == len(sample['attempts'])-1,
                                 relation=relation, startedAt=attempt['startedAt'], completedAt=attempt['completedAt']))
        assert sample['accepted'] == sample['attempts'][-1]
        receipt = sample['accepted']['completedAt']
        assert receipt >= publish_bounds[0], (i, 'pixel receipt before draw publication')
        per_input.append(dict(index=i, upperBoundMs=sample['upperBoundMs'], inputSequence=sample['ack']['inputSequence'],
            appliedTick=store[2], candidateId=publication[4], drawnTick=publication[2], drawnSequence=publication[3],
            rendererTimes=dict(zip(['input', 'store', 'frame', 'candidate', 'ready', 'complete', 'publication'], times)),
            orderedSerialChain=ordered, serialPhases=phases, inputToPublicationMs=publication[1]-clock['started'],
            offsetBoundsMs=[offset_low, offset_high], collectorPublicationBoundsMs=publish_bounds,
            receiptMinusJsPublicationBoundsMs=[receipt-publish_bounds[1], receipt-publish_bounds[0]], attempts=attempts,
            staleCaptureRequestsDefinitelyAfterPublication=sum(not a['accepted'] and a['relation']=='after-js-publication' for a in attempts)))
    ordered = [r for r in per_input if r['orderedSerialChain']]
    tail = sorted(per_input, key=lambda r: r['upperBoundMs'])[-6:]
    return dict(samples=per_input, traceRows=len(rows), candidateCount=len(candidates),
                completeCandidateCount=sum(6 in c for c in candidates.values()), open=trace['open'],
                eventCounts={str(k): sum(r[0] == k for r in rows) for k in range(1, 7)},
                orderedSerialInputs=len(ordered), unorderedInputs=[r['index'] for r in per_input if not r['orderedSerialChain']],
                stages={k: stats([r['serialPhases'][k] for r in ordered]) for k in phase_names},
                inputToPublicationMs=stats([r['inputToPublicationMs'] for r in per_input]),
                staleRequestsAfterPublication=sum(r['staleCaptureRequestsDefinitelyAfterPublication'] for r in per_input),
                inputsWithStaleRequestsAfterPublication=sum(r['staleCaptureRequestsDefinitelyAfterPublication'] > 0 for r in per_input),
                slowestSix=tail,
                slowestSixPhaseMeans={k: statistics.mean(r['serialPhases'][k] for r in tail) for k in phase_names} if all(r['serialPhases'] for r in tail) else None)


path = pathlib.Path(sys.argv[1]).resolve()
raw = json.loads(path.read_text(encoding='utf8'))
result = analyze(raw)
controls = []
last_candidate = result['samples'][-1]['candidateId']
for name, mutate in [
    ('wrong-input-sequence', lambda r: r['inputs'][-1]['ack'].__setitem__('inputSequence', 999999)),
    ('missing-ready', lambda r: r['publicationMilestones'].__setitem__('rows', [x for x in r['publicationMilestones']['rows'] if not (x[0] == 4 and x[4] == last_candidate)])),
    ('foreign-candidate', lambda r: next(x for x in r['publicationMilestones']['rows'] if x[0] == 6 and x[4]).__setitem__(4, 999999)),
    ('nonmonotonic-clock', lambda r: r['publicationMilestones']['rows'][-1].__setitem__(1, -1)),
    ('overflow', lambda r: r['publicationMilestones'].__setitem__('overflow', 1)),
    ('impossible-clock-envelope', lambda r: r['inputRendererTimes'][0].__setitem__('ended', r['inputRendererTimes'][0]['started']+10000)),
]:
    wrong = copy.deepcopy(raw)
    mutate(wrong)
    try:
        analyze(wrong)
    except (AssertionError, KeyError):
        controls.append(name)
    else:
        raise AssertionError(name)
hashes = {}
for p in [path, path.parent/'input-latency-analysis.json', pathlib.Path(__file__), pathlib.Path('docs/development/contracts/N08-INPUT-PUBLICATION-MILESTONES.json')]:
    p = p.resolve()
    with p.open('rb') as f:
        hashes[str(p)] = hashlib.file_digest(f, 'sha256').hexdigest()
original = json.loads((path.parent/'input-latency-analysis.json').read_text(encoding='utf8'))
assert original['status'] == 'COLLECTION_VALIDATED' and len(original['negativeControls']) == 5
record = dict(identity='n08-input-publication-milestones-analysis/1', status='ALL120_IDENTITY_AND_INTERVAL_CHAINS_VALIDATED',
              qualification='NOT_RUN', diagnosticInputP95Ms=original['upperBoundMs']['p95'], controls=controls, **result,
              limitations=['Milestones are renderer wall times, not CPU or GPU execution times.',
                           'Ready-to-complete includes RAF wait and actual drawing; publication is JS/data-render-tick, not GPU/compositor completion.',
                           'Cross-clock relationships use command roundtrip bounds plus0.2ms quantization margin. Ambiguous captures remain ambiguous.',
                           'Stale pixels after JS publication can reflect GPU/compositor/capture ordering; this measurement cannot separate those causes.',
                           'All observer costs stay in120input upper bounds; instrumented capture is not ordinary performance acceptance.'], hashes=hashes)
out = path.parent/'input-publication-milestones-analysis.json'
assert not out.exists()
out.write_text(json.dumps(record, indent=2)+'\n', encoding='utf8')
print(json.dumps({k: v for k, v in record.items() if k not in ('samples', 'slowestSix', 'hashes')}))
