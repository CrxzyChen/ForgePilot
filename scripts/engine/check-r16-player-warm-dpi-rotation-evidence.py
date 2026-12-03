"""Audit actual warm DPI RGB/identity and retain the original input assertions."""
import ast
import hashlib
import json
from pathlib import Path
import struct
import sys
import tempfile
import traceback
import zlib

source = Path(sys.argv[1])
out = Path(tempfile.mkdtemp(prefix='evidence-', dir='artifacts/engine-functional/r16-player-warm-dpi-rotation'))
report = {'identity': 'r16-player-warm-dpi-rotation-evidence/1', 'status': 'FAIL',
          'qualification': 'NOT_RUN', 'cases': [], 'hashes': {}}
digest = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()


def row_pixels(panel, sample, dpi):
    width = sample['width']
    x, y, w, h = [round(v*dpi) for v in [16, 64, 128, 24]]
    return b''.join(panel[((y+i)*width+x)*3:((y+i)*width+x+w)*3] for i in range(h))


try:
    gate = json.loads(source.read_text(encoding='utf8'))
    assert gate['status'] == 'PASS' and gate['failures'] == gate['skips'] == gate['changedInputs'] == []
    assert len(gate['cases']) == 3 and all(c['status'] == 'PASS' for c in gate['cases'])
    report['hashes'] = {**gate['hashes'], **gate['artifactHashes']}
    for p, h in report['hashes'].items():
        assert digest(p) == h, p
    report['hashes'][str(source)] = digest(source)
    report['hashes'][__file__] = digest(__file__)
    bound = {Path(p).resolve() for p in gate['artifactHashes']}
    original = Path('scripts/engine/check-r16-player-input-latency-evidence.py')
    report['hashes'][str(original)] = digest(original)
    syntax = ast.parse(original.read_text(encoding='utf8'))
    pixel_function = next(n for n in syntax.body if isinstance(n, ast.FunctionDef) and n.name == 'pixels')
    exec(compile(ast.Module(body=[pixel_function], type_ignores=[]), str(original), 'exec'))
    comparisons = 0
    previous_end_ns = None
    for case in gate['cases']:
        folder = Path(case['destination'])
        r = json.loads((folder / 'result.json').read_text(encoding='utf8'))
        assert r['pid'] == case['pid'] and r['birthFileTime100ns'] == case['birth']
        birth_ns = (int(case['birth']) - 116444736000000000) * 100
        if previous_end_ns is not None:
            assert birth_ns > previous_end_ns
        previous_end_ns = max(int(v['clockBridge']['unixAfterNs']) for v in r['trace'])
        assert len(r['rotations']) == 4
        identities = set()
        previous_sample_end = int(r['initialPanel']['completedNs'])
        for index, rotation in enumerate(r['rotations']):
            before = rotation['before']
            source_dpi, target_dpi = ([96, 192] if index % 2 == 0 else [192, 96])
            assert (rotation['beforeActionIndex'], rotation['sourceDpi'], rotation['targetDpi']) == (index*5, source_dpi, target_dpi)
            assert int(before['startedNs']) > previous_sample_end
            prior = pixels(before['png'], before)
            assert [v['dpi'] for v in rotation['moves']] == [target_dpi, source_dpi, target_dpi]
            images = []
            for move in rotation['moves']:
                dpi = move['dpi'] / 96
                assert move['tickAfter'] > move['tickBefore'] >= 120
                assert move['clientPhysical'] == [round(1280*dpi), round(720*dpi)]
                identities.add((move['pid'], move['birth'], move['hwnd']))
                assert move['pid'] == r['pid'] and move['birth'] == r['birthFileTime100ns']
                assert move['monitor'] in r['monitors'] and move['monitor']['effectiveDpi'] == [move['dpi']]*2
                x, y = move['clientOriginPhysical']
                a, b, c, d = move['monitor']['workPhysical']
                assert a <= x+40*dpi < x+680*dpi <= c and b <= y+40*dpi < y+620*dpi <= d
                sample = move['capture']
                assert [sample['width'], sample['height']] == [round(640*dpi), round(580*dpi)]
                assert sample['areaLogical'] == [40, 40, 640, 580]
                images.append(pixels(sample['png'], sample))
                stable = move['stableCapture']
                assert sample['sha256'] == stable['sha256']
                assert int(sample['completedNs']) < int(stable['startedNs']) <= int(stable['completedNs'])
            assert prior == images[1] and images[0] == images[2]
            comparisons += 2
            previous_sample_end = int(rotation['moves'][-1]['stableCapture']['completedNs'])
        assert len(identities) == 1
    report['cases'].append({'id': '36-actual-DPI-moves-owned-identities-panel-visibility-and24-roundtrip-RGB-equalities', 'status': 'PASS', 'comparisons': comparisons})

    original_try = next(n for n in syntax.body if isinstance(n, ast.Try))
    begin = next(i for i, n in enumerate(original_try.body) if isinstance(n, ast.Assign) and ast.unparse(n.targets[0]) == '(p95s, maxima, identities, scales)')
    end = next(i for i, n in enumerate(original_try.body) if isinstance(n, ast.Assign) and ast.unparse(n.targets[0]) == 'historical_path')
    statements = original_try.body[begin:end]
    action_loop = next(n for statement in statements for n in ast.walk(statement)
                       if isinstance(n, ast.For) and ast.unparse(n.target) == '(index, action)')
    # Existing raw input/commit/pixel/audio/retirement assertions are unchanged.
    # Add only the per-action scale and new-DPI pre-action baseline from the saved
    # panel crop; the original previous-RGB hash check independently verifies it.
    insertion = """dpi = action['dpi']
assert dpi == ([2]*5+[1]*5+[2]*5+[1]*5)[index]
if index in [0,5,10,15]:
    move = measured['rotations'][index//5]['moves'][-1]
    sample = move['capture']
    baseline = row_pixels(pixels(sample['png'], sample), sample, dpi)
    previous_end = int(move['stableCapture']['completedNs'])
"""
    action_loop.body = ast.parse(insertion).body + action_loop.body
    adapted = ast.fix_missing_locations(ast.Module(body=statements, type_ignores=[]))
    contract = json.loads(Path('docs/design/R16-MEASUREMENT-CONTRACT.json').read_text(encoding='utf8'))
    receipt = {'cases': [{'details': {**case, 'repetition': i, 'dpi': 1, 'actions': 20, 'qualification': 'NOT_RUN'}} for i, case in enumerate(gate['cases'])]}
    exec(compile(adapted, str(original) + ':warm-scale-context-only', 'exec'))
    report['originalAssertionReuse'] = {'source': str(original), 'lines': [original_try.body[begin].lineno, original_try.body[end-1].end_lineno], 'insertedContext': insertion, 'removedAssertions': 0}

    cold_path = Path('artifacts/engine-functional/r16-player-ui-observation-window/run-743nvfu_/result.json')
    cold = json.loads(cold_path.read_text(encoding='utf8'))
    assert cold['status'] == 'PASS'
    report['hashes'][str(cold_path)] = digest(cold_path)
    cold_panels = {}
    for c in cold['cases']:
        if c['repetition'] == 0 and not c['observed']:
            p = Path(c['destination']) / 'result.json'
            assert digest(p) == cold['artifactHashes'][str(p)]
            value = json.loads(p.read_text(encoding='utf8'))['initialPanel']
            assert digest(value['png']) == cold['artifactHashes'][value['png']]
            report['hashes'][str(p)] = digest(p)
            report['hashes'][value['png']] = digest(value['png'])
            cold_panels[c['dpi']] = pixels(value['png'], value)
    for case in gate['cases']:
        r = json.loads((Path(case['destination']) / 'result.json').read_text(encoding='utf8'))
        first = r['rotations'][0]
        assert pixels(first['before']['png'], first['before']) == cold_panels[1]
        m = first['moves'][0]['capture']
        assert pixels(m['png'], m) == cold_panels[2]
    report['cases'].append({'id': 'six-warm-panels-match-independent-cold96-and192DPI-setup-panels', 'status': 'PASS'})
    report['status'] = 'PASS'
except Exception:
    report['error'] = traceback.format_exc()
(out / 'result.json').write_text(json.dumps(report, indent=2), encoding='utf8')
print(json.dumps({'status': report['status'], 'cases': len(report['cases']), 'path': str(out / 'result.json')}))
raise SystemExit(report['status'] != 'PASS')
