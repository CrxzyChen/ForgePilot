"""Validate bounded counters separately from original input correctness."""
import copy
import hashlib
import json
import math
import pathlib
import sys

folder = pathlib.Path(sys.argv[1]).resolve()
gate_path = pathlib.Path(sys.argv[2]).resolve()
read = lambda p: json.loads(pathlib.Path(p).read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
raw = read(folder / 'result.json')
gate = read(gate_path)
inputs = read(folder / 'input-latency-analysis.json')
assert gate['status'] == 'PASS' and len(gate['cases']) == 1 and gate['cases'][0]['status'] == 'PASS'
assert not gate['failures'] and not gate['skips'] and not gate['changedInputs']
assert raw['status'] == 'PASS' and len(raw['inputs']) == 120 and raw['retirement'] == dict(checked=13, alive=[])
assert len(inputs['negativeControls']) == 5
allowed = {'Workbench', 'WorkbenchRuntimeView', 'WorkbenchRuntimePanelView', 'WorkbenchObservationDetails', 'WorkbenchRuntimeDebug', 'PlayerDiagnosticPanel', 'PlayerDiagnosticPanelBody', 'EngineViewport', 'EngineViewportContent'}


def validate(report):
    assert report['version'] == 'n08-react-component-work/1' and report['retired'] is True and report['overflow'] == 0
    assert report['rows'] and set(report['rows']) <= allowed
    assert all(name in report['rows'] for name in ('WorkbenchRuntimeView', 'EngineViewport'))
    for row in report['rows'].values():
        assert isinstance(row['calls'], int) and 0 < row['calls'] < 10000
        assert all(math.isfinite(row[k]) and row[k] >= 0 for k in ('totalMs', 'maxMs'))
        assert row['maxMs'] <= row['totalMs'] and row['totalMs'] <= row['calls']*row['maxMs']+.0001
    assert 0 < len(report['groups']) <= 128
    for key, row in report['groups'].items():
        assert key == row['kind']+'|'+row['location'] and isinstance(row['count'], int) and row['count'] > 0
    assert math.isfinite(report['mutationMs']) and report['mutationMs'] >= 0


report = raw['reactWork']
validate(report)
controls = []
for name, mutate in (
    ('overflow', lambda r: r.__setitem__('overflow', 1)),
    ('not-retired', lambda r: r.__setitem__('retired', False)),
    ('unknown-component', lambda r: r['rows'].__setitem__('unknown', next(iter(r['rows'].values())))),
    ('negative-duration', lambda r: next(iter(r['rows'].values())).__setitem__('totalMs', -1)),
    ('invalid-count', lambda r: next(iter(r['rows'].values())).__setitem__('calls', 0)),
    ('mutation-key-mismatch', lambda r: next(iter(r['groups'].values())).__setitem__('location', 'wrong')),
):
    bad = copy.deepcopy(report)
    mutate(bad)
    try:
        validate(bad)
    except AssertionError:
        controls.append(name)
    else:
        raise AssertionError(name)
hashes = {}
for path in (folder / 'result.json', gate_path, folder / 'input-latency-analysis.json', folder.parent / 'prepared.json'):
    data = read(path)
    hashes[str(path)] = sha(path)
    for key in ('hashes', 'sourceHashes', 'artifactHashes', 'projectHashes'):
        for p, h in data.get(key, {}).items():
            assert sha(p) == h, p
            hashes[str(pathlib.Path(p).resolve())] = h
hashes[str(pathlib.Path(__file__).resolve())] = sha(__file__)
result = dict(identity='n08-react-component-work-analysis/1', qualification='NOT_RUN', status='BOUNDED_COMPONENT_AND_DOM_WORK_VALIDATED',
              components=sorted([dict(name=k, **v, meanMs=v['totalMs']/v['calls']) for k, v in report['rows'].items()], key=lambda r: -r['totalMs']),
              notInvoked=sorted(allowed-set(report['rows'])), mutations=sorted(report['groups'].values(), key=lambda r: -r['count']),
              mutationObserverMs=report['mutationMs'], controls=controls, inputControls=inputs['negativeControls'], inputP95Ms=inputs['upperBoundMs']['p95'], retirement=raw['retirement'],
              limitations=['Function bodies exclude subsequent React reconciliation and browser layouts. Counts are committed or attempted invocations, not physical frames.',
                           'Four-ancestor DOM location groups can include multiple nodes; counts identify kinds of updates, not per-node layout self cost.',
                           'Diagnostic timers and MutationObserver add overhead. Input P95 is not uninstrumented qualification. No throttling, presentation or production behavior changed.'], hashes=hashes)
with (folder / 'react-component-work-analysis.json').open('x', encoding='utf8') as out:
    json.dump(result, out, indent=2)
    out.write('\n')
print(json.dumps({k: result[k] for k in ('components', 'notInvoked', 'mutations', 'mutationObserverMs', 'controls', 'inputP95Ms')}))
