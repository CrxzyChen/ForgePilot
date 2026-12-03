"""Validate aligned, non-overlapping diagnostic GPU sections and query retirement."""
import copy
import hashlib
import json
import math
import pathlib
import sys

read = lambda p: json.loads(pathlib.Path(p).read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
raw_path = pathlib.Path(sys.argv[1]).resolve()
raw = read(raw_path)
names = ['prepare-shadow', 'main', 'overlay-composite']


def validate(r):
    assert r['status'] == 'PASS' and len(r['inputs']) == 120
    assert r['retirement'] == dict(checked=13, alive=[])
    trace = r['presentationInputTrace']
    assert trace['overflow'] == 0
    gpu = trace['gpuSections']
    assert set(gpu['phases']) == set(names)
    phases = [gpu['phases'][name] for name in names]
    count = len(phases[0]['samples'])
    assert 0 < count <= 4096
    published = [e[3] for e in trace['rows'] if e[0] == 14]
    ticks = [s['tick'] for s in phases[0]['samples']]
    assert ticks == published
    for phase in phases:
        assert phase['pending'] == 0 and phase['active'] is False
        assert phase['created'] == phase['deleted'] == count
        assert len(phase['samples']) == count
        for i, sample in enumerate(phase['samples']):
            assert sample['frame'] == i + 1 and sample['tick'] == ticks[i]
            assert isinstance(sample['tick'], int) and sample['tick'] >= 0
            assert sample['submissions'] == 0  # Unused original observer field.
            for field in ['milliseconds', 'nanoseconds']:
                assert math.isfinite(sample[field]) and sample[field] >= 0
            assert abs(sample['milliseconds'] - sample['nanoseconds'] / 1e6) < 1e-9
    assert gpu['created'] == gpu['deleted'] == count * 3 and gpu['live'] == 0
    return [dict(frame=i+1, tick=ticks[i], milliseconds=sum(p['samples'][i]['milliseconds'] for p in phases)) for i in range(count)]


totals = validate(raw)
negative = []


def phase(r):
    return r['presentationInputTrace']['gpuSections']['phases']['main']


for name, mutate in [
    ('missing-section', lambda r: r['presentationInputTrace']['gpuSections']['phases'].pop('main')),
    ('wrong-frame', lambda r: phase(r)['samples'][2].__setitem__('frame', 99)),
    ('wrong-tick', lambda r: phase(r)['samples'][2].__setitem__('tick', -1)),
    ('missing-sample', lambda r: phase(r)['samples'].pop()),
    ('nonfinite-time', lambda r: phase(r)['samples'][2].__setitem__('milliseconds', float('nan'))),
    ('wrong-units', lambda r: phase(r)['samples'][2].__setitem__('nanoseconds', 1)),
    ('pending-query', lambda r: phase(r).__setitem__('pending', 1)),
    ('active-query', lambda r: phase(r).__setitem__('active', True)),
    ('query-leak', lambda r: r['presentationInputTrace']['gpuSections'].__setitem__('live', 1)),
    ('missing-delete', lambda r: phase(r).__setitem__('deleted', 0)),
    ('unpublished-frame', lambda r: r['presentationInputTrace']['rows'].remove(next(e for e in r['presentationInputTrace']['rows'] if e[0] == 14))),
]:
    altered = copy.deepcopy(raw)
    mutate(altered)
    try:
        validate(altered)
    except AssertionError:
        negative.append(name)
    else:
        raise AssertionError(name)


def stats(values):
    values = sorted(values)
    return dict(samples=len(values), mean=sum(values)/len(values), p50=values[math.ceil(len(values)*.5)-1], p95=values[math.ceil(len(values)*.95)-1], maximum=values[-1])


boundaries_path = raw_path.parent / 'input-publication-waits-analysis.json'
boundaries = read(boundaries_path)
assert boundaries['status'] == 'FULL120_DISJOINT_INTERVALS_VALIDATED'
assert len(boundaries['negativeControls']) + len(boundaries['originalNegativeControls']) == 37
assert boundaries['hashes'][str(raw_path)] == sha(raw_path)
record = dict(identity='n08-input-publication-gpu-analysis/1', status='ALIGNED_GPU_SECTIONS_VALIDATED', qualification='NOT_RUN',
    sections={name: stats([s['milliseconds'] for s in raw['presentationInputTrace']['gpuSections']['phases'][name]['samples']]) for name in names},
    sameFrameSum=stats([s['milliseconds'] for s in totals]), frames=totals, negativeControls=negative,
    queryRetirement={k: raw['presentationInputTrace']['gpuSections'][k] for k in ['created', 'deleted', 'live']},
    limitations=['Three diagnostic intervals cover visible draw preparation/shadow, main and overlay/composite; animation preparation before draw-ready is excluded.',
        'GPU command elapsed intervals can include command-stream idle. They do not measure compositor, scanout or physical input latency.',
        'Each frame is summed before computing percentiles. Independent section percentiles must not be added.',
        'Query instrumentation has overhead; this is a separate diagnostic cohort, not uninstrumented performance qualification.'],
    hashes={str(p): sha(p) for p in [raw_path, boundaries_path, pathlib.Path(__file__).resolve()]})
out = raw_path.parent / 'input-publication-gpu-analysis.json'
assert not out.exists()
out.write_text(json.dumps(record, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(path=str(out), sections=record['sections'], total=record['sameFrameSum'], negativeControls=len(negative))))
