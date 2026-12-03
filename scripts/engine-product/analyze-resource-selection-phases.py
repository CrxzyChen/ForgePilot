"""Conserve nested React/selector wall scopes without adding inclusive rows."""
import copy
import hashlib
import json
import math
import pathlib
import sys

root = pathlib.Path.cwd()
folder = pathlib.Path(sys.argv[1]).resolve()
gate_path = pathlib.Path(sys.argv[2]).resolve()
read = lambda p: json.loads(pathlib.Path(p).read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
contract = root / 'docs/development/contracts/N08-RESOURCE-SELECTION-PHASES.json'
spec = read(contract)
allowed = {pathlib.Path(t['path']).name+':'+f for t in spec['targets'] for f in t['functions']}
allowed.update(spec['extraScopes'])
raw = read(folder / 'result.json')
gate = read(gate_path)
inputs = read(folder / 'input-latency-analysis.json')
assert gate['status'] == 'PASS' and len(gate['cases']) == 1 and gate['cases'][0]['status'] == 'PASS'
assert not gate['failures'] and not gate['skips'] and not gate['changedInputs']
assert raw['status'] == 'PASS' and len(raw['inputs']) == 120 and raw['retirement'] == dict(checked=13, alive=[])
assert len(inputs['negativeControls']) == 5


def validate(r):
    assert r['version'] == 'n08-react-update-phases/1' and r['retired'] is True
    assert r['rows'] and set(r['rows']) <= allowed
    assert isinstance(r['calls'], int) and 0 < r['roots'] <= r['calls'] <= 2000000
    assert math.isfinite(r['rootMs']) and r['rootMs'] >= 0
    assert sum(x['calls'] for x in r['rows'].values()) == r['calls']
    assert abs(sum(x['selfMs'] for x in r['rows'].values())-r['rootMs']) < .01
    for x in r['rows'].values():
        assert isinstance(x['calls'], int) and x['calls'] > 0
        assert all(math.isfinite(x[k]) and x[k] >= 0 for k in ('totalMs', 'selfMs', 'maxMs'))
        assert x['selfMs'] <= x['totalMs']+.000001 and x['maxMs'] <= x['totalMs']+.000001
        assert x['totalMs'] <= x['maxMs']*x['calls']+.0001


r = raw['reactUpdatePhases']
validate(r)
controls = []
for name, mutate in (
    ('unknown-scope', lambda a: a['rows'].__setitem__('foreign', dict(calls=1,totalMs=0,selfMs=0,maxMs=0))),
    ('count-conservation', lambda a: a.__setitem__('calls', a['calls']+1)),
    ('exclusive-conservation', lambda a: a.__setitem__('rootMs', a['rootMs']+1)),
    ('negative-duration', lambda a: next(iter(a['rows'].values())).__setitem__('selfMs', -1)),
    ('not-retired', lambda a: a.__setitem__('retired', False)),
    ('nonfinite-clock', lambda a: a.__setitem__('rootMs', float('nan'))),
):
    corrupt = copy.deepcopy(r)
    mutate(corrupt)
    try:
        validate(corrupt)
    except AssertionError:
        controls.append(name)
    else:
        raise AssertionError(name)
hashes = {}
for path in (folder / 'result.json', gate_path, folder / 'input-latency-analysis.json', folder.parent / 'prepared.json', contract):
    hashes[str(path)] = sha(path)
    data = read(path)
    for key in ('hashes', 'sourceHashes', 'artifactHashes', 'projectHashes'):
        for p, h in data.get(key, {}).items():
            assert sha(p) == h, p
            hashes[str(pathlib.Path(p).resolve())] = h
hashes[str(pathlib.Path(__file__).resolve())] = sha(__file__)
result = dict(identity='n08-resource-selection-phases-analysis/1', status='NESTED_WALL_SCOPES_VALIDATED', qualification='NOT_RUN', calls=r['calls'], roots=r['roots'], rootMs=r['rootMs'],
              rows=sorted([dict(name=name, **x, meanInclusiveMs=x['totalMs']/x['calls'], meanExclusiveMs=x['selfMs']/x['calls']) for name, x in r['rows'].items()], key=lambda x: -x['selfMs']),
              notInvoked=sorted(allowed-set(r['rows'])), controls=controls, inputControls=inputs['negativeControls'], inputP95Ms=inputs['upperBoundMs']['p95'], retirement=raw['retirement'],
              limitations=['Nested inclusive durations overlap. Only selfMs sum to the observed union rootMs, which covers instrumented synchronous invocations and excludes async waiting.',
                           'Exclusive wall scopes still include noninstrumented descendants, timers, GC and preemption, not native instruction self CPU.',
                           'This production React diagnostic preserves source behavior but changes timing; input result cannot qualify the uninstrumented application.'], hashes=hashes)
with (folder / 'resource-selection-phases-analysis.json').open('x', encoding='utf8') as out:
    json.dump(result, out, indent=2)
    out.write('\n')
print(json.dumps({k: result[k] for k in ('calls', 'roots', 'rootMs', 'rows', 'notInvoked', 'controls', 'inputP95Ms')}))
