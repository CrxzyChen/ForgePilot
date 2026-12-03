"""Reconcile unchanged original assertions plus new causal GPU raw evidence."""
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
from r16_gpu_close_audit import audit, corruptions_rejected


def digest(p):
    with Path(p).open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def statements(path):
    return ast.parse(Path(path).read_text(encoding='utf8')).body


def run(nodes, path):
    exec(compile(ast.Module(body=nodes, type_ignores=[]), str(path), 'exec'), globals())


source = Path(sys.argv[1]).resolve()
base = Path('artifacts/engine-functional/r16-player-gpu-close-audit')
base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='record-', dir=base)).resolve()
report = dict(identity='r16-player-gpu-close-evidence/1', status='FAIL', cases=[], qualification='NOT_RUN', formalAdmission=False)
try:
    gate = json.loads(source.read_text(encoding='utf8'))
    selected_dpi = gate.get('dpiSelection', [1, 2])
    assert selected_dpi in [[1, 2], [1, 1.5]]
    if selected_dpi == [1, 1.5]:
        assert gate['supplementalProfile'] == 'docs/testing/R16-PLAYER-GPU-CLOSE-DPI150-v1.json'
        assert gate['missingCurrentDpi'] == [192]
    supplement = None
    preserved_preflights = []
    if len(sys.argv) == 3:
        assert gate['status'] == 'FAIL' and len(gate['cases']) == 12 and len(gate['failures']) == 6
        assert gate['skips'] == gate['changedInputs'] == []
        for case in gate['cases']:
            assert case['status'] == ('PASS' if case['dpi'] == 1 else 'FAIL')
            if case['dpi'] == 2:
                folder = Path(case['destination'])
                process = json.loads((folder/'process.json').read_text(encoding='utf8'))
                assert process['exit'] == 1 and 'assert len(matches) == 1' in process['stderr']
                assert not (folder/'player-launch.json').exists(), 'UNEXPECTED_ACTOR'
                preserved_preflights.append(dict(id=case['id'], process=str(folder/'process.json'), status='FAIL_NO_192DPI_BEFORE_SPAWN'))
        supplement_path = Path(sys.argv[2]).resolve()
        supplement = json.loads(supplement_path.read_text(encoding='utf8'))
        assert Path(supplement['originalMatrix']).resolve() == source
        assert supplement['status'] == 'PASS_SCOPED_COLLECTION' and supplement['failures'] == supplement['skips'] == supplement['changedInputs'] == []
        assert supplement['hardwareBefore'] == supplement['hardwareAfter'] == gate['hardwareAfter']
        assert supplement['nativeBuild'] == gate['nativeBuild']
        # Internal selection only: the original mixed matrix remains FAIL.
        gate['cases'] = [c for c in gate['cases'] if c['dpi'] == 1] + supplement['cases']
        gate['hashes'].update(supplement['hashes'])
        gate['artifactHashes'].update(supplement['artifactHashes'])
        gate['hashes'][str(supplement_path)] = digest(supplement_path)
        selected_dpi = [1, 1.5]
    else:
        assert gate['status'] == 'PASS_SCOPED_COLLECTION' and gate['failures'] == gate['skips'] == gate['changedInputs'] == []
    assert gate['hardwareBefore'] == gate['hardwareAfter']
    assert [(c['dpi'], c['repetition'], c['observed']) for c in gate['cases']] == [(d, r, o) for d in selected_dpi for r in range(3) for o in [False, True]]
    assert all(c['status'] == 'PASS' for c in gate['cases'])
    hashes = {**gate['hashes'], **gate['artifactHashes']}
    for path, expected in hashes.items():
        assert digest(path) == expected, path
    for path in [source, Path(__file__), Path('scripts/engine/r16_gpu_close_audit.py')]:
        hashes[str(path.resolve())] = digest(path)
    report['hashes'] = hashes
    bound = {Path(p).resolve() for p in gate['artifactHashes']}
    # Preserve the full original per-journey loop and all three concluding
    # assertions. Only historical build admission is replaced by the exact
    # current private build and input hash closure checked above.
    original = Path('scripts/engine/check-r16-player-input-latency-evidence.py')
    nodes = statements(original)
    run([n for n in nodes if isinstance(n, ast.FunctionDef) and n.name == 'pixels'], original)
    body = next(n.body for n in nodes if isinstance(n, ast.Try))
    begin = next(i for i, n in enumerate(body) if isinstance(n, ast.Assign) and ast.unparse(n.targets[0]) == '(p95s, maxima, identities, scales)')
    end = next(i for i, n in enumerate(body) if isinstance(n, ast.Assign) and ast.unparse(n.targets[0]) == 'historical_path')
    contract = json.loads(Path('docs/design/R16-MEASUREMENT-CONTRACT.json').read_text(encoding='utf8'))
    original_groups = []
    for dpi in selected_dpi:
        for observed in [False, True]:
            receipt = {'cases':[{'details':{**c, 'qualification':'NOT_RUN'}} for c in gate['cases'] if (c['dpi'], c['observed']) == (dpi, observed)]}
            before = len(report['cases'])
            run(body[begin:end], original)
            original_groups.append(dict(dpi=dpi, observed=observed, assertions=report['cases'][before:]))
    report['cases'] = [dict(id='original-four-groups-input-pixel-audio-retirement', status='PASS', groups=original_groups,
                            source=str(original), originalLines=[body[begin].lineno, body[end-1].end_lineno])]
    # Reuse the unchanged six pair projections, decoded pixels, CPU accounting,
    # sequential parent identities and corruption controls in their entirety.
    pairing = Path('scripts/engine/check-r16-player-frame-observation-window-evidence.py')
    nodes = statements(pairing)
    run([n for n in nodes if isinstance(n, ast.FunctionDef) and n.name in ['same_pair', 'validate_profile']], pairing)
    body = next(n.body for n in nodes if isinstance(n, ast.Try))
    begin = next(i for i, n in enumerate(body) if isinstance(n, ast.Assign) and ast.unparse(n.targets[0]) == 'fields')
    end = next(i for i, n in enumerate(body) if isinstance(n, ast.Assign) and ast.unparse(n.targets[0]) == 'actual_drift')
    paired_assertions = body[begin:end]
    if 1.5 in selected_dpi:
        # Specialize only the observer entry and physical-DPI selection. All
        # original gameplay/CPU/pixel/identity/count/negative assertions remain.
        exact = ast.unparse(ast.Module(body=paired_assertions, type_ignores=[]))
        changes = {
            "process['command'][3] == 'scripts/engine/measure-r16-player-frame-observation.py'": "process['command'][3] == ('scripts/engine/measure-r16-player-gpu-close-dpi150.py' if case['dpi'] == 1.5 else 'scripts/engine/measure-r16-player-frame-observation.py')",
            "('-dpi200' if case['dpi'] == 2 else '')": "('-dpi150' if case['dpi'] == 1.5 else '')",
            "if case['dpi'] == 2:": "if case['dpi'] == 1.5:",
            "selection['verifiedWindowDpi'] == 192": "selection['verifiedWindowDpi'] == 144",
            "for dpi in [1, 2]:": "for dpi in [1, 1.5]:",
        }
        for old, new in changes.items():
            assert exact.count(old) == 1, old
            exact = exact.replace(old, new)
        report['dpiAssertionSpecialization'] = changes
        (out/'executed-pair-assertions.py').write_text(exact+'\n', encoding='utf8')
        paired_assertions = ast.parse(exact).body
    run(paired_assertions, pairing)
    summaries = []
    first_on = None
    for case in gate['cases']:
        raw = json.loads((Path(case['destination'])/'result.json').read_text(encoding='utf8'))
        launch = json.loads((Path(case['destination'])/'player-launch.json').read_text(encoding='utf8'))
        package = json.loads(Path(launch['original'][2]).read_text(encoding='utf8'))
        summary = audit(raw, case['observed'], package['project']['id'])
        assert summary == case['gpuAudit']
        summaries.append(dict(id=case['id'], **summary))
        if first_on is None and case['observed']:
            first_on = (raw, package['project']['id'])
    negatives = corruptions_rejected(*first_on)
    report['cases'].append(dict(id='explicit-raw-gpu-cpu-presentation-association', status='PASS', summaries=summaries))
    report['cases'].append(dict(id='independent-corrupt-gpu-evidence-rejected', status='PASS', controls=negatives))
    report.update(status='PASS_SCOPED_EVIDENCE', actualDpi=[int(d*96) for d in selected_dpi], missingActualDpi=[192] if 1.5 in selected_dpi else [144],
        preservedPreflightFailures=preserved_preflights,
        observationScope='Native main pass and application present-submitted only; no scanout, compositor, Studio GPU, whole performance qualification or resource-retention qualification.',
        failureRetirement='NOT_YET_EXERCISED_BY_THIS_WINDOW_MATRIX', formalProgress='33/48')
except Exception:
    report['error'] = traceback.format_exc()
(out/'record.json').write_text(json.dumps(report, indent=2)+'\n', encoding='utf8')
print(json.dumps(dict(status=report['status'], cases=len(report['cases']), path=str(out/'record.json'))))
sys.exit(report['status'] != 'PASS_SCOPED_EVIDENCE')
