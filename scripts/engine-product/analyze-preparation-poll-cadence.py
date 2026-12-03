"""Verify actual per-RAF preparation work from the existing scalar trace."""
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


def check(rows, limit):
    counts, count, start, durations = [], 0, None, []
    for kind, time, *_ in rows:
        if kind == 5:
            counts.append(count)
            count = 0
        elif kind == 7:
            assert start is None
            count += 1
            assert count <= limit
            start = time
        elif kind == 8:
            assert start is not None and time >= start
            durations.append(time-start)
            start = None
    assert start is None
    counts.append(count)
    return dict(intervals=len(counts), maximum=max(counts), histogram={str(n):counts.count(n) for n in range(limit+1)},
        preparationCallbacks=len(durations), callbackMs=stats(durations), totalCallbackMs=sum(durations))


path = pathlib.Path(sys.argv[1]).resolve()
limit = int(sys.argv[2]); assert limit in (2, 3)
raw = json.loads(path.read_text(encoding='utf8'))
assert raw['status'] == 'PASS' and raw['presentationInputTrace']['overflow'] == 0
analysis_path = path.parent / 'input-latency-analysis.json'
analysis = json.loads(analysis_path.read_text(encoding='utf8'))
assert analysis['status'] == 'COLLECTION_VALIDATED'
for p, h in analysis['hashes'].items():
    assert sha(p) == h, p
rows = raw['presentationInputTrace']['rows']
result = check(rows, limit)
assert result['maximum'] == limit
negative = []
try:
    check(rows, limit-1)
except AssertionError:
    negative.append('actual-observed-work-exceeds-smaller-allowance')
else:
    raise AssertionError('limit not exercised')
broken = [row[:] for row in rows]
index = next(i for i, r in enumerate(broken) if r[0] == 8)
broken.pop(index)
try:
    check(broken, limit)
except AssertionError:
    negative.append('unpaired-callback-rejected')
else:
    raise AssertionError('unpaired callback accepted')
record = dict(identity='n08-preparation-poll-cadence-observation/1', status='ACTUAL_BOUNDED_PREPARATION_WORK_VALIDATED',
    raw=str(path), limit=limit, traceRows=len(rows), traceScope='all120' if (path.parent/'input-tail-stage-analysis.json').exists() else 'first20',
    work=result, negativeControls=negative,
    scope='Existing preparation callbacks, including CPU validation; no extra instrumentation polls or estimated GPU completion. Initial/final partial RAF intervals remain counted.',
    hashes={str(p):sha(p) for p in [path, analysis_path, pathlib.Path(__file__).resolve()]})
out = path.parent / 'preparation-poll-cadence.json'; assert not out.exists()
out.write_text(json.dumps(record, indent=2)+'\n', encoding='utf8')
print(json.dumps({k:v for k,v in record.items() if k != 'hashes'}))
