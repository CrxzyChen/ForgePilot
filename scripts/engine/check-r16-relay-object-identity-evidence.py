"""Prove the observed callback boundary identity and retain the failed count assumption."""
import hashlib
import json
from pathlib import Path
import re
import tempfile

root = Path(__file__).resolve().parents[2]
base = root / 'artifacts/engine-functional/r16-relay-object-identity'
read = lambda p: json.loads((root / p).read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256((root / p).read_bytes()).hexdigest()
current = 'artifacts/engine-functional/R16/relay-object-identity/run-k7IDsf/result.json'
initial = 'artifacts/engine-functional/R16/relay-object-identity/run-WBNg0X/result.json'
out = Path(tempfile.mkdtemp(prefix='evidence-', dir=base))
cases, bindings = [], {}


def check(name, run):
    try:
        cases.append({'id': name, 'status': 'PASS', 'details': run()})
    except Exception as error:
        cases.append({'id': name, 'status': 'FAIL', 'error': repr(error)})


def sources():
    spec_path = 'docs/testing/R16-RELAY-OBJECT-IDENTITY.json'
    spec = read(spec_path)
    for path, expected in spec['sources'].items():
        assert sha(path) == expected, path
        bindings[path] = expected
    for receipt in [initial, current]:
        r = read(receipt)
        for path, expected in {**r['hashes'], **r['artifactHashes']}.items():
            target = path
            if receipt == initial and path.endswith('scripts/engine/r16-relay-object-identity-probe.mjs'):
                target = str(base / 'initial-probe.mjs')
            assert sha(target) == expected, target
            bindings[target] = expected
        bindings[receipt] = sha(receipt)
        assert r['skips'] == r['changedInputs'] == []
    bindings[str(Path(__file__))] = sha(Path(__file__))
    return {'bindings': len(bindings), 'productUnchangedFromFrozenContract': True}


def original_and_identity():
    r = read(current)
    assert r['status'] == 'PASS' and len(r['cases']) == 2 and r['failures'] == []
    receipt = read(r['cases'][1]['details']['receipt'])
    assert receipt['status'] == 'PASS' and len(receipt['cases']) == 19
    original = (base / 'r16-full-state-relay-probe.mjs').read_text(encoding='utf8')
    ids = re.findall(r"check\('([^']+)'", original)
    assert len(ids) == 17
    assert [c['id'] for c in receipt['cases'][:17]] == ids
    assert all(c['status'] == 'PASS' for c in receipt['cases'])
    detail = receipt['cases'][17]['details']
    assert len(detail['rows']) == 19 and detail['portMessages'] == 33
    assert all(row['rootSame'] and row['rootMutable'] for row in detail['rows'])
    nested = [n for row in detail['rows'] for n in row['nested']]
    assert len(nested) == 72 and all(n['same'] for n in nested)
    control = receipt['cases'][18]['details']
    assert control['rootSame'] is False and len(control['nested']) == 4
    assert all(n['same'] is False for n in control['nested'])
    assert receipt['final']['listeners'] == 0
    return {'originalCaseIdentities': ids, 'rootComparisons': 19, 'nestedComparisons': 72,
            'observedPortMessages': 33, 'cloneControlComparisons': 5,
            'finding': 'The public callback receives the same main-world object graph at the observed root/nested boundary. No additional complete graph copy at this boundary; wrappers, MessagePort deserialization and other allocations are not excluded.'}


def initial_failure():
    r = read(initial)
    assert r['status'] == 'FAIL' and len(r['failures']) == 1
    raw = next(path for path in r['artifactHashes'] if path.endswith('result.json'))
    result = read(raw)
    assert 'identity.rows.length>20' in result['failure']
    assert len(result['cases']) == 17 and all(c['status'] == 'PASS' for c in result['cases'])
    return {'preserved': initial, 'reason': 'New diagnostic assumed over20 original-callback invocations; actual19. Original17 lifecycle assertions already passed; current identity facts and clone control are independently verified.'}


check('source-and-actual-electron-artifact-bindings', sources)
check('original-lifecycle-cases-and-reference-identity-control', original_and_identity)
check('initial-diagnostic-count-failure-retained', initial_failure)
result = {'identity': 'r16-relay-object-identity/1', 'status': 'PASS' if all(c['status'] == 'PASS' for c in cases) else 'FAIL',
          'cases': cases, 'hashes': bindings, 'qualification': 'NOT_RUN',
          'limits': ['No product edit, allocation-size reduction, GPU timing, process RSS or full-round acceptance.']}
(out / 'result.json').write_text(json.dumps(result, indent=2) + '\n', encoding='utf8')
print(json.dumps({'status': result['status'], 'cases': cases, 'output': str(out)}, ensure_ascii=False))
raise SystemExit(0 if result['status'] == 'PASS' else 1)
