"""Check the constructor-only fix, real native failures and preserved RSS failures."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile

root = Path(__file__).resolve().parents[2]
base = root / 'artifacts/engine-functional/r16-glyph-constructor-cleanup'
out = Path(tempfile.mkdtemp(prefix='evidence-', dir=base))
read = lambda p: json.loads((root / p).read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256((root / p).read_bytes()).hexdigest()
spec = read('docs/testing/R16-GLYPH-CONSTRUCTOR-CLEANUP.json')
bindings, cases = {}, []


def check(name, fn):
    try:
        cases.append({'id': name, 'status': 'PASS', 'details': fn()})
    except Exception as error:
        cases.append({'id': name, 'status': 'FAIL', 'error': repr(error)})


def gate(path, historical=False):
    r = read(path)
    assert r['skips'] == r['changedInputs'] == []
    bindings[str(path)] = sha(path)
    for p, expected in {**r['hashes'], **r['artifactHashes']}.items():
        actual = spec['source'] if historical and p.replace('\\', '/').endswith(spec['product']) else p
        assert sha(actual) == expected, actual
        bindings[actual] = expected
    return r


def implementation():
    assert sha(spec['source']) == spec['sha256']
    assert sha(spec['product']) == sha(spec['candidate']) == spec['candidateSha256']
    old = (root / spec['source']).read_text(encoding='utf8')
    new = (root / spec['product']).read_text(encoding='utf8')
    assert old.count(spec['before']) == 1
    assert old.replace(spec['before'], spec['after']) == new
    assert 'idleGlyphContexts' not in new
    return {'change': 'Constructor exception cleanup only; same success body and thrown object',
            'poolingAdopted': False, 'fieldInitializerFailures': 'Outside this change', 'rssQualification': 'NOT_RUN'}


def native_failures():
    b = gate('artifacts/engine-functional/R16/glyph-constructor-cleanup-baseline/run-APeGK3/result.json', True)
    c = gate('artifacts/engine-functional/R16/glyph-constructor-cleanup-experiment/run-pnBR1f/result.json', True)
    p = gate('artifacts/engine-functional/R16/glyph-constructor-cleanup-product/run-wC5INJ/result.json')
    assert len(b['cases']) == len(c['cases']) == len(p['cases']) == 11
    assert b['status'] == 'FAIL' and c['status'] == p['status'] == 'PASS'
    assert [x['id'] for x in b['failures']] == ['all-failed-constructor-contexts-zero-and-default-font']
    assert [x['id'] for x in b['cases']] == [x['id'] for x in p['cases']]
    assert all(x['status'] == 'PASS' for x in b['cases'][3:])
    assert all(x['status'] == 'PASS' for x in p['cases'])
    before = b['cases'][0]['details']
    after = p['cases'][0]['details']
    assert len(before) == len(after) == 6
    for a, z in zip(before, after):
        assert not a['reset'] and z['reset']
        assert a['mode'] == z['mode'] and a['sameError'] and z['sameError']
        assert a['error'] == z['error'] and a['contextCount'] == z['contextCount'] == 2
    for a, z in zip(b['cases'][3]['details']['pictures'], p['cases'][3]['details']['pictures']):
        assert a['dpi'] == z['dpi']
        assert len({sha(v) for v in [a['original'], a['candidate'], z['original'], z['candidate']]}) == 1
    return {'nativeFailureModes': 6, 'failedContextPairsReset': 6, 'oldErrorsPreserved': 6,
            'concurrentIsolationAndRecovery': p['cases'][2]['details'], 'originalCasesPreserved': 8,
            'exactDpiPictures': [1, 1.5, 2]}


def retained_failures():
    rows = []
    for path in ['artifacts/engine-functional/R16/ui-audio-workbench-lifecycle-repetition-1/run-6rh2M7/result.json',
                 'artifacts/engine-functional/R16/empty-glyph-contexts-lifecycle-repetition-1/run-gLu4zO/result.json']:
        g = gate(path, True)
        assert g['status'] == 'FAIL' and g['cases'][0]['status'] == 'PASS' and g['cases'][1]['status'] == 'FAIL'
        raw = Path(g['cases'][0]['details']['receipt']).parent
        cycles = read(raw / 'cycles.json')
        assert len(cycles) == 30 and sum(c['completedFrames'] for c in cycles) == 3600
        warm = cycles[0]['afterCloseTree']['rssBytes']
        growth = [(c['afterCloseTree']['rssBytes'] - warm) / 1048576 for c in cycles]
        assert max(growth) > 32
        rows.append({'receipt': path, 'peakMiB': max(growth), 'finalMiB': growth[-1],
                     'over32MiB': sum(v > 32 for v in growth), 'source': 'Pre-fix glyph source verified from snapshot'})
    return {'historicalFailures': rows, 'newSuccessfulLifecycleMeasurement': 'NOT_RUN',
            'adoptedFix': 'Exceptional path only; no memory qualification claimed'}


check('only-constructor-failure-cleanup-adopted', implementation)
check('real-native-failures-errors-isolation-recovery-and-original-pixels', native_failures)
check('prior-full-lifecycle-failures-preserved-as-historical', retained_failures)
for p in [Path(__file__), 'docs/testing/R16-GLYPH-CONSTRUCTOR-CLEANUP.json']:
    bindings[str(p)] = sha(p)
r = {'status': 'PASS' if all(c['status'] == 'PASS' for c in cases) else 'FAIL',
     'scope': 'CONSTRUCTOR_FAILURE_CLEANUP_NOT_FULL_QUALIFICATION', 'cases': cases,
     'hashes': bindings, 'skips': [], 'qualification': 'NOT_RUN'}
(out / 'result.json').write_text(json.dumps(r, indent=2), encoding='utf8')
print(json.dumps({'status': r['status'], 'cases': cases, 'bindings': len(bindings), 'result': str(out / 'result.json')}, indent=2))
sys.exit(0 if r['status'] == 'PASS' else 1)
