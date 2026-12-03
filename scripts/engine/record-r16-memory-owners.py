"""Run owner-review controls and independently audit the derived endpoint evidence."""
import hashlib
import json
from pathlib import Path
from statistics import median
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r16-memory-owner-review'
PROTECTED = {
    'lib/roadmap.ts': '328db984ecd387281d00a7bc67c1ac61ab249c22df2dbbc2f111f1be552aad9e',
    'docs/design/ENGINE-FUNCTIONAL-PLAN.json': 'e0c5b07fae2c5dbe08a896b5996303077847919bf235e5fc299e107152cac8bd',
    'docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json': '17235509eff96614c912684c8725bfc89ac75b45ba06132bd52a8b8ae0fe4669',
    'docs/testing/R16-MEMORY-ACCEPTANCE-AMENDMENT.json': '36808b6572cf7e908f9880e329fa0ce9cbd4cff53028d4b78e333b5c4f662b65',
}


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8-sig'))


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def write(path, data):
    Path(path).write_bytes((json.dumps(data, ensure_ascii=False, indent=2) + '\n').encode('utf-8'))


def main():
    BASE.mkdir(parents=True, exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix='record-', dir=BASE))
    hashes = {}
    def bind(path, expected=None):
        p = (ROOT / path).resolve()
        h = sha(p)
        if expected is not None:
            assert h == expected, str(p)
        hashes[str(p)] = h
        return p
    for p, h in PROTECTED.items():
        bind(p, h)
    for p in ('record-r16-memory-owners.py', 'review-r16-memory-owners.py', 'check-r16-memory-owners.py'):
        bind(ROOT / 'scripts/engine' / p)
    bind('docs/testing/R16-MEMORY-OWNER-REVIEW-v1.json')
    controls = subprocess.run([sys.executable, '-X', 'utf8', 'scripts/engine/check-r16-memory-owners.py'],
                              cwd=ROOT, capture_output=True, text=True, encoding='utf-8', timeout=60)
    (out / 'controls.stdout.txt').write_text(controls.stdout, encoding='utf-8')
    (out / 'controls.stderr.txt').write_text(controls.stderr, encoding='utf-8')
    assert controls.returncode == 0 and 'Ran 14 tests' in controls.stderr and controls.stderr.rstrip().endswith('OK'), controls.stderr
    control_names = [line.split(' (')[0] for line in controls.stderr.splitlines() if line.startswith('test_')]
    assert len(control_names) == 14 and len(set(control_names)) == 14
    run = subprocess.run([sys.executable, '-X', 'utf8', 'scripts/engine/review-r16-memory-owners.py'],
                         cwd=ROOT, capture_output=True, text=True, encoding='utf-8', timeout=60)
    (out / 'review.stdout.txt').write_text(run.stdout, encoding='utf-8')
    (out / 'review.stderr.txt').write_text(run.stderr, encoding='utf-8')
    assert run.returncode == 0, run.stderr
    info = json.loads(run.stdout)
    result_path = bind(info['path'], info['sha256'])
    r = read(result_path)
    for p, h in r['hashes'].items():
        bind(p, h)
    assert r['qualification'] == 'NOT_RUN' and r['formalAdmission'] is False and r['numericTolerance'] is None
    contract = read(ROOT / 'docs/testing/R16-MEMORY-OWNER-REVIEW-v1.json')
    matrix = read(ROOT / contract['matrix'])
    point_checks = endpoint_checks = heap_checks = 0
    for w, source in zip(r['windows'], matrix['windows'], strict=True):
        assert (w['repetition'], w['mode']) == (source['repetition'], source['mode'])
        cycles = read(Path(source['directory']) / 'cycles.json')
        for g in w['groups']:
            rows = [c for c in cycles[9:] if c['liveTransitionDpi'] == g['dpi']]
            for c in g['cohorts']:
                for metric, series in c['metrics'].items():
                    expected = []
                    missing = []
                    for row in rows:
                        match = [p for p in row['afterCloseTree']['processes'] if
                                 (p['pid'], p['birthFileTime100ns']) == (c['pid'], c['birth'])]
                        assert len(match) <= 1
                        if match:
                            expected.append({'cycle': row['cycle'], 'bytes': match[0][metric]})
                        else:
                            missing.append(row['cycle'])
                    assert series['samples'] == expected and series['missingCycles'] == missing
                    if len(expected) == 10:
                        values = [p['bytes'] / 1048576 for p in expected]
                        assert series['medianGrowthMiB'] == median(values[-3:]) - median(values[:3])
                    point_checks += len(expected)
            for metric, d in g['endpointDecomposition'].items():
                identities = [{(p['pid'], p['birthFileTime100ns']) for p in c['afterCloseTree']['processes']} for c in rows]
                assert all(ids == identities[0] for ids in identities)
                assert d['status'] == 'EXACT_OBSERVED_ENDPOINT_DECOMPOSITION'
                assert d['firstCycle'] == rows[0]['cycle'] and d['lastCycle'] == rows[-1]['cycle']
                expected = {}
                for p in rows[0]['afterCloseTree']['processes']:
                    key = p['pid'], p['birthFileTime100ns']
                    last = next(q for q in rows[-1]['afterCloseTree']['processes'] if (q['pid'], q['birthFileTime100ns']) == key)
                    expected[key] = last[metric] - p[metric]
                assert {(p['pid'], p['birth']): p['deltaBytes'] for p in d['cohorts']} == expected
                assert d['aggregateDeltaBytes'] == sum(expected.values()) == rows[-1]['afterCloseTree'][metric] - rows[0]['afterCloseTree'][metric]
                endpoint_checks += 1
            for group, raw in [('mainHeap', 'afterCloseMain'), ('rendererHeapApproximate', 'rendererHeap')]:
                for metric, series in g[group].items():
                    assert series['samples'] == [{'cycle': c['cycle'], 'bytes': c[raw][metric]} for c in rows]
                    heap_checks += len(rows)
    assert (point_checks, endpoint_checks, heap_checks) == (2160, 36, 1080)
    # Prior precise diagnostics are contextual references, not current-source admission.
    prior = []
    for p, h, scope in [
        ('artifacts/engine-functional/r16-current-renderer-boundaries/prepared-9ifn3vea/audit-result.json',
         'a108407f0c29f5357a1c7c1603586cdfcb7141396a5994c93a5e9eded72c83f0',
         'Earlier default-startup 39-cycle precise Renderer counters. Separate instrumented parent/source epoch; not a same-parent decomposition or calibration.'),
        ('artifacts/engine-functional/r16-bounded-main-allocation/audit-bzdsn4tm/result.json',
         '28eb19cbc9e97f252007cddf5a34dc0aa748d3e30f95f2969db940a6ad9ddd6c',
         'Earlier bounded 18-cycle main allocation/space diagnostic. Nursery capacity and cumulative allocations are not retained-object sizes or current acceptance.')]:
        bind(p, h)
        prior.append({'path': p, 'sha256': h, 'scope': scope, 'reuse': 'CONTEXT_ONLY_RECEIPT_INTEGRITY_CHECKED'})
    for p in out.iterdir():
        if p.is_file():
            bind(p)
    for p, h in PROTECTED.items():
        bind(p, h)
    record = {'identity': 'r16-memory-owner-review-record/1', 'status': 'SCOPED_HISTORICAL_DIAGNOSTIC_VERIFIED',
              'review': {'path': str(result_path), 'sha256': sha(result_path)}, 'summary': r['summary'],
              'sourceInputsCompared': r['sourceInputsCompared'], 'sourceChanges': len(r['sourceChanges']),
              'controls': [{'id': name, 'status': 'PASS'} for name in control_names], 'failures': [], 'skips': [],
              'independentAudit': {'cohortCounterPoints': point_checks, 'coherentEndpointDecompositions': endpoint_checks, 'heapCounterPoints': heap_checks},
              'contextReferences': prior, 'hashes': hashes, 'protected': PROTECTED,
              'numericTolerance': None, 'qualification': 'NOT_RUN', 'formalAdmission': False,
              'next': 'Reuse process-specific evidence and prior precise diagnostics. Do not recollect unchanged cycles, infer a leak from main nursery capacity, assume renderer approximate plateaus prove bounded memory, or derive a tolerance from on/off drift. Remaining retention qualification requires an independent bounded-retention rationale; continue other authorized functional work meanwhile.'}
    path = out / 'record.json'
    write(path, record)
    print(json.dumps({'path': str(path), 'sha256': sha(path), 'status': record['status'],
                      'controls': len(control_names), 'bindings': len(hashes), 'audit': record['independentAudit'],
                      'summary': r['summary']}, ensure_ascii=False))


if __name__ == '__main__':
    main()
