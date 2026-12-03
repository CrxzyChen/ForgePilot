"""Validate bounded installed-React phase wall times without calling them CPU."""
import copy
import hashlib
import json
import math
import pathlib
import sys

NAMES = {'performWorkOnRoot', 'renderRootSync', 'renderRootConcurrent', 'commitRoot',
         'flushMutationEffects', 'flushLayoutEffects', 'flushPassiveEffects',
         'updateSyncExternalStore', 'checkIfSnapshotChanged', 'updateStoreInstance'}


def validate(data):
    assert data['version'] == 'n08-react-phase-work/1'
    assert data['retired'] and data['pending'] == data['overflow'] == data['invalid'] == 0
    assert 0 < data['calls'] <= 200000
    assert set(data['rows']) <= NAMES
    assert data['calls'] == sum(r['calls'] for r in data['rows'].values())
    for r in data['rows'].values():
        assert isinstance(r['calls'], int) and r['calls'] > 0
        assert all(math.isfinite(r[k]) for k in ('totalMs', 'selfMs', 'maxMs'))
        assert 0 <= r['selfMs'] <= r['totalMs']+.00001
        assert 0 <= r['maxMs'] <= r['totalMs']+.00001
        assert r['totalMs'] <= r['maxMs']*r['calls']+.00001
    assert data['rows']['performWorkOnRoot']['calls'] > 0
    assert data['rows']['renderRootSync']['calls'] > 0
    assert data['rows']['commitRoot']['calls'] > 0


NAMES.update({'viewport-content:react','viewport-content:other','panel:react','panel:other'})
folder = pathlib.Path(sys.argv[1]).resolve()
gate_path = pathlib.Path(sys.argv[2]).resolve()
hashes = {}


def bind(p, expected=None):
    p = pathlib.Path(p).resolve()
    value = hashlib.sha256(p.read_bytes()).hexdigest()
    assert expected is None or value == expected, str(p)
    hashes[str(p)] = value
    return p


def bound(p):
    d = json.loads(bind(p).read_text(encoding='utf-8-sig'))
    for name in ('hashes', 'sourceHashes', 'artifactHashes', 'projectHashes'):
        for k, v in d.get(name, {}).items():
            bind(k, v)
    return d


gate = bound(gate_path)
assert gate['status'] == 'PASS' and len(gate['cases']) == 1
assert not gate['failures'] and not gate['skips'] and not gate['changedInputs']
raw = bound(folder/'result.json')
inputs = bound(folder/'input-latency-analysis.json')
bound(folder.parent/'prepared.json')
assert raw['status'] == 'PASS' and len(raw['inputs']) == 120
assert raw['retirement'] == dict(checked=13, alive=[])
assert len(inputs['negativeControls']) == 5
assert raw['webglContext']['preserveDrawingBuffer'] and not raw['webglContext']['desynchronized']
data = raw['reactPhases']
validate(data)
controls = []
for name, mutate in [
    ('missing-root-phase', lambda d: d['rows'].pop('renderRootSync')),
    ('foreign-phase', lambda d: d['rows'].__setitem__('unknown', {})),
    ('call-count-corruption', lambda d: d.__setitem__('calls', d['calls']+1)),
    ('pending-stack', lambda d: d.__setitem__('pending', 1)),
    ('observer-overflow', lambda d: d.__setitem__('overflow', 1)),
    ('negative-self', lambda d: d['rows']['performWorkOnRoot'].__setitem__('selfMs', -1)),
    ('nonfinite-clock', lambda d: d['rows']['performWorkOnRoot'].__setitem__('totalMs', float('nan'))),
    ('false-retirement', lambda d: d.__setitem__('retired', False)),
]:
    value = copy.deepcopy(data)
    mutate(value)
    try:
        validate(value)
    except (AssertionError, KeyError):
        controls.append(name)
    else:
        raise AssertionError(name)
rows = [dict(name=n, **r, meanInclusiveMs=r['totalMs']/r['calls'],
             meanExclusiveMs=r['selfMs']/r['calls']) for n, r in data['rows'].items()]
rows.sort(key=lambda r: -r['selfMs'])
total = sum(r['selfMs'] for r in rows)
for r in rows:
    r['shareOfMeasuredExclusivePercent'] = 100*r['selfMs']/total if total else 0
bind(__file__)
bound('docs/development/contracts/N08-REACT-GETTER-WORK.json')
result = dict(identity='n08-react-getter-work-analysis/1', status='BOUNDED_PHASE_WALL_ACCOUNTING_VALIDATED',
              qualification='NOT_RUN', phases=rows, notInvoked=sorted(NAMES-set(data['rows'])),
              measuredExclusiveMs=total, calls=data['calls'], controls=controls,
              retirement=raw['retirement'], diagnosticInputP95Ms=inputs['upperBoundMs']['p95'],
              limitations=['Exclusive subtracts only nested instrumented phases; includes uninstrumented JS/native, preemption and observer overhead.',
                           'Shares describe measured React phases, not all renderer time or cache-wait intervals.',
                           'No runtime dependency or production source edits; isolated build instrumentation only.',
                           'Original120inputs and lifecycle checks do not make this instrumented input timing ordinary qualification.'],
              hashes=hashes)
out = folder/'react-getter-work-analysis.json'
with out.open('x', encoding='utf8') as f:
    json.dump(result, f, indent=2)
print(json.dumps({k: v for k, v in result.items() if k not in ('hashes', 'limitations')}))
