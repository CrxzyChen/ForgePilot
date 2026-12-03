"""Current96DPI coverage; preserve original failures and historical drift."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile
import traceback

ROOT = Path(__file__).resolve().parents[2]
out = Path(tempfile.mkdtemp(prefix='evidence-', dir=ROOT / 'artifacts/engine-functional/r16-current-player100'))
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
manifest = read(config['before'])


def dependency_changes():
    for name, entry in manifest['files'].items():
        assert sha(entry['snapshot']) == entry['sha256'], name
        bindings[entry['snapshot']] = entry['sha256']
        before = Path(entry['snapshot']).read_text(encoding='utf-8')
        if name.endswith('.py'):
            assert sha(name) == entry['sha256'], name
            continue
        if 'input-journey' in name:
            helper = 'scripts/engine/check-r16-mixed-player-input-window.py'
            expected = before.replace('const buildPath = process.argv[2]!;',
                "const buildPath = process.argv[2]!;\nconst windowHelper = process.argv[3] ?? '" + helper + "';")
            expected = expected.replace("  '" + helper + "',", "  windowHelper,\n  '" + helper + "',")
        elif 'glyph-pressure' in name:
            helper = 'scripts/engine/check-r16-mixed-player-glyph-window.py'
            expected = before.replace('const buildPath = process.argv[2]!;',
                "const buildPath = process.argv[2]!;\nconst windowHelper = process.argv[3] ?? '" + helper + "';")
            expected = expected.replace("  '" + helper + "',",
                "  windowHelper,\n  'scripts/engine/check-r16-mixed-player-dpi100-input-window.py',\n  '" + helper + "',")
        else:
            helper = 'scripts/engine/check-r16-mixed-player-scene-failure-audio.py'
            needle = "const buildPath=process.argv[2]!;assert(buildPath,'Pass current Release build receipt');"
            expected = before.replace(needle, needle + "\nconst windowHelper=process.argv[3] ?? '" + helper + "';")
            expected = expected.replace("    '" + helper + "',",
                "    windowHelper,\n    'scripts/engine/check-r16-mixed-player-dpi100-input-window.py',\n    '" + helper + "',")
        expected = expected.replace("resolve('" + helper + "')", 'resolve(windowHelper)')
        assert expected != before and expected == (ROOT / name).read_text(encoding='utf-8'), name
        bindings[str(ROOT / name)] = sha(name)
    return {'runnerChanges': 'Optional observer path and dependency binding only',
            'originalInputHelper': 'Byte-identical; original cases, actions and assertions unchanged.'}


def current():
    build = closure(config['build'])
    assert build['status'] == 'PASS' and not build['changedInputs'] and not build['skips']
    parents, phases = set(), {}
    for family, expected in [('input', 8), ('scenes', 3), ('failedAudio', 2), ('glyph', 2)]:
        gate = closure(config['gates'][family])
        assert gate['status'] == 'PASS' and len(gate['cases']) == expected
        assert not gate['changedInputs'] and not gate['failures'] and not gate['skips']
        count = 0
        for case in gate['cases']:
            raw = read(case['details']['receipt'])
            assert raw['status'] == 'PASS' and raw['dpi'] == 1 and not raw['failures'] and not raw['skips']
            assert all(c['status'] == 'PASS' for c in raw['cases'])
            count += len(raw['cases'])
            parent = (raw['pid'], raw['birthFiletime100ns'])
            assert parent not in parents
            parents.add(parent)
            if family != 'scenes':
                monitor = raw['monitorSelection']
                assert monitor['readOnlyDisplayConfiguration'] and monitor['verifiedWindowDpi'] == 96
                assert monitor['selected']['effectiveDpi'] == [96, 96]
                left, top, right, bottom = monitor['selected']['workPhysical']
                x, y, xx, yy = monitor['initialOuterPhysical']
                assert left <= x < xx <= right and top <= y < yy <= bottom
                assert raw['syntheticInitialFocusSetup'] == [
                    {'message': 134, 'wparam': 1, 'lparam': 0}, {'message': 7, 'wparam': 0, 'lparam': 0}]
        phases[family] = count
    assert phases['input'] == 65 and phases['scenes'] == 24 and phases['failedAudio'] == 2
    outcomes = {}
    for family, path in config['audits'].items():
        audit = closure(path)
        failed = [c for c in audit['cases'] if c['status'] != 'PASS']
        expected = {'input': 'first-capture-and-exact-helper-before-device-proof-retained',
                    'glyph': 'first-failed-audit-and-original-contract-source-preserved'}.get(family)
        assert [c['id'] for c in failed] == ([expected] if expected else [])
        assert audit['status'] == ('FAIL' if expected else 'PASS')
        if failed:
            assert 'Cargo.lock' in failed[0]['error']
        outcomes[family] = {'passed': len(audit['cases']) - len(failed), 'historicalClosureFailures': len(failed)}
    return {'independentWindows': len(parents), 'phases': phases, 'originalAuditVerdicts': outcomes,
            'scope': 'Actual96DPI posted-message and aggregate glyph functional coverage, no physical input, performance or fullP85 acceptance.'}


def current_failures():
    observations = []
    for key in ['failure', 'sceneFailure']:
        gate = read(manifest[key])
        assert gate['status'] == 'FAIL' and not gate['changedInputs']
        for source, expected in gate['artifactHashes'].items():
            assert sha(source) == expected, source
            bindings[str(ROOT / source)] = expected
        for source, expected in gate['hashes'].items():
            normalized = source.replace('\\', '/')
            entry = manifest['files'].get(normalized)
            candidate = entry['snapshot'] if entry and sha(source) != expected else source
            assert sha(candidate) == expected, source
            bindings[str(ROOT / candidate)] = expected
        observations.append({'gate': manifest[key], 'verdict': 'FAIL_PRESERVED'})
    raw = read('artifacts/engine-functional/r16-mixed-player-input-journey/run-QVMGrT/input/result.json')
    failed = raw['cases'][-1]
    assert failed['id'] == 'late-keyup-after-blur-does-not-release-twice'
    assert failed['actual'] == [['game:key', 0.0]] and failed['expected'] == []
    for source in [
        'artifacts/engine-functional/r16-mixed-player-input-journey/run-QVMGrT/wheel-10000/result.json',
        'artifacts/engine-functional/r16-mixed-player-scene-failure-audio/run-crnv64/image-missing/result.json']:
        value = read(source)
        assert value['status'] == 'FAIL' and any('occluded' in f for f in value['failures'])
    return {'observations': observations,
            'correction': 'Owned96DPI placement and explicit initial synthetic active/focus precondition. All original assertions retained.',
            'limits': 'First failure did not record internal winit focus flags or occluder identity; cannot prove sole cause or duplicate committed release. No product code changed.'}


def historical():
    rows = []
    for path in config['historical']:
        gate = read(path)
        for source, expected in gate['artifactHashes'].items():
            assert sha(source) == expected, source
            bindings[str(ROOT / source)] = expected
        drift = [p for p, h in gate['hashes'].items() if not (ROOT / p).is_file() or sha(p) != h]
        assert drift
        rows.append({'gate': path, 'recordedStatus': gate['status'], 'historicalSourceDrift': drift})
    return {'rows': rows, 'scope': 'Historical artifacts verified, complete historical source closure remains unavailable.'}


check('three-runner-dependency-edits-and-original-helper-preserved', dependency_changes)
check('current96DPI-input-scenes-failures-and-glyph-evidence', current)
check('initial-current-focus-and-occlusion-failures-preserved', current_failures)
check('historical-artifacts-and-source-drift-explicit', historical)
bindings[str(Path(__file__).resolve())] = sha(Path(__file__).resolve())
report = {'identity': 'r16-current-player100-evidence/1',
          'status': 'SCOPED_CURRENT_EVIDENCE_PASS' if all(c['status'] == 'PASS' for c in cases) else 'FAIL',
          'qualification': 'NOT_RUN', 'cases': cases, 'bindings': bindings}
target = out / 'result.json'
target.write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(json.dumps({'path': str(target), 'status': report['status'], 'cases': cases}, ensure_ascii=False))
sys.exit(0 if report['status'] == 'SCOPED_CURRENT_EVIDENCE_PASS' else 1)
