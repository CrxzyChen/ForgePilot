"""Reuse original raw journey assertions, then compare frame-profiling-off/on semantics."""
import ast
import copy
import hashlib
import json
import math
from pathlib import Path
import struct
import sys
import tempfile
import traceback
import zlib

source = Path(sys.argv[1])
base = Path('artifacts/engine-functional/r16-player-frame-observation-window')
out = Path(tempfile.mkdtemp(prefix='evidence-', dir=base))
report = {'identity': 'r16-player-frame-observation-window-evidence/1', 'status': 'FAIL',
          'qualification': 'NOT_RUN', 'cases': [], 'hashes': {}}


def digest(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def same_pair(left, right):
    assert left['ui'] == right['ui'], 'UI_SEMANTICS_DIFFER'
    assert left['decisions'] == right['decisions'], 'INPUT_SEMANTICS_DIFFER'
    assert left['pixels'] == right['pixels'], 'COMPOSED_PIXELS_DIFFER'


def validate_profile(profile, enabled):
    if not enabled:
        assert profile is None, 'DEFAULT_PROFILE_MUST_BE_ABSENT'
        return
    assert profile and profile['version'] == 'player-complete-frame-profile/1'
    assert profile['status'] == 'MEASURED', 'PROFILE_TRUNCATED'
    assert 0 < profile['completedPresentations'] < 3600 and profile['rows']
    assert profile['pendingCallbacks'] == 0 and profile['pendingCpuMs'] == 0, 'PENDING_PROFILE_ON_CLOSE'
    rows, discards, unretained = profile['rows'], profile['discards'], profile['unretainedUnsampled']
    assert profile['completedPresentations'] == len(rows) + unretained['presentations'], 'PRESENTATION_ACCOUNTING'
    assert profile['discardedIntervals'] == len(discards)
    assert profile['observedCallbacks'] == sum(r['hostCallbacks'] for r in rows) + sum(r['observedCallbacks'] for r in discards) + unretained['observedCallbacks']
    assert math.isclose(profile['completedCpuMs'], sum(r['hostCompletePresentationMs'] for r in rows) + unretained['observedCpuMs'], abs_tol=1e-6)
    assert math.isclose(profile['discardedCpuMs'], sum(r['observedCpuMs'] for r in discards), abs_tol=1e-6)
    assert math.isclose(profile['observedCpuMs'], profile['completedCpuMs'] + profile['discardedCpuMs'], abs_tol=1e-6)
    assert all(r['hostCompletePresentationMs'] >= 0 and r['hostCallbacks'] > 0 for r in rows)
    assert all(a['presentation'] < b['presentation'] for a, b in zip(rows, rows[1:]))


try:
    gate = json.loads(source.read_text(encoding='utf8'))
    assert gate['identity'] == 'r16-player-frame-observation-window/2'
    assert gate['status'] == 'PASS' and gate['failures'] == gate['skips'] == gate['changedInputs'] == []
    assert len(gate['cases']) == 12 and all(c['status'] == 'PASS' for c in gate['cases'])
    assert [(c['dpi'], c['repetition'], c['observed']) for c in gate['cases']] == [
        (d, r, o) for d in [1, 2] for r in range(3) for o in [False, True]]
    report['hashes'] = {**gate['hashes'], **gate['artifactHashes']}
    for path, expected in report['hashes'].items():
        assert digest(path) == expected, path
    report['hashes'][str(source)] = digest(source)
    report['hashes'][__file__] = digest(__file__)
    bound = {Path(p).resolve() for p in gate['artifactHashes']}
    original = Path('scripts/engine/check-r16-player-input-latency-evidence.py')
    report['hashes'][str(original)] = digest(original)
    syntax = ast.parse(original.read_text(encoding='utf8'))
    pixel_function = next(n for n in syntax.body if isinstance(n, ast.FunctionDef) and n.name == 'pixels')
    exec(compile(ast.Module(body=[pixel_function], type_ignores=[]), str(original), 'exec'))
    original_try = next(n for n in syntax.body if isinstance(n, ast.Try))
    begin = next(i for i, n in enumerate(original_try.body)
                 if isinstance(n, ast.Assign) and ast.unparse(n.targets[0]) == '(p95s, maxima, identities, scales)')
    end = next(i for i, n in enumerate(original_try.body)
               if isinstance(n, ast.Assign) and ast.unparse(n.targets[0]) == 'historical_path')
    # Execute the original full per-journey loop and its three concluding checks.
    # Source/hash admission is above; historical unrelated failures are not rerun.
    assertions = compile(ast.Module(body=original_try.body[begin:end], type_ignores=[]), str(original), 'exec')
    contract = json.loads(Path('docs/design/R16-MEASUREMENT-CONTRACT.json').read_text(encoding='utf8'))
    groups = []
    for dpi in [1, 2]:
        for observed in [False, True]:
            receipt = {'cases': [{'details': {**c, 'qualification': 'NOT_RUN'}}
                                 for c in gate['cases'] if (c['dpi'], c['observed']) == (dpi, observed)]}
            before = len(report['cases'])
            exec(assertions)
            groups.append({'dpi': dpi, 'observed': observed, 'cases': report['cases'][before:]})
    report['cases'] = [{'id': 'four-groups-original-raw-input-pixel-retirement-assertions', 'status': 'PASS',
                        'originalAudit': str(original), 'originalStatements': [original_try.body[begin].lineno,
                        original_try.body[end - 1].end_lineno], 'groups': groups}]
    fields = ['version', 'document', 'sourceSha256', 'focus', 'viewport', 'dpi', 'retained',
              'accepted', 'consumed', 'activated', 'closed', 'diagnostics']
    projections, identities, p95s, profiles = {}, set(), [], []
    previous_end_ns = None
    for case in gate['cases']:
        folder = Path(case['destination'])
        measured = json.loads((folder / 'result.json').read_text(encoding='utf8'))
        process = json.loads((folder / 'process.json').read_text(encoding='utf8'))
        assert process['uiObservation'] is None
        assert process['profileFrames'] == (3600 if case['observed'] else None)
        assert process['command'][3] == 'scripts/engine/measure-r16-player-frame-observation.py'
        assert process['command'][4].endswith('measure-r16-player-input-latency' + ('-dpi200' if case['dpi'] == 2 else '') + '.py')
        assert process['command'][-1] == ('on' if case['observed'] else 'off')
        launch = json.loads((folder / 'player-launch.json').read_text(encoding='utf8'))
        assert launch['mode'] == process['command'][-1] and launch['helper'] == process['command'][4]
        assert launch['original'] == [process['command'][5], '--package', process['command'][6], '--native-window-input-trace', '--native-audio-cursor-trace']
        assert launch['actual'] == launch['original'] + (['--profile-frames', '3600'] if case['observed'] else [])
        ended = [r for r in measured['trace'] if r['stage'] == 'window-loop-ended']
        assert len(ended) == 1
        profile = ended[0]['details']['completeFrameTimings']
        validate_profile(profile, case['observed'])
        if profile: profiles.append(profile)
        assert (measured['pid'], measured['birthFileTime100ns']) == (case['pid'], case['birth'])
        identities.add((case['pid'], case['birth']))
        birth_ns = (int(case['birth']) - 116444736000000000) * 100
        if previous_end_ns is not None:
            assert birth_ns > previous_end_ns, 'PARENTS_OVERLAP'
        previous_end_ns = max(int(r['clockBridge']['unixAfterNs']) for r in measured['trace'])
        if case['dpi'] == 2:
            selection = measured['monitorSelection']
            assert selection['verifiedWindowDpi'] == 192 and selection['readOnlyDisplayConfiguration']
            x0, y0, x1, y1 = selection['selected']['workPhysical']
            a, b, c, d = selection['initialPanelPhysical']
            assert x0 <= a < c <= x1 and y0 <= b < d <= y1
        ui = measured['close']['close']['nativeUiRetirement']['before']
        assert ui['work'] is None and ui['glyphWork'] is None
        images = [pixels(measured[name]['png'], measured[name]) for name in ['baseline', 'initialPanel', 'finalPanel']]
        for action in measured['actions']:
            images += [pixels(action['acceptedPng'], action['acceptedCapture']),
                       pixels(action['stableCapture']['png'], action['stableCapture'])]
        decisions = [r['details'] for r in measured['trace'] if r['stage'] == 'input-decision']
        projections[(case['dpi'], case['repetition'], case['observed'])] = {
            'ui': {field: ui[field] for field in fields}, 'decisions': decisions, 'pixels': images}
        p95s.append({'id': case['id'], 'p95UpperBoundMs': measured['p95UpperBoundMs']})
    assert len(identities) == 12
    pairs = []
    for dpi in [1, 2]:
        for repetition in range(3):
            a = projections[(dpi, repetition, False)]
            b = projections[(dpi, repetition, True)]
            same_pair(a, b)
            pairs.append({'dpi': dpi, 'repetition': repetition, 'equalRgbImages': len(a['pixels']),
                          'exactDecisionDetails': len(a['decisions']), 'uiFields': fields})
    report['cases'].append({'id': 'six-default-on-pairs-exact-ui-decisions-and-composed-rgb', 'status': 'PASS', 'pairs': pairs})
    report['cases'].append({'id': 'actual-dpi-sequential-owned-parents-and-frame-profiling-selection', 'status': 'PASS', 'parents': 12, 'p95s': p95s})
    negatives = []
    a = projections[(1, 0, False)]
    for field in ['ui', 'decisions', 'pixels']:
        changed = copy.deepcopy(a)
        if field == 'ui':
            changed[field]['focus'] = 'row-001'
        elif field == 'decisions':
            changed[field][0]['receipt']['sequence'] = 99
        else:
            changed[field][0] = bytes([a[field][0][0] ^ 1]) + a[field][0][1:]
        try:
            same_pair(a, changed)
        except AssertionError as error:
            negatives.append({'changed': field, 'rejected': str(error)})
        else:
            raise AssertionError('CORRUPTION_NOT_REJECTED:' + field)
    report['cases'].append({'id': 'independent-ui-input-pixel-corruption-rejected', 'status': 'PASS', 'negatives': negatives})
    assert len(profiles) == 6
    profile_negatives = []
    for label in ['wrong-selection', 'truncated', 'pending', 'count']:
        changed = copy.deepcopy(profiles[0])
        enabled = label != 'wrong-selection'
        if label == 'truncated': changed['status'] = 'TRUNCATED'
        elif label == 'pending': changed['pendingCallbacks'] = 1
        elif label == 'count': changed['completedPresentations'] += 1
        try:
            validate_profile(changed, enabled)
        except AssertionError:
            profile_negatives.append(label)
        else:
            raise AssertionError('PROFILE_CORRUPTION_NOT_REJECTED:' + label)
    report['cases'].append({'id': 'frame-profile-complete-cost-ledger-and-corruption-controls', 'status': 'PASS',
        'completedPresentations': [p['completedPresentations'] for p in profiles], 'negativeControls': profile_negatives,
        'scope': 'Selected profile activation and CPU accounting only; no GPU timestamp readback or cross-arm timing equality.'})
    actual_drift = []
    native_build = Path(gate['nativeBuild'])
    original_fixture = Path('artifacts/engine-functional/R16/player-input-latency/run-eRylwR/result.json')
    allowed = Path('studio/runtime-host/adapters/native-runtime-client.ts').resolve()
    for receipt_path in [original_fixture, native_build]:
        historical = json.loads(receipt_path.read_text(encoding='utf8'))
        for group in ['hashes', 'artifactHashes']:
            for path, expected in historical[group].items():
                current = digest(path)
                if current != expected:
                    assert Path(path).resolve() == allowed, path
                    actual_drift.append((str(receipt_path), group, path, expected, current))
    recorded_drift = [(d['receipt'], d['group'], d['path'], d['recorded'], d['current']) for d in gate['historicalDrift']]
    assert actual_drift == recorded_drift and len(actual_drift) == 2
    initial = Path('artifacts/engine-functional/r16-player-frame-observation-window/initial-failure.json')
    failure = json.loads(initial.read_text(encoding='utf8'));assert failure['status'] == 'FAIL' and failure['windowsLaunched'] == 0
    for path in [initial, initial.parent/'initial-driver.py', initial.parent/'initial-contract.json']:
        report['hashes'][str(path)] = digest(path)
    report['cases'].append({'id': 'native-build-fixture-currency-and-preserved-node-only-preflight-failure', 'status': 'PASS',
        'historicalDrift': gate['historicalDrift'], 'nativeBindingsUnchanged': True, 'oldFullReceiptPromoted': False})
    report['status'] = 'PASS' 
except Exception:
    report['error'] = traceback.format_exc()
(out / 'result.json').write_text(json.dumps(report, indent=2), encoding='utf8')
print(json.dumps({'status': report['status'], 'cases': len(report['cases']), 'path': str(out / 'result.json')}))
raise SystemExit(report['status'] != 'PASS')
