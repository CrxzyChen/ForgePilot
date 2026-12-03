"""Attribute all120 inputs using ordered events on the same renderer clock."""
import copy
import hashlib
import json
import math
import pathlib
import statistics
import sys


def sha(p):
    with open(p, 'rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def stats(values):
    v = sorted(values)
    return dict(samples=len(v), p50=statistics.median(v), p95=v[math.ceil(len(v)*.95)-1], maximum=v[-1])


def analyze(raw):
    assert raw['status'] == 'PASS' and len(raw['inputs']) == len(raw['inputRendererTimes']) == 120
    trace = raw['presentationInputTrace']
    assert trace['overflow'] == 0 and len(trace['rows']) <= 16384
    rows = trace['rows']
    assert all(a[1] <= b[1] for a, b in zip(rows, rows[1:]))
    per_input = []
    for i, (sample, t) in enumerate(zip(raw['inputs'], raw['inputRendererTimes'])):
        assert sample['index'] == i and t['tick'] == sample['ack']['tick']
        applied = [r for r in rows if r[0] == 9 and r[4] == sample['ack']['inputSequence']]
        assert len(applied) == 1, (i, 'applied input event')
        store = applied[0]
        assert store[1] >= t['started'] and store[3] > t['tick']
        frames = [r for r in rows if r[0] == 10 and r[1] >= store[1] and r[3] >= store[3]]
        assert frames, (i, 'viewport frame event')
        frame = frames[0]
        draws = [r for r in rows if r[0] == 6 and r[1] >= frame[1] and r[3] >= store[3] and r[4] == 0]
        assert draws, (i, 'complete draw event')
        draw = draws[0]
        interval = [r for r in rows if t['started'] <= r[1] <= draw[1]]
        # Callback spans are disjoint at their outer level. Validation is nested
        # within them, so it is reported separately and never added to busy time.
        starts = {}
        spans = {5: [], 7: [], 3: []}
        for r in rows:
            if r[1] > draw[1]:
                break
            if r[0] in (5, 7, 3):
                starts[(r[0], r[2])] = r[1]
            elif r[0] in (6, 8, 4):
                kind = {6: 5, 8: 7, 4: 3}[r[0]]
                start = starts.pop((kind, r[2]), None)
                if start is not None and r[1] >= t['started']:
                    spans[kind].append(r[1] - max(start, t['started']))
        busy = sum(spans[5]) + sum(spans[7])
        total = draw[1] - t['started']
        assert busy <= total + .001
        per_input.append(dict(index=i, upperBoundMs=sample['upperBoundMs'],
            commandMs=t['ended']-t['started'], inputToStoreMs=store[1]-t['started'],
            storeToFrameMs=frame[1]-store[1], frameToDrawMs=draw[1]-frame[1],
            inputToDrawMs=total, measuredCallbackMs=busy, otherTimeMs=total-busy,
            gpuValidationMs=sum(spans[3]), oldDraws=sum(r[0] == 6 and r[4] == 0 and r[3] < store[3] for r in interval),
            pendingDraws=sum(r[0] == 6 and r[4] == 1 for r in interval),
            appliedTick=store[3], drawnTick=draw[3]))
    return dict(samples=per_input, stages={key:stats([r[key] for r in per_input]) for key in
        ['upperBoundMs','commandMs','inputToStoreMs','storeToFrameMs','frameToDrawMs',
         'inputToDrawMs','measuredCallbackMs','otherTimeMs','gpuValidationMs']},
        slowest=sorted(per_input, key=lambda r:r['upperBoundMs'], reverse=True)[:12])


path = pathlib.Path(sys.argv[1]); raw = json.loads(path.read_text(encoding='utf8'))
result = analyze(raw)
analysis_path = path.parent / 'input-latency-analysis.json'
analysis = json.loads(analysis_path.read_text(encoding='utf8'))
assert analysis['status'] == 'COLLECTION_VALIDATED' and analysis['upperBoundMs'] == result['stages']['upperBoundMs']
for p, expected in analysis['hashes'].items():
    assert sha(p) == expected, p
negative = []
for name, mutate in [
    ('truncated-first20', lambda r:r['presentationInputTrace'].__setitem__('rows', [x for x in r['presentationInputTrace']['rows'] if x[1] < r['inputRendererTimes'][20]['started']])),
    ('overflow', lambda r:r['presentationInputTrace'].__setitem__('overflow', 1)),
    ('wrong-sequence', lambda r:r['inputs'][119]['ack'].__setitem__('inputSequence', 999)),
]:
    corrupted = copy.deepcopy(raw); mutate(corrupted)
    try:
        analyze(corrupted)
    except AssertionError:
        negative.append(name)
    else:
        raise AssertionError(name)
record = dict(identity='n08-input-tail-stage-analysis/1', status='ALL120_STAGES_VALIDATED',
    scope='Renderer-clock segments only. otherTime includes native Tick, IPC, event loop and uninstrumented work; it is not idle time. No cross-clock subtraction or summed quantiles. Diagnostic only.',
    raw=str(path), traceRows=len(raw['presentationInputTrace']['rows']), negativeControls=negative,
    **result, hashes={str(p):sha(p) for p in [path, analysis_path, pathlib.Path(__file__)]})
out = path.parent / 'input-tail-stage-analysis.json'
assert not out.exists()
out.write_text(json.dumps(record, indent=2)+'\n', encoding='utf8')
print(json.dumps({k:v for k,v in record.items() if k not in ('samples','hashes')}))
