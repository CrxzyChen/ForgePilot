"""Audit current glyph journeys without promoting historical source closure."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile
import traceback

ROOT = Path(__file__).resolve().parents[2]
out = Path(tempfile.mkdtemp(prefix='evidence-', dir=ROOT / 'artifacts/engine-functional/r16-current-workbench-glyph'))
bindings, cases = {}, []


def sha(path):
    with (ROOT / path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def read(path):
    bindings[str(ROOT / path)] = sha(path)
    return json.loads((ROOT / path).read_text(encoding='utf-8'))


def closure(path):
    value = read(path)
    for key in ['hashes', 'artifactHashes']:
        for source, expected in value.get(key, {}).items():
            assert sha(source) == expected, source
            bindings[str(ROOT / source)] = expected
    return value


def check(name, fn):
    try:
        cases.append({'id': name, 'status': 'PASS', 'details': fn()})
    except Exception:
        cases.append({'id': name, 'status': 'FAIL', 'error': traceback.format_exc()})


config = read(sys.argv[1])


def changes():
    manifest = read(config['before'])
    for name, entry in manifest['files'].items():
        assert sha(entry['snapshot']) == entry['sha256']
        bindings[entry['snapshot']] = entry['sha256']
        before = Path(entry['snapshot']).read_text(encoding='utf-8')
        if name.endswith('.ts'):
            expected = before.replace(
                "const buildReceiptPath = 'artifacts/engine-functional/R16/studio-input-latency/run-CGxm0o/result.json';",
                "const buildReceiptPath = process.argv[3] ?? 'artifacts/engine-functional/R16/studio-input-latency/run-CGxm0o/result.json';")
            expected = expected.replace(
                "const priorApp = resolve('artifacts/engine-functional/r16-studio-input-latency/run-O7JE2A/app');",
                "const priorApp = resolve(buildReceipt.cases[0].details.appRoot ?? 'artifacts/engine-functional/r16-studio-input-latency/run-O7JE2A/app');")
            expected = expected.replace('          fullWorkbench: true,', '          fullWorkbench: true,\n          buildReceipt: buildReceiptPath,')
        else:
            expected = before.replace(
                "build='artifacts/engine-functional/R16/studio-input-latency/run-CGxm0o/result.json'",
                "build=gate['cases'][0]['details'].get('buildReceipt', 'artifacts/engine-functional/R16/studio-input-latency/run-CGxm0o/result.json')")
        assert expected != before and (ROOT / name).read_text(encoding='utf-8') == expected, name
        bindings[str(ROOT / name)] = sha(name)
    return {'files': 2, 'scope': 'Build dependency only; original case identities and assertions unchanged.'}


def current():
    build = closure(config['composition'])
    assert build['status'] == 'PASS' and not build['changedInputs'] and not build['skips']
    for field in ['releaseRuntimeReceipt', 'releasePlayerReceipt']:
        release = closure(build['cases'][0]['details'][field])
        assert release['status'] == 'PASS' and len(release['cases']) == 1
    for path in config['journeys']:
        gate = closure(path)
        assert gate['status'] == 'PASS' and not gate['changedInputs'] and not gate['skips']
        assert len(gate['cases']) == 1
        detail = gate['cases'][0]['details']
        assert detail['buildReceipt'] == config['composition'] and detail['cases'] == 4
        raw = read(detail['receipt'])
        assert raw['status'] == 'PASS' and not raw['errors'] and len(raw['cases']) == 4
        assert all(case['status'] == 'PASS' for case in raw['cases'])
    audit = closure(config['audit'])
    assert len(audit['cases']) == 5 and audit['status'] == 'FAIL'
    assert all(c['status'] == 'PASS' for c in audit['cases'][:4])
    failed = audit['cases'][4]
    assert failed['id'] == 'preserved-generated-probe-syntax-failure-before-measurement'
    assert failed['status'] == 'FAIL' and 'native-ui-backend-v2.ts' in failed['error']
    samples = audit['samples']
    assert sorted(s['dpi'] for s in samples) == [1, 1.5, 2]
    assert len({tuple(s['parent']) for s in samples}) == 3
    assert sum(s['updates'] for s in samples) == 9216
    assert sum(s['warmInputs'] for s in samples) == 360
    # Current probe and observer bytes remain those of the original passing journeys.
    historical = read('artifacts/engine-functional/R16/mixed-workbench-glyph-pressure-dpi-1/run-qUOQt6/result.json')
    for source in ['scripts/engine/r16-mixed-workbench-glyph-probe.mjs', 'scripts/engine/r16-glyph-canvas-observer.mjs']:
        assert sha(source) == historical['hashes'][source], source
    return {'journeyCases': 12, 'updates': 9216, 'unchangedInputs': 360, 'independentParents': 3,
            'samples': samples, 'originalAudit': '4 current PASS / 1 historical complete-source closure FAIL'}


def history():
    path = 'artifacts/engine-functional/R16/mixed-workbench-glyph-pressure-dpi-1/run-ceqGeO/result.json'
    gate = read(path)
    assert gate['status'] == 'FAIL' and not gate['changedInputs']
    for source, expected in gate['artifactHashes'].items():
        assert sha(source) == expected, source
        bindings[str(ROOT / source)] = expected
    root = Path('artifacts/engine-functional/r16-mixed-workbench-glyph-pressure/run-m5J1JK')
    for source, snapshot in [
        ('scripts/engine/check-r16-mixed-workbench-glyph-pressure.ts', 'runner-before-syntax-check.ts'),
        ('scripts/engine/r16-mixed-workbench-glyph-probe.mjs', 'probe-before-syntax-fix.mjs'),
        ('scripts/engine/r16-glyph-canvas-observer.mjs', 'observer-before-explicit-receiver.mjs')]:
        assert sha(root / snapshot) == gate['hashes'][source], source
        bindings[str(ROOT / root / snapshot)] = sha(root / snapshot)
    process = read(root / 'process.json')
    assert process['exit'] != 0 and 'SyntaxError' in process['stderr']
    assert not (ROOT / root / 'result.json').exists() and not (ROOT / root / 'progress.json').exists()
    drift = [p for p, h in gate['hashes'].items() if not (ROOT / p).is_file() or sha(p) != h]
    assert drift
    return {'failure': path, 'status': 'FAIL_PRESERVED', 'measurement': 'NOT_STARTED',
            'historicalSourceDrift': drift, 'scope': 'Original artifacts and failure snapshots verified; no current complete-source claim.'}


check('dependency-binding-only-and-original-assertions', changes)
check('current12cases-three-parents-9216glyph-updates', current)
check('original-syntax-failure-and-artifacts-preserved', history)
bindings[str(Path(__file__).resolve())] = sha(Path(__file__).resolve())
report = {'identity': 'r16-current-workbench-glyph-evidence/1',
          'status': 'SCOPED_CURRENT_EVIDENCE_PASS' if all(c['status'] == 'PASS' for c in cases) else 'FAIL',
          'qualification': 'NOT_RUN', 'scope': 'Chromium DPR glyph behavior only; no physical OS DPI, timing/RSS, endpoint or full R16 acceptance.',
          'cases': cases, 'bindings': bindings}
target = out / 'result.json'
target.write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(json.dumps({'path': str(target), 'status': report['status'], 'cases': cases}, ensure_ascii=False))
sys.exit(0 if report['status'] == 'SCOPED_CURRENT_EVIDENCE_PASS' else 1)
