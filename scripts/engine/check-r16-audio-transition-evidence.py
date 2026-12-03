"""Bind missing baseline, unchanged parent measurement and actual deadline cases."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile
import traceback

paths = list(map(Path, sys.argv[1:4]))
assert len(paths) == 3, 'Pass baseline, numerical-math and actual-transition reports'
base = Path('artifacts/engine-functional/r16-audio-transition-evidence')
base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
report = {'identity': 'r16-audio-transition-evidence/1', 'status': 'FAIL', 'qualification': 'NOT_RUN',
          'scope': 'Current Player endpoint deadline evidence only; formal round acceptance unchanged.',
          'cases': [], 'hashes': {}}
try:
    reports = [json.loads(p.read_text(encoding='utf-8')) for p in paths]
    for path, value in zip(paths, reports):
        report['hashes'][str(path)] = hashlib.sha256(path.read_bytes()).hexdigest()
        for p, expected in value['hashes'].items():
            actual = hashlib.sha256(Path(p).read_bytes()).hexdigest()
            assert actual == expected, 'CHANGED_INPUT: ' + p
            assert p not in report['hashes'] or report['hashes'][p] == actual
            report['hashes'][p] = actual
    baseline, math, actual = reports
    def recorded_hash(value, path):
        matches = [h for p, h in value['hashes'].items() if Path(p).resolve() == Path(path).resolve()]
        assert matches and len(set(matches)) == 1, 'MISSING_OR_CONFLICTING_PATH_IDENTITY: ' + path
        return matches[0]
    assert baseline['status'] == 'FAIL' and len(baseline['cases']) == 2
    assert baseline['cases'][1]['reason'] == 'STABLE_WINDOWS_DO_NOT_PROVE_TRANSITION_DEADLINE'
    assert baseline['baseline'] == 'EXPECTED_MISSING_EVIDENCE_REPRODUCED'
    report['cases'].append({'id': 'immutable-missing-evidence-baseline', 'status': 'PASS', 'baselinePassed': 1, 'baselineFailed': 1})
    assert math['status'] == 'PASS' and len(math['cases']) == 13
    assert all(c['status'] == 'PASS' for c in math['cases'])
    ids = {c['id'] for c in math['cases']}
    assert {'delayed230ms-cannot-pass200ms-proof', 'valid195ms-response-remains-conservatively-unproven',
            'clock-crosses-deadline', 'quarter-second-interface-remains-strict'} <= ids
    report['cases'].append({'id': 'offline-numerical-and-conservative-negatives', 'status': 'PASS', 'cases': 13})
    assert actual['identity'] == 'r16-player-audio-transition/1' and actual['status'] == 'PASS'
    assert not actual['failures'] and len(actual['cases']) == 11
    assert all(c['status'] == 'PASS' for c in actual['cases'])
    ticks = [120, 180, 240, 300, 360, 420, 480, 510, 600, 660]
    assert [w['actionTick'] for w in actual['windows']] == ticks
    assert {c['id'] for c in actual['cases']} == {'current-stable-capture-and-missing-baseline-integrity'} | {'action-' + str(t) for t in ticks}
    bounds = [w['observedEndpointTargetUpperBoundMs'] for w in actual['windows']]
    assert all(0 < x <= 200 for x in bounds)
    assert all(w['committedTick'] == w['actionTick'] + 1 for w in actual['windows'])
    assert all(w['signal']['frames'] == round(w['signal']['sampleRate'] * .020) for w in actual['windows'])
    report['cases'].append({'id': 'actual-ten-fixed-complete-windows', 'status': 'PASS',
                            'upperBoundMsRange': [min(bounds), max(bounds)]})
    for p in ['scripts/engine/audio2_signal_measurement.py', 'scripts/engine/audio2_transition_measurement.py',
              'docs/testing/R16-AUDIO-TRANSITION-BOUND.json']:
        assert recorded_hash(math, p) == recorded_hash(actual, p)
    assert recorded_hash(baseline, 'docs/testing/R16-AUDIO-TRANSITION-BOUND.json') == recorded_hash(actual, 'docs/testing/R16-AUDIO-TRANSITION-BOUND.json')
    report['cases'].append({'id': 'frozen-method-and-parent-helper-identity', 'status': 'PASS'})
    assert all(r['qualification'] == 'NOT_RUN' for r in reports)
    assert {'every audible dropout', 'Studio commit-to-endpoint', 'Release performance', 'distinct endpoint switching'} <= set(actual['unmeasured'])
    report['cases'].append({'id': 'scope-and-unmeasured-qualification-preserved', 'status': 'PASS'})
    report['hashes'][__file__] = hashlib.sha256(Path(__file__).read_bytes()).hexdigest()
    report['status'] = 'PASS'
except Exception:
    report['error'] = traceback.format_exc()
(out / 'result.json').write_text(json.dumps(report, indent=2), encoding='utf-8')
print(json.dumps({'status': report['status'], 'cases': len(report['cases']), 'path': str(out / 'result.json')}))
sys.exit(0 if report['status'] == 'PASS' else 1)
