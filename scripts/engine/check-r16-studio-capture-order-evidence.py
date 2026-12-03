"""Verify the single capture-order change independently of the memory verdict."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile
import traceback

def read(p):
    return json.loads(Path(p).read_text(encoding='utf8'))

def sha(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()

base = Path('artifacts/engine-functional/r16-studio-capture-order-evidence')
base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base)).resolve()
report = {'identity': 'r16-studio-capture-order-evidence/1', 'status': 'FAIL',
          'qualification': 'NOT_RUN', 'cases': [], 'hashes': {}}
try:
    prior_path, current_path, audit_path = map(Path, sys.argv[1:4])
    prior, current, audit = map(read, [prior_path, current_path, audit_path])
    assert prior['status'] == 'FAIL' and len(prior['failures']) == 2
    assert current['cases'][0]['status'] == 'PASS'
    assert audit['status'] == 'PASS' and len(audit['cases']) == 7
    for gate in [prior, current]:
        assert not gate['changedInputs'] and not gate['skips']
        for p, h in (gate['hashes'] | gate['artifactHashes']).items():
            assert sha(p) == h, p
            report['hashes'][p] = h
    for p, h in audit['hashes'].items():
        assert sha(p) == h, p
        report['hashes'][p] = h
    assert str(current_path) in audit['hashes']
    old_root = next(Path(p).parent for p in prior['artifactHashes'] if p.endswith('workbench-result.json'))
    root = Path(current['cases'][0]['details']['receipt']).parent
    expected = (old_root / 'probe.mjs').read_text(encoding='utf8')
    expected = expected.replace(json.dumps(str(old_root))[1:-1], json.dumps(str(root))[1:-1])
    original = 'const cdp=await screenshot(clip),electron=(await win.webContents.capturePage(clip)).toPNG(),after=await geometry();'
    reversed_order = 'const electron=(await win.webContents.capturePage(clip)).toPNG(),cdp=await screenshot(clip),after=await geometry();'
    assert expected.count(original) == 1
    expected = expected.replace(original, reversed_order).replace(
        'Six-cycle compact-publication telemetry control with precise unforced heap counters.',
        'Six-cycle fixed Electron-before-CDP static capture-order control with compact-publication telemetry and precise unforced heap counters.')
    assert expected == (root / 'probe.mjs').read_text(encoding='utf8'), 'UNDECLARED_PROBE_DIFFERENCE'
    before, after = read(old_root / 'build-reuse.json'), read(root / 'build-reuse.json')
    assert before == after, 'BUILD_REUSE_CHANGED'
    report['cases'].append({'id': 'identical-build-and-only-three-static-pairs-reordered', 'status': 'PASS'})
    budget = next(c['details'] for c in audit['cases'] if c['id'] == 'independent-original-first-warm-budget-verdict-preserved')
    report['cases'].append({'id': 'complete-six-cycle-independent-audit-and-original-budget-verdict',
                            'status': 'PASS', 'budgets': budget})
    report['scope'] = ('Six-cycle diagnostic control only. No full captures or additional waits. Exact bitmap '
                       'assertions and all workloads/budgets retained. Earlier failed pairs remain failed. '
                       'No comparison to partial memory observations or proof of Chromium root cause.')
    report['status'] = 'PASS'
except Exception:
    report['error'] = traceback.format_exc()
for p in [Path(__file__), *map(Path, sys.argv[1:4])]:
    report['hashes'][str(p)] = sha(p)
(out / 'result.json').write_text(json.dumps(report, indent=2), encoding='utf8')
print(json.dumps({'path': str(out / 'result.json'), 'status': report['status'],
                  'cases': report['cases'], 'error': report.get('error')}))
sys.exit(0 if report['status'] == 'PASS' else 1)
