"""Scope completed current latency checks without relabelling historical failures."""
import hashlib
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]
hashes = {}


def bind(path, expected=None):
    path = (ROOT / path).resolve()
    actual = hashlib.sha256(path.read_bytes()).hexdigest()
    assert expected is None or expected == actual, str(path)
    hashes[str(path)] = actual
    return path


def read(path):
    return json.loads(bind(path).read_text(encoding='utf8'))


pairs = [
    (1, 'artifacts/engine-functional/R16/player-input-latency/run-eRylwR/result.json',
     'artifacts/engine-functional/r16-player-input-latency-evidence/run-7nu69vus/result.json'),
    (2, 'artifacts/engine-functional/R16/player-input-latency-dpi200/run-SMUwSM/result.json',
     'artifacts/engine-functional/r16-player-input-latency-evidence/run-kul58qlh/result.json'),
]
case_ids = [
    'current-source-Release-build-reference-and-all-artifact-hashes',
    'sixty-unique-accepted-inputs-raw-commit-causality-no-gameplay-leaks',
    'sixty-decoded-RGB-transitions-stable-equality-and-unmodified100ms-P95',
    'three-complete-UI-and32-audio-cursor-retirements',
]
rows = []
for dpi, gate_path, audit_path in pairs:
    gate, audit = read(gate_path), read(audit_path)
    assert gate['status'] == 'PASS' and len(gate['cases']) == 3
    assert gate['failures'] == gate['skips'] == gate['changedInputs'] == []
    for document in [gate, audit]:
        for name in ['hashes', 'artifactHashes']:
            for path, sha in document.get(name, {}).items():
                bind(path, sha)
    assert audit['status'] == 'FAIL'
    assert 'HISTORICAL_INPUT_CHANGED:' in audit['error']
    assert audit['error'].rstrip().endswith('check-r16-player-input-latency.ts')
    assert [c['id'] for c in audit['cases']] == case_ids
    assert all(c['status'] == 'PASS' for c in audit['cases'])
    assert audit['cases'][1]['actualDpi'] == [dpi]
    p95 = []
    for case in gate['cases']:
        measured = read(Path(case['details']['destination']) / 'result.json')
        assert measured['dpi'] == dpi and len(measured['actions']) == 20
        assert measured['p95UpperBoundMs'] == case['details']['p95UpperBoundMs'] <= 100
        if dpi == 2:
            monitor = measured['monitorSelection']
            assert monitor['readOnlyDisplayConfiguration'] is True
            assert monitor['verifiedWindowDpi'] == 192
            assert monitor['selected']['effectiveDpi'] == [192, 192]
            left, top, right, bottom = monitor['selected']['workPhysical']
            x0, y0, x1, y1 = monitor['initialPanelPhysical']
            assert left <= x0 < x1 <= right and top <= y0 < y1 <= bottom
        p95.append(measured['p95UpperBoundMs'])
    assert p95 == audit['cases'][2]['p95UpperBoundMs']
    rows.append({'dpi': dpi, 'measurement': gate_path, 'originalAudit': audit_path,
                 'originalAuditStatus': 'FAIL', 'completedCurrentCases': case_ids,
                 'p95UpperBoundMs': p95, 'acceptedActions': 60,
                 'unresolvedHistoricalCase': 'two-original-startup-geometry-failures-and-exact-helper-snapshot-preserved'})

original = bind('scripts/engine/check-r16-player-input-latency.ts').read_text(encoding='utf8')
candidate = bind('scripts/engine/check-r16-player-input-latency-dpi200.ts').read_text(encoding='utf8')
edits = [
    ("'artifacts/engine-functional/r16-player-input-latency'", "'artifacts/engine-functional/r16-player-input-latency-dpi200'"),
    ("'player-input-latency',", "'player-input-latency-dpi200',"),
    ("resolve('scripts/engine/measure-r16-player-input-latency.py')", "resolve('scripts/engine/measure-r16-player-input-latency-dpi200.py')"),
    ("assert.equal(measured.status, 'PASS');", "assert.equal(measured.dpi, 2); assert.equal(measured.status, 'PASS');"),
    ("'docs/testing/R16-PLAYER-INPUT-LATENCY.json',", "'docs/testing/R16-PLAYER-INPUT-LATENCY.json', 'docs/testing/R16-PLAYER-INPUT-LATENCY-DPI200.json',\n    'scripts/engine/measure-r16-player-input-latency-dpi200.py', 'scripts/engine/check-r16-mixed-player-dpi150-input-window.py', 'scripts/engine/check-r16-mixed-player-dpi200-input-window.py', 'scripts/engine/check-r16-player-input-latency.ts',"),
]
for before, after in edits:
    assert original.count(before) == 1
    original = original.replace(before, after)
assert original == candidate
helper = bind('scripts/engine/measure-r16-player-input-latency-dpi200.py').read_text(encoding='utf8')
assert "definitions, body = source.split('\\ntry:\\n', 1)" in helper
assert "exec(compile('try:\\n' + body, 'scripts/engine/measure-r16-player-input-latency.py', 'exec'))" in helper
assert helper.count('body =') == 1  # The original measured body is never edited.
contract = read('docs/design/R16-MEASUREMENT-CONTRACT.json')
assert 'does not claim physical keyboard-to-photon latency' in contract['sampling']['input']
assert contract['budgets']['inputToComposedPixelP95Ms'] == 100
bind(Path(__file__))
base = ROOT / 'artifacts/engine-functional/r16-current-input-latency'
base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='closure-', dir=base))
result = {'status': 'CURRENT_SCOPES_VERIFIED_HISTORICAL_AUDITS_REMAIN_FAIL',
          'qualification': 'NOT_RUN', 'measurements': rows, 'hashes': hashes,
          'limits': 'Uses the four completed original current audit checks, including decoded pixels and raw causal events, after all bindings match. Does not relabel either original audit or its fifth historical case. No150DPI/currentStudio latency or complete R16 qualification. Physical keyboard-to-photon is outside the frozen R16 input metric.'}
(out / 'result.json').write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding='utf8')
print(json.dumps({'out': str(out / 'result.json'), 'status': result['status'], 'actions': 120, 'boundFiles': len(hashes)}))
