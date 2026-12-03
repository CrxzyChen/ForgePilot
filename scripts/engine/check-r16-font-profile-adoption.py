"""Reconcile concrete current font/profile and DPI evidence, without accepting R16."""
from pathlib import Path
import hashlib
import json
import tempfile

receipts = {
    'tables': 'artifacts/engine-functional/r16-font-profile-tables/run-9fplz4fd/result.json',
    'parsersAndHost': 'artifacts/engine-functional/R16/font-profile-v2/run-3Vhtqi/result.json',
    'studioScales': 'artifacts/engine-functional/R16/font-profile-renderer/run-vsMbnW/result.json',
    'studioPhysical200': 'artifacts/engine-functional/R16/font-profile-renderer-dpi200/run-SnsXpq/result.json',
    'resources': 'artifacts/engine-functional/R16/ui-resources-v2/run-s1dcpu/result.json',
    'resourceHost': 'artifacts/engine-functional/R16/ui-resource-host-v2/run-evdxoR/result.json',
    'rust': 'artifacts/r10-architecture/rust-regression/run-E1kEVm/result.json',
    'release': 'artifacts/engine-functional/R16/release-player-build/run-bzigR0/result.json',
    'playerPhysical200': 'artifacts/engine-functional/R16/mixed-player-dpi200-input-journey/run-g5IOt1/result.json',
    'playerPhysical200Audit': 'artifacts/engine-functional/r16-mixed-player-dpi200-input-evidence/run-odk_qmv7/result.json',
    'playerReplacementPixels': 'artifacts/engine-functional/R16/font-profile-player-window-dpi200/run-2lMc0W/result.json',
}
root = Path(__file__).resolve().parents[2]
base = root / 'artifacts/engine-functional/r16-font-profile-adoption'
base.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
hashes = {str(Path(__file__)): sha(__file__)}
bindings = {}
cases = []
try:
    for name, path in receipts.items():
        row = json.loads(Path(path).read_text(encoding='utf8'))
        hashes[path] = sha(path)
        assert row['status'] == 'PASS', name
        assert not row.get('failures') and not row.get('skips') and not row.get('changedInputs'), name
        for p, h in (row.get('hashes', {}) | row.get('artifactHashes', {}) | row.get('binaries', {})).items():
            canonical = str(Path(p).resolve())
            assert canonical not in bindings or bindings[canonical] == h, p
            bindings[canonical] = h
        if name == 'rust':
            actual = [c for run in row['runs'] for c in run['cases']]
            passed = sum(c['status'] == 'ok' for c in actual)
            ignored = sum(c['status'].startswith('ignored') for c in actual)
            assert passed == 888 and ignored == 112 and len(actual) == 1000
            assert all(s['failed'] == s['filtered'] == 0 for run in row['runs'] for s in run['summaries'])
            cases.append({'id': name, 'status': 'PASS', 'passed': passed, 'ignoredUnaccepted': ignored})
        else:
            assert all(c['status'] == 'PASS' for c in row['cases']), name
            cases.append({'id': name, 'status': 'PASS', 'passed': len(row['cases'])})
    for p, h in bindings.items():
        assert sha(p) == h, p
    cases.append({'id': 'all-current-selected-source-binary-and-artifact-bindings', 'status': 'PASS', 'bindings': len(bindings)})
except Exception as error:
    cases.append({'id': 'evidence-reconciliation', 'status': 'FAIL', 'error': repr(error)})
report = {
    'identity': 'r16-font-profile-adoption/2',
    'status': 'PASS' if all(c['status'] == 'PASS' for c in cases) else 'FAIL',
    'profile': 'docs/design/R16-FONT-PROFILE-2.json',
    'cases': cases, 'receipts': receipts, 'hashes': hashes, 'checkedBindings': bindings,
    'qualification': 'FONT_PROFILE_AND_SCOPED_DPI_ONLY_NOT_R16_ACCEPTANCE',
    'observed': {'playerDpi': 192, 'studioDpr': 2, 'studioZoomFactor': 1, 'inputWindows': 8, 'originalInputAssertions': 65, 'inputDecisionsCommittedOnce': 51, 'inputCaptures': 24, 'replacementPixelComparisons': 3},
    'limits': ['Decorated Player window partly outside monitor; tested panel and input positions fully visible. No whole-window-fit claim.', 'Earlier failed historical UI2-unavailable/session gates remain failed. This evidence does not promote them.', 'First replacement-window attempt failed target-title discovery; its raw results and failed runner snapshot remain preserved.', 'No physical input/latency, GPU-mainpass/RSS/repetitions, second audio endpoint or full-round acceptance. Formal32/48,R16 accepted2/6 unchanged.', 'No Windows font installation, product installation, packaging or publication.'],
}
(out / 'result.json').write_text(json.dumps(report, indent=2), encoding='utf8')
print(json.dumps({'status': report['status'], 'output': str(out/'result.json'), 'cases': cases}))
raise SystemExit(0 if report['status'] == 'PASS' else 1)
