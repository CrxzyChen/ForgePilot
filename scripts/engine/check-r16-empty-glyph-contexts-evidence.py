"""Preserve isolated ownership results and the unchanged complete lifecycle budget."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile

root = Path(__file__).resolve().parents[2]
base = root / 'artifacts/engine-functional/r16-empty-glyph-contexts'
out = Path(tempfile.mkdtemp(prefix='evidence-', dir=base))
read = lambda p: json.loads((root / p).read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256((root / p).read_bytes()).hexdigest()
spec = read('docs/testing/R16-EMPTY-GLYPH-CONTEXTS.json')
contract = read('docs/testing/R16-EMPTY-GLYPH-CONTEXTS-LIFECYCLE.json')
bindings, cases = {}, []


def check(name, fn):
    try:
        cases.append({'id': name, 'status': 'PASS', 'details': fn()})
    except Exception as error:
        cases.append({'id': name, 'status': 'FAIL', 'error': repr(error)})


def gate(path):
    r = read(path)
    assert r['skips'] == r['changedInputs'] == []
    bindings[str(path)] = sha(path)
    for p, expected in {**r['hashes'], **r['artifactHashes']}.items():
        assert sha(p) == expected, p
        bindings[p] = expected
    return r


def ownership():
    assert sha(spec['source']) == sha(spec['product']) == spec['sha256']
    assert sha(spec['candidate']) == spec['candidateSha256']
    b = gate('artifacts/engine-functional/R16/empty-glyph-contexts-baseline/run-p8EiOZ/result.json')
    c = gate(contract['correctness'])
    assert len(b['cases']) == len(c['cases']) == 12
    assert b['status'] == 'FAIL' and c['status'] == 'PASS'
    assert [r['id'] for r in b['failures']] == [
        'thirty-reopens-at-most-two-native-contexts',
        'constructor-fault-empties-contexts-and-recovers']
    assert all(r['status'] == 'PASS' for r in c['cases'])
    assert all(r['status'] == 'PASS' for r in b['cases'][4:])
    assert b['cases'][0]['details']['contexts'] == 60
    assert c['cases'][0]['details'] == {'count': 30, 'contexts': 2, 'staleChecks': 435}
    pictures = c['cases'][4]['details']['pictures']
    assert [p['dpi'] for p in pictures] == [1, 1.5, 2]
    for p in pictures:
        assert sha(p['original']) == sha(p['candidate'])
    return {'productUnchanged': True, 'candidateCases': 12, 'originalCases': 8,
            'contextsBefore': 60, 'contextsAfter': 2, 'staleChecks': 435,
            'pngsExactlyEqual': 3, 'constructorFaultAndConcurrentOwners': 'PASS'}


def full_workload():
    assert sha(contract['driver']) == contract['driverSha256']
    assert sha(contract['build']) == contract['buildSha256']
    before = gate(contract['baseline'])
    after = gate(sys.argv[1])
    assert before['cases'][0]['status'] == after['cases'][0]['status'] == 'PASS'
    old = Path(before['cases'][0]['details']['receipt']).parent
    new = Path(after['cases'][0]['details']['receipt']).parent
    # Exact measured program equality after relocating its private output/project/app.
    expected = (old / 'probe.mjs').read_text(encoding='utf8').replace(
        json.dumps(str(old))[1:-1], json.dumps(str(new))[1:-1])
    assert expected == (new / 'probe.mjs').read_text(encoding='utf8')
    rows = read(new / 'cycles.json')
    assert len(rows) == 30 and sum(c['completedFrames'] for c in rows) == 3600
    assert all(c['committedTicks'] >= 120 for c in rows)
    assert all(c['audioReady']['starts'] == 32 * (i + 1) and c['audioReady']['decodes'] == 4 * (i + 1)
               and c['audioReady']['liveCursors'] == 32 for i, c in enumerate(rows))
    assert all(c['audioClosed']['liveCursors'] == 0 and c['audioClosed']['contexts'] == [] for c in rows)
    assert len(read(new / 'process-observations.json')) == 61
    return {'raw': str(new), 'exactOriginalProbeExceptPrivatePaths': True,
            'cycles': 30, 'distinctFrames': 3600, 'ticks': sum(c['committedTicks'] for c in rows),
            'audioPairs': 960, 'boundaries': 61}


def budgets():
    r = read(sys.argv[1])
    new = Path(r['cases'][0]['details']['receipt']).parent
    rows = read(new / 'cycles.json')
    warm = rows[0]['afterCloseTree']
    growth = [(c['afterCloseTree']['rssBytes'] - warm['rssBytes']) / 1048576 for c in rows]
    assert all(c['afterCloseTree']['rootBirth'] == warm['rootBirth'] for c in rows)
    assert all(p['status'] == 'MEASURED' for c in rows for p in c['afterCloseTree']['processes'])
    close = max(c['closeMs'] for c in rows)
    passed = max(growth) <= 32 and close <= 2000
    assert r['cases'][1]['status'] == ('PASS' if passed else 'FAIL')
    assert read(new / 'cycle-budgets.json')['postCycleGrowthBudgetMiB'] == 32
    return {'peakGrowthMiB': max(growth), 'finalGrowthMiB': growth[-1],
            'over32MiB': sum(v > 32 for v in growth), 'maxCloseMs': close,
            'memoryBudget': 'PASS' if max(growth) <= 32 else 'FAIL',
            'adoption': 'REQUIRES_REMAINING_REPETITIONS' if passed else 'NOT_ADOPTED',
            'qualification': 'NOT_RUN'}


check('candidate-isolation-original-pixels-and-unmodified-product', ownership)
check('same-original-measured-program-and-complete-workload', full_workload)
check('all-boundaries-original-budget-failure-preserved', budgets)
for p in [Path(__file__), 'docs/testing/R16-EMPTY-GLYPH-CONTEXTS.json',
          'docs/testing/R16-EMPTY-GLYPH-CONTEXTS-LIFECYCLE.json']:
    bindings[str(p)] = sha(p)
result = {'status': 'PASS' if all(c['status'] == 'PASS' for c in cases) else 'FAIL',
          'scope': 'ISOLATED_CANDIDATE_EVIDENCE_NOT_PRODUCT_QUALIFICATION',
          'cases': cases, 'hashes': bindings, 'skips': [], 'qualification': 'NOT_RUN'}
(out / 'result.json').write_text(json.dumps(result, indent=2), encoding='utf8')
print(json.dumps({'status': result['status'], 'cases': cases, 'bindings': len(bindings),
                  'result': str(out / 'result.json')}, indent=2))
sys.exit(0 if result['status'] == 'PASS' else 1)
