"""Partition the same collector clock; never relabel observation gaps as GPU time."""
import copy
import hashlib
import json
import pathlib
import statistics

root = pathlib.Path.cwd()
base = root/'artifacts/engine-product/N08'
hashes = {}


def bind(p):
    p = pathlib.Path(p).resolve()
    with p.open('rb') as f:
        hashes[str(p)] = hashlib.file_digest(f, 'sha256').hexdigest()
    return p


def partition(raw):
    assert len(raw['inputs']) == 120
    rows = []
    for i, r in enumerate(raw['inputs']):
        assert r['index'] == i
        command = r['ackedAt']-r['startedAt']
        between = r['accepted']['startedAt']-r['ackedAt']
        observation = r['accepted']['completedAt']-r['accepted']['startedAt']
        assert command >= 0 and between >= 0 and observation >= 0
        assert abs(command+between+observation-r['upperBoundMs']) < 1e-6
        rows.append(dict(index=i, totalMs=r['upperBoundMs'], commandMs=command,
                         ackToAcceptedCaptureStartMs=between, acceptedObservationMs=observation))
    return rows


arms = []
for label, folder in [
    ('control', 'input-capture-page-prepared-kGXaw0/capture-PN8JnD'),
    ('candidate', 'input-capture-page-prepared-FaIOBm/capture-eDL58X'),
]:
    p = base/folder/'result.json'
    raw = json.loads(bind(p).read_text(encoding='utf8'))
    a = json.loads(bind(p.parent/'input-latency-analysis.json').read_text(encoding='utf8'))
    assert a['status'] == 'COLLECTION_VALIDATED' and len(a['negativeControls']) == 5
    rows = partition(raw)
    controls = []
    for name, change in [
        ('short-count', lambda d: d['inputs'].pop()),
        ('reverse-ack', lambda d: d['inputs'][0].__setitem__('ackedAt', d['inputs'][0]['startedAt']-1)),
        ('false-total', lambda d: d['inputs'][0].__setitem__('upperBoundMs', 0)),
    ]:
        wrong = copy.deepcopy(raw)
        change(wrong)
        try:
            partition(wrong)
        except AssertionError:
            controls.append(name)
        else:
            raise AssertionError(name)
    tail = sorted(rows, key=lambda r: r['totalMs'])[-6:]
    arms.append(dict(label=label, raw=str(p), budget=a['budget'], rows=rows, slowestSix=tail,
                     slowestSixMeans={k: statistics.mean(r[k] for r in tail) for k in tail[0] if k != 'index'},
                     controls=controls))
bind(__file__)
result = dict(identity='n08-certificate-block64-tail-partition/1', status='CLOCK_PARTITION_VALIDATED',
              qualification='NOT_RUN', arms=arms,
              limitations=['The six slowest samples in each arm are separate cohorts, not paired inputs or sums of marginalP95s.',
                           'The middle interval includes frame preparation/publication, failed capture attempts and scheduling; not GPU time.',
                           'Collector timestamps do not establish physical keyboard/scanout latency or causal arm regression.'], hashes=hashes)
out = base/'certificate-block64-tail-analysis.json'
assert not out.exists()
out.write_text(json.dumps(result, indent=2)+'\n', encoding='utf8')
print(json.dumps(dict(result=str(out), arms=[dict(label=a['label'], means=a['slowestSixMeans'], controls=a['controls']) for a in arms])))
