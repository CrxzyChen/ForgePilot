"""Validate bounded actual acquisition calls, independently of the latency budget."""
import copy
import hashlib
import json
import math
import pathlib
import sys

p = pathlib.Path(sys.argv[1]).resolve()
raw = json.loads(p.read_text(encoding='utf8'))
trace = raw['presentationInputTrace']['acquisition']
roles = ['submitUnpublishedInstancedBatch', 'enqueue', 'read']


def validate(t):
    rows = t['rows']
    assert t['overflow'] == 0 and 0 < len(rows) <= 4096 and len(rows) % 3 == 0
    previous = -1
    for i, row in enumerate(rows):
        assert row['stage'] == roles[i % 3]
        assert all(isinstance(row[k], (int, float)) and math.isfinite(row[k]) for k in ['start', 'end'])
        assert previous <= row['start'] <= row['end']
        previous = row['end']


validate(trace)
negative = []
for name, change in [
    ('overflow', lambda t: t.update(overflow=1)),
    ('missing-call', lambda t: t['rows'].pop()),
    ('wrong-stage-order', lambda t: t['rows'][0].update(stage='read')),
    ('nonfinite-time', lambda t: t['rows'][0].update(end=float('nan'))),
    ('reversed-time', lambda t: t['rows'][0].update(end=-1)),
]:
    damaged = copy.deepcopy(trace); change(damaged)
    try:
        validate(damaged)
    except AssertionError:
        negative.append(name)
    else:
        raise AssertionError(name)


def stats(v):
    v = sorted(v)
    return dict(samples=len(v), p50=v[math.ceil(len(v)*.5)-1], p95=v[math.ceil(len(v)*.95)-1], maximum=v[-1])


result = dict(identity='n08-input-stage-acquisition-analysis/1', status='BOUNDED_ACTUAL_CALLS_VALIDATED', qualification='NOT_RUN',
    calls=len(trace['rows']), batches=len(trace['rows'])//3, overflow=trace['overflow'],
    stages={k:stats([r['end']-r['start'] for r in trace['rows'] if r['stage']==k]) for k in roles},
    negativeControls=negative, limits=['Diagnostic wall time; nested inside resource/animation preparation, not additive with it. This trace has no stable per-call input identity; no per-input attribution claimed.'],
    hashes={str(f):hashlib.sha256(f.read_bytes()).hexdigest() for f in [p,pathlib.Path(__file__).resolve()]})
target=p.parent/'input-stage-acquisition-analysis.json'; assert not target.exists()
target.write_text(json.dumps(result,indent=2)+'\n',encoding='utf8');print(target)
