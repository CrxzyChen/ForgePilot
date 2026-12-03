"""Validate counts, not CPU savings, from the isolated original input workload."""
import copy
import hashlib
import json
import pathlib
import sys


def validate(d):
    assert d['version'] == 'n08-frustum-product-census/1'
    assert d['retired'] is True and d['overflow'] == 0
    for k in ('frames', 'misses', 'unique', 'repeated', 'maxPairs'):
        assert type(d[k]) is int and d[k] >= 0
    assert d['frames'] > 0 and 0 < d['maxPairs'] <= 8192
    assert d['maxPairs'] <= d['unique'] <= d['frames']*d['maxPairs']
    assert d['misses'] == d['unique']+d['repeated']


folder = pathlib.Path(sys.argv[1]).resolve()
hashes = {}


def bind(p, expected=None):
    p = pathlib.Path(p).resolve()
    with p.open('rb') as f:
        h = hashlib.file_digest(f, 'sha256').hexdigest()
    assert expected is None or h == expected, str(p)
    hashes[str(p)] = h
    return p


def bound(p):
    d = json.loads(bind(p).read_text(encoding='utf-8-sig'))
    for name in ('hashes', 'sourceHashes', 'artifactHashes', 'projectHashes'):
        for p, h in d.get(name, {}).items():
            bind(p, h)
    return d


gate = bound(sys.argv[2])
assert gate['status'] == 'PASS' and len(gate['cases']) == 1
assert not gate['failures'] and not gate['skips'] and not gate['changedInputs']
raw = bound(folder/'result.json')
inputs = bound(folder/'input-latency-analysis.json')
bound(folder.parent/'prepared.json')
assert raw['status'] == 'PASS' and len(raw['inputs']) == 120
assert raw['retirement'] == dict(checked=13, alive=[])
assert len(inputs['negativeControls']) == 5
assert raw['webglContext']['preserveDrawingBuffer'] and not raw['webglContext']['desynchronized']
data = raw['productCensus']
validate(data)
controls = []
for name, mutate in [
    ('foreign-version', lambda d: d.__setitem__('version', 'unknown')),
    ('overflow', lambda d: d.__setitem__('overflow', 1)),
    ('negative-count', lambda d: d.__setitem__('repeated', -1)),
    ('fractional-count', lambda d: d.__setitem__('frames', .5)),
    ('missing-count', lambda d: d.__setitem__('misses', d['misses']+1)),
    ('capacity', lambda d: d.__setitem__('maxPairs', 8193)),
    ('impossible-frame-total', lambda d: d.__setitem__('frames', 1)),
    ('false-retirement', lambda d: d.__setitem__('retired', False)),
]:
    corrupt = copy.deepcopy(data)
    mutate(corrupt)
    try:
        validate(corrupt)
    except AssertionError:
        controls.append(name)
    else:
        raise AssertionError(name)
bind(__file__)
bound('docs/development/contracts/N08-FRUSTUM-PRODUCT-CENSUS.json')
for name in ('frustum-product-census.mjs', 'prepare-frustum-product-census.mjs', 'capture-frustum-product-census.mjs'):
    bind(pathlib.Path('scripts/engine-product')/name)
result = dict(identity='n08-frustum-product-census-analysis/1', status='COUNTS_VALIDATED',
              qualification='NOT_RUN', census=data, repeatedPercent=100*data['repeated']/data['misses'],
              controls=controls, retirement=raw['retirement'], diagnosticInputP95Ms=inputs['upperBoundMs']['p95'],
              limitations=['Counts identify repeated multiplication opportunities, not elapsed CPU time or whole-frame savings.',
                           'Instrumentation timing is not ordinary-input qualification. All120input/pixel/lifecycle assertions retained.',
                           'Observation spans partial first/last frames; end releases remaining observer identities.'], hashes=hashes)
out = folder/'frustum-product-census-analysis.json'
assert not out.exists()
out.write_text(json.dumps(result, indent=2)+'\n', encoding='utf8')
print(json.dumps({k: v for k, v in result.items() if k != 'hashes'}))
