"""Reuse original raw journey assertions, then compare counter-off/on semantics."""
import ast
import copy
import hashlib
import json
from pathlib import Path
import struct
import sys
import tempfile
import traceback
import zlib

source = Path(sys.argv[1])
base = Path('artifacts/engine-functional/r16-player-ui-observation-window')
out = Path(tempfile.mkdtemp(prefix='evidence-', dir=base))
report = {'identity': 'r16-player-ui-observation-window-evidence/1', 'status': 'FAIL',
          'qualification': 'NOT_RUN', 'cases': [], 'hashes': {}}


def digest(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def same_pair(left, right):
    assert left['ui'] == right['ui'], 'UI_SEMANTICS_DIFFER'
    assert left['decisions'] == right['decisions'], 'INPUT_SEMANTICS_DIFFER'
    assert left['pixels'] == right['pixels'], 'COMPOSED_PIXELS_DIFFER'


try:
    gate = json.loads(source.read_text(encoding='utf8'))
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
    projections, identities, p95s = {}, set(), []
    previous_end_ns = None
    for case in gate['cases']:
        folder = Path(case['destination'])
        measured = json.loads((folder / 'result.json').read_text(encoding='utf8'))
        process = json.loads((folder / 'process.json').read_text(encoding='utf8'))
        assert process['uiObservation'] == ('1' if case['observed'] else None)
        assert process['command'][3].endswith('measure-r16-player-input-latency' + ('-dpi200' if case['dpi'] == 2 else '') + '.py')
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
        assert (ui['work'] is not None) == case['observed']
        assert (ui['glyphWork'] is not None) == case['observed']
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
    report['cases'].append({'id': 'actual-dpi-sequential-owned-parents-and-selected-counters', 'status': 'PASS', 'parents': 12, 'p95s': p95s})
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
    report['status'] = 'PASS'
except Exception:
    report['error'] = traceback.format_exc()
(out / 'result.json').write_text(json.dumps(report, indent=2), encoding='utf8')
print(json.dumps({'status': report['status'], 'cases': len(report['cases']), 'path': str(out / 'result.json')}))
raise SystemExit(report['status'] != 'PASS')
