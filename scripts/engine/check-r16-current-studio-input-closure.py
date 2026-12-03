"""Verify current Studio latency scope while preserving the historical audit FAIL."""
import hashlib
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]
hashes = {}


def bind(path, expected=None):
    path = (ROOT / path).resolve()
    value = hashlib.sha256(path.read_bytes()).hexdigest()
    assert expected is None or expected == value, str(path)
    hashes[str(path)] = value
    return path


def read(path):
    return json.loads(bind(path).read_text(encoding='utf8'))


gate_path = 'artifacts/engine-functional/R16/studio-input-latency/run-A8jd3H/result.json'
audit_path = 'artifacts/engine-functional/r16-studio-input-latency-evidence/run-yhb36h9p/result.json'
gate, audit = read(gate_path), read(audit_path)
assert gate['status'] == 'PASS' and len(gate['cases']) == 10
assert gate['failures'] == gate['skips'] == gate['changedInputs'] == []
for document in [gate, audit]:
    for name in ['hashes', 'artifactHashes']:
        for path, sha in document.get(name, {}).items():
            bind(path, sha)
assert audit['status'] == 'FAIL'
assert 'HISTORICAL_INPUT_CHANGED:' in audit['error']
assert audit['error'].rstrip().endswith('check-r16-player-input-latency.ts')
assert [c['id'] for c in audit['cases']] == [
    'current-build-native-source-fixtures-and-all-raw-artifact-hashes',
    'nine-unique-processes-tokens180-ordinary-inputs-and-authoritative-effects',
    'all-attempt-PNGs-font-derived-boundary-stable-pixels-and-raw100ms-classification',
    'native-child-retirement-classification-and32audio-source-stops-per-run',
]
assert all(c['status'] == 'PASS' for c in audit['cases'])
assert audit['cases'][2]['budgetPasses'] == 9 and audit['cases'][2]['budgetFailures'] == 0
assert audit['cases'][3]['nativeRetirementMeasured'] == 9
assert audit['cases'][3]['nativeRetirementNotRun'] == 0
refresh = read('docs/testing/R16-CURRENT-STUDIO-INPUT-LATENCY.json')
old_path = refresh['fixtureUpdate']['before']
old = bind(old_path, refresh['fixtureUpdate']['sha256']).read_bytes()
new = bind(refresh['fixtureUpdate']['after']).read_bytes()
assert old.count(b"'target/debug/kernelctl.exe'];") == 1
assert new == old.replace(b"'target/debug/kernelctl.exe'];", b"'target/debug/kernelctl.exe', 'target/debug/studio-host-clock.exe'];")
historical = read('artifacts/engine-functional/R16/studio-input-latency/run-CGxm0o/result.json')
probe = (ROOT / 'scripts/engine/r16-studio-input-latency-probe.mjs').resolve()
probe_hash = next(sha for p, sha in historical['hashes'].items() if (ROOT / p).resolve() == probe)
bind(probe, probe_hash)  # Original measured journey/assertions are byte-exact.
build_root = Path(gate['cases'][0]['details']['buildRoot'])
clock = bind('target/debug/studio-host-clock.exe')
bind(build_root.parent.parent / 'target/debug/studio-host-clock.exe', hashes[str(clock)])
rows = []
for case, audited in zip(gate['cases'][1:], audit['measurements'], strict=True):
    detail = case['details']
    raw = read(Path(detail['destination']) / 'result.json')
    assert raw['status'] == case['status'] == 'PASS'
    assert raw['dpi'] == detail['dpi'] == audited['dpi']
    assert raw['repetition'] == detail['repetition'] == audited['repetition']
    assert len(raw['actions']) == 20 and not raw['errors'] and not raw['gameplay']
    p95 = sorted(a['acceptedCapture']['completedAt'] - a['startedAt'] for a in raw['actions'])[18]
    assert p95 == raw['p95UpperBoundMs'] == detail['p95UpperBoundMs'] == audited['p95UpperBoundMs'] <= 100
    assert raw['retiredAudio'] == {'starts': 32, 'stops': 32, 'decodes': 4, 'contexts': [], 'liveCursors': 0}
    assert not any(p['name'] in ['game-runtime.exe', 'ui-runtime-v2.exe', 'studio-host-clock.exe'] for p in raw['closedTree']['processes'])
    rows.append({'dpi': raw['dpi'], 'repetition': raw['repetition'], 'p95UpperBoundMs': p95})
bind(Path(__file__))
out = Path(tempfile.mkdtemp(prefix='closure-', dir=ROOT / 'artifacts/engine-functional/r16-current-studio-input-latency'))
result = {'status': 'CURRENT_SCOPES_VERIFIED_HISTORICAL_AUDIT_REMAINS_FAIL',
          'qualification': 'NOT_RUN', 'measurement': gate_path, 'originalAudit': audit_path,
          'originalAuditStatus': 'FAIL', 'completedCurrentCases': audit['cases'], 'measurements': rows,
          'preservedProbe': str(probe), 'hashes': hashes,
          'limits': 'The original auditor already decoded all attempts, font boundaries and stable/cross-method pixels and verified causal input/retirement before failing its separate historical binding stage. This closure rechecks every recorded binding and raw P95, not a relabelling of the original audit. Actual ChromiumDPR1/1.5/2; not actual144DPI Player, RSS, steady GPU, endpoint or full R16 acceptance.'}
(out / 'result.json').write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding='utf8')
print(json.dumps({'out': str(out / 'result.json'), 'status': result['status'], 'actions': 180, 'boundFiles': len(hashes)}))
