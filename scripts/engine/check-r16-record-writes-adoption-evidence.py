"""Verify adopted raw rows against original aggregates and preserve gate failures."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile


def read(path):
    return json.loads(Path(path).read_text(encoding='utf8'))


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


gate_path, audit_path = map(Path, sys.argv[1:3])
gate, audit = read(gate_path), read(audit_path)
contract_path = Path('docs/testing/R16-RECORD-WRITES-ADOPTION.json')
contract = read(contract_path)
replay_path = Path('artifacts/engine-functional/R16/record-writes-adoption/run-to1Rsp/result.json')
replay = read(replay_path)
root = Path(gate['cases'][0]['details']['receipt']).parent
base = Path('artifacts/engine-functional/r16-record-writes-adoption')
out = Path(tempfile.mkdtemp(prefix='evidence-', dir=base)).resolve()
inputs = [Path(__file__), gate_path, audit_path, contract_path, replay_path]
cases = []


def check(name, fn):
    try:
        cases.append({'id': name, 'status': 'PASS', 'details': fn()})
    except Exception as error:
        cases.append({'id': name, 'status': 'FAIL', 'error': repr(error)})


def closure():
    bindings = 0
    for receipt in [gate, audit, replay]:
        assert not receipt.get('changedInputs', []) and not receipt.get('skips', [])
        for path, digest in (receipt['hashes'] | receipt.get('artifactHashes', {})).items():
            assert sha(path) == digest, path
            bindings += 1
    assert audit['status'] == replay['status'] == 'PASS'
    assert len(audit['cases']) == 5 and all(c['status'] == 'PASS' for c in audit['cases'])
    assert len(replay['cases']) == 4 and all(c['status'] == 'PASS' for c in replay['cases'])
    assert sha(contract['source']['snapshot']) == contract['source']['sha256']
    return {'bindings': bindings, 'originalAuditCases': 5, 'replayCases': 4}


check('current-source-artifact-original-audit-and-replay-bindings', closure)


def rows():
    cycles = read(root / 'cycles.json')
    observations = read(root / 'process-observations.json')
    cycle_paths = sorted(root.glob('cycle-[0-9]*.json'))
    cycle_paths = [p for p in cycle_paths if p.stem.removeprefix('cycle-').isdigit()]
    observation_paths = list(root.glob('process-observation-*.json'))
    assert len(cycle_paths) == len(cycles) == 30
    assert len(observations) == 61
    assert {p.name for p in cycle_paths} == {f'cycle-{i}.json' for i in range(30)}
    for i, cycle in enumerate(cycles):
        p = root / f'cycle-{i}.json'
        assert cycle['cycle'] == i and read(p) == cycle
        assert str(p) in gate['artifactHashes']
    expected = {}
    for i, row in enumerate(observations):
        assert list(row) == ['observation', 'label', 'attempts']
        assert row['observation'] == i and 1 <= len(row['attempts']) <= 3
        for j, attempt in enumerate(row['attempts']):
            assert attempt['attempt'] == j
            expected[f'process-observation-{i}-{j}.json'] = {
                'observation': i, 'label': row['label'], 'sample': attempt,
            }
    assert {p.name for p in observation_paths} == set(expected)
    for p in observation_paths:
        assert read(p) == expected[p.name]
        assert str(p) in gate['artifactHashes']
    reconstruction = read(root / 'reconstruction.json')
    assert reconstruction == {'cycles': 30, 'observations': 61, 'attempts': len(expected),
                              'childExit': 0, 'afterChildExit': True}
    return reconstruction | {'rawFiles': 30 + len(expected), 'allRawRecordsBound': True}


check('independent-complete-row-aggregate-comparison', rows)


def verdict():
    budgets = next(c['details'] for c in audit['cases']
                   if c['id'] == 'independent-original-first-warm-budget-verdict-preserved')
    assert gate['cases'][0]['status'] == 'PASS'
    assert gate['cases'][1]['status'] == gate['status']
    expected = 'PASS' if budgets['memoryBudget'] == budgets['closeBudget'] == 'PASS' else 'FAIL'
    assert gate['status'] == expected
    return budgets | {'gateStatus': gate['status'], 'productMemoryRepair': False,
                      'qualification': 'NOT_RUN'}


check('original-budget-verdict-not-promoted-by-record-writer', verdict)
report = {'identity': contract['identity'],
          'status': 'PASS' if all(c['status'] == 'PASS' for c in cases) else 'FAIL',
          'qualification': 'NOT_RUN', 'cases': cases,
          'scope': 'Record writer adoption integrity, not product memory or full R16 acceptance.',
          'hashes': {str(p): sha(p) for p in inputs}}
(out / 'result.json').write_text(json.dumps(report, indent=2) + '\n', encoding='utf8')
print(json.dumps({'path': str(out / 'result.json'), 'status': report['status'], 'cases': cases}))
sys.exit(0 if report['status'] == 'PASS' else 1)
