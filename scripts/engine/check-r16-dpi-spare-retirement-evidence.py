"""Audit post-commit spare retirement without promoting pixel estimates to RSS."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile

root = Path(__file__).resolve().parents[2]
base = root / 'artifacts/engine-functional/r16-dpi-spare-retirement'
out = Path(tempfile.mkdtemp(prefix='evidence-', dir=base))
read = lambda p: json.loads((root / p).read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256((root / p).read_bytes()).hexdigest()
spec = read('docs/testing/R16-DPI-SPARE-RETIREMENT.json')
bindings, cases = {}, []


def check(name, fn):
    try:
        cases.append({'id': name, 'status': 'PASS', 'details': fn()})
    except Exception as error:
        cases.append({'id': name, 'status': 'FAIL', 'error': repr(error)})


def gate(path, historical=False, initial=False):
    r = read(path)
    assert r['skips'] == r['changedInputs'] == []
    bindings[str(path)] = sha(path)
    for p, expected in {**r['hashes'], **r['artifactHashes']}.items():
        actual = p
        if historical and p.replace('\\', '/').endswith(spec['product']):
            actual = spec['source']
        if initial and p.replace('\\', '/').endswith('scripts/engine/check-r16-dpi-spare-retirement.ts'):
            actual = base / 'initial-driver.ts'
        if initial and p.replace('\\', '/').endswith('docs/testing/R16-DPI-SPARE-RETIREMENT.json'):
            actual = base / 'initial-contract.json'
        assert sha(actual) == expected, str(actual)
        bindings[str(actual)] = expected
    return r


def implementation():
    assert sha(spec['source']) == spec['sha256']
    assert sha(spec['product']) == sha(spec['candidate']) == spec['candidateSha256']
    old = (root / spec['source']).read_text(encoding='utf8')
    new = (root / spec['product']).read_text(encoding='utf8')
    assert old.count(spec['before']) == 1 and old.replace(spec['before'], spec['after']) == new
    for path in ['artifacts/engine-functional/R16/dpi-spare-retirement-baseline/run-hSNrFc/result.json',
                 'artifacts/engine-functional/R16/dpi-spare-retirement-experiment/run-yLiomn/result.json']:
        g = gate(path, True, True)
        assert g['status'] == 'FAIL' and g['cases'][0]['status'] == 'PASS'
        rows = read(next(p for p in g['artifactHashes'] if p.endswith('dpi-spares.json')))
        assert rows[0]['changed']['dpi'] == 1 and rows[0]['changed']['detachedPixels'] == 301920
    return {'onlyChange': 'Empty incompatible detached pixels after successful full staging/DOM replacement',
            'sameDpiStoragePreserved': True, 'initialFixtureFailureRetained': True,
            'correctedPrecondition': 'Explicit DPI2 before six actual transitions; all original assertions retained'}


def storage_and_pixels():
    b = gate('artifacts/engine-functional/R16/dpi-spare-retirement-baseline/run-51L3Sm/result.json', True)
    c = gate('artifacts/engine-functional/R16/dpi-spare-retirement-experiment/run-CcQilL/result.json', True)
    assert len(b['cases']) == len(c['cases']) == 3
    assert b['status'] == 'FAIL' and c['status'] == 'PASS'
    assert [x['id'] for x in b['failures']] == ['six-DPI-transitions-retire-incompatible-spares']
    assert all(x['status'] == 'PASS' for x in c['cases'])
    before = read(next(p for p in b['artifactHashes'] if p.endswith('dpi-spares.json')))
    after = read(next(p for p in c['artifactHashes'] if p.endswith('dpi-spares.json')))
    assert len(before) == len(after) == 6
    assert [r['changed']['dpi'] for r in after] == [1, 1.5, 2, 1, 2, 1.5]
    rows = []
    for a, z in zip(before, after):
        for arm in ['changed', 'same']:
            old = dict(a[arm]); new = dict(z[arm])
            old_pixels = old.pop('detachedPixels'); new_pixels = new.pop('detachedPixels')
            assert old == new
            assert old_pixels > 0
            assert new_pixels == (0 if arm == 'changed' else old_pixels)
        assert z['changed']['createdCanvases'] == z['same']['createdCanvases']
        rows.append({'dpi': z['changed']['dpi'], 'oldDetachedPixels': a['changed']['detachedPixels'],
                     'newDetachedPixels': 0, 'sameDpiDetachedPixels': z['same']['detachedPixels']})
    return {'transitions': rows, 'exactLiveComparisons': 12, 'noAdditionalCanvasCreations': True,
            'scope': 'Actual native canvas dimensions and exact pixels, not physical GPU memory or RSS'}


def product_regressions():
    reports = []
    for path, count in [
        ('artifacts/engine-functional/R16/ui2-studio-paint-dpi-2/run-c398KD/result.json', 7),
        ('artifacts/engine-functional/R16/ui2-paint-reuse-safety/run-gHOroc/result.json', 3),
    ]:
        g = gate(path)
        assert g['status'] == 'PASS' and len(g['cases']) == 1
        r = read(g['cases'][0]['details']['receipt'])
        assert r['status'] == 'PASS' and len(r['cases']) == count
        assert all(c['status'] == 'PASS' for c in r['cases'])
        reports.append({'receipt': path, 'originalCases': [c['id'] for c in r['cases']]})
    return reports


def original_long():
    g = gate(sys.argv[1])
    assert g['cases'][0]['status'] == 'PASS'
    raw = Path(g['cases'][0]['details']['receipt']).parent
    rows = read(raw / 'cycles.json')
    assert len(rows) == 30 and sum(c['completedFrames'] for c in rows) == 3600
    assert len(read(raw / 'process-observations.json')) == 61
    assert all(c['committedTicks'] >= 120 for c in rows)
    warm = rows[0]['afterCloseTree']['rssBytes']
    growth = [(c['afterCloseTree']['rssBytes'] - warm) / 1048576 for c in rows]
    close = max(c['closeMs'] for c in rows)
    passed = max(growth) <= 32 and close <= 2000
    assert g['cases'][1]['status'] == ('PASS' if passed else 'FAIL')
    assert read(raw / 'cycle-budgets.json')['postCycleGrowthBudgetMiB'] == 32
    return {'cycles': 30, 'frames': 3600, 'ticks': sum(c['committedTicks'] for c in rows),
            'peakGrowthMiB': max(growth), 'finalGrowthMiB': growth[-1], 'over32MiB': sum(v > 32 for v in growth),
            'maxCloseMs': close, 'memoryBudget': 'PASS' if max(growth) <= 32 else 'FAIL',
            'qualification': 'NOT_RUN'}


check('only-post-commit-DPI-spare-retirement-and-initial-failure-preserved', implementation)
check('six-transitions-exact-live-pixels-and-retained-storage-bound', storage_and_pixels)
check('current-product-original-ten-real-window-regressions', product_regressions)
check('current-original-full-lifecycle-and-all-boundary-budget-verdict', original_long)
for p in [Path(__file__), 'docs/testing/R16-DPI-SPARE-RETIREMENT.json']:
    bindings[str(p)] = sha(p)
r = {'status': 'PASS' if all(c['status'] == 'PASS' for c in cases) else 'FAIL',
     'scope': 'DPI_SPARE_STORAGE_CORRECTNESS_AND_ORIGINAL_MEMORY_VERDICT_NOT_FULL_QUALIFICATION',
     'cases': cases, 'hashes': bindings, 'skips': [], 'qualification': 'NOT_RUN'}
(out / 'result.json').write_text(json.dumps(r, indent=2), encoding='utf8')
print(json.dumps({'status': r['status'], 'cases': cases, 'bindings': len(bindings), 'result': str(out / 'result.json')}, indent=2))
sys.exit(0 if r['status'] == 'PASS' else 1)
