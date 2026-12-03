"""Combine the current 16 + 2 cells only after both independent verifiers finish.

This preserves the raw batches and reports scoped measurements, not round admission.
Run after collection; provenance and artifact hashing must not overlap measurement.
"""
import ast
import hashlib
import json
import math
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
FIELDS = ('repetition', 'preset', 'captureMode')
KINDS = ('propose', 'metadata', 'metadata-confirm', 'file', 'file-confirm', 'approve', 'undo')
EXACT_PAIR = 'EXACT_SOURCE_AND_OPERATION_EQUIVALENCE'


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8'))


def ref(path):
    path = Path(path).resolve()
    with path.open('rb') as stream:
        digest = hashlib.file_digest(stream, 'sha256').hexdigest()
    return dict(path=str(path), sha256=digest)


def bound(value):
    assert ref(value['path']) == value, value['path']


def cell_key(cell):
    return tuple(cell[k] for k in FIELDS)


def require_terminal(matrix, identity):
    assert matrix['identity'] == identity
    assert matrix['mode'] == 'FULL_PER_SLOT_PAIR'
    assert matrix['status'] == 'COLLECTED_PREVIEW_CLEANUP_REPLAY_REQUIRES_REVIEW'
    assert matrix['changedInputs'] == []
    assert matrix['qualification'] == 'NOT_RUN' and matrix['formalAdmission'] is False


def validate_epoch(a, b):
    assert a['profile'] == b['profile']
    assert a['prepared']['sha256'] == b['prepared']['sha256']
    assert a['hardware'] == b['hardware'] and a['versions'] == b['versions']
    shared = a['bindings'].keys() & b['bindings'].keys()
    assert shared and all(a['bindings'][p] == b['bindings'][p] for p in shared)
    return shared


def validate_report(report, expected):
    assert report['identity'] == 'r17-preview-cleanup-replay-verification/1'
    assert report['status'] == 'SCOPED_PREVIEW_CLEANUP_REPLAY_VERIFIED'
    assert report['qualification'] == 'NOT_RUN' and report['formalAdmission'] is False
    assert report.get('sourcePairs', report.get('sourcePair')) == EXACT_PAIR
    assert [cell_key(c) for c in report['cells']] == expected
    n = len(expected)
    coverage = report['coverage']
    for k, value in dict(cells=n, forward=n * 864, verifiedUndos=n * 864,
                         actions=n * 6048, measuredGroups=n * 56, pilotGroups=0,
                         requiredSkips=0, commonOnlyCells=n // 2, fullCaptureCells=n // 2,
                         unchangedConsoleUndos=n * 664).items():
        assert coverage[k] == value, (k, coverage[k], value)
    expected_groups = {c + (phase, slot, kind) for c in expected
                       for phase in ('warm', 'measured') for slot in range(8) for kind in KINDS}
    groups = report['distributions']
    keys = [cell_key(d) + (d['phase'], d['slot'], d['kind']) for d in groups]
    assert len(keys) == len(set(keys)) and set(keys) == expected_groups
    for d in groups:
        metrics = {'settledMs', 'firstAnimationFrameMs', 'secondAnimationFrameMs'}
        if d['kind'] == 'undo':
            metrics.add('actualReplyMs')
        assert set(d['metrics']) == metrics
        count = 8 if d['phase'] == 'warm' else 100
        assert d['cycleStratumCounts'] == ([3, 3, 2] if count == 8 else [34, 33, 33])
        for metric in d['metrics'].values():
            assert metric['n'] == count
            assert all(math.isfinite(metric[k]) for k in ('p50', 'p95', 'max'))
            assert 0 <= metric['p50'] <= metric['p95'] <= metric['max']
            assert isinstance(metric['aboveReference'], int) and 0 <= metric['aboveReference'] <= count


def validate_inventory(declared, observed, matrix_path):
    matrix_path = Path(matrix_path).resolve()
    root = matrix_path.parent
    expected = [Path(p).resolve() for p in declared]
    actual = [Path(p).resolve() for p in observed]
    assert len(expected) == len(set(expected)), 'Duplicate artifact path aliases'
    assert len(actual) == len(set(actual)), 'Duplicate observed artifact path aliases'
    assert all(p.is_relative_to(root) and p != matrix_path for p in expected + actual)
    assert set(expected) == set(actual), 'Missing or unlisted artifacts'


def main():
    full_path, mixed_path = [Path(p).resolve() for p in sys.argv[1:3]]
    full, mixed = read(full_path), read(mixed_path)
    matrices = [read(r['matrix']['path']) for r in (full, mixed)]
    # Reject partial/failed/pilot batches before expensive reads or writing output.
    for matrix, identity in zip(matrices, ('r17-current-capture-qualification/1',
                                         'r17-current-mixed-capture-remainder/1')):
        require_terminal(matrix, identity)
    a, b = matrices
    shared = validate_epoch(a, b)
    bound(a['profile'])
    profile = read(a['profile']['path'])
    assert profile['identity'] == 'r17-workbench-capture-cost-pair/3'
    assert profile['presets'] == ['2d', '3d', 'mixed'] and profile['repetitions'] == [1, 2, 3]
    assert profile['modes'] == ['common', 'full']
    assert profile['warmCycles'] == 8 and profile['measuredCycles'] == 100
    assert profile['referenceTargetMs'] == 1000
    order = [(r, p, mode) for r in profile['repetitions'] for p in profile['presets']
             for mode in (list(reversed(profile['modes'])) if r == 2 else profile['modes'])]
    validate_report(full, order[:16])
    validate_report(mixed, order[16:])
    assert full['originalVerifier'] == mixed['originalVerifier']
    bound(full['originalVerifier'])
    tree = ast.parse(Path(full['originalVerifier']['path']).read_text(encoding='utf-8'))
    loop = next(n for n in tree.body if isinstance(n, ast.For)
                and ast.unparse(n.target) == 'cell' and ast.unparse(n.iter) == "matrix['cells']")
    digest = hashlib.sha256(ast.dump(loop, include_attributes=False).encode()).hexdigest()
    assert full['originalCellLoopAstSha256'] == mixed['originalCellLoopAstSha256'] == digest
    all_bindings = {}
    for report, matrix in zip((full, mixed), matrices):
        for key in ('matrix', 'prepared', 'policy', 'verifier', 'driverExit', 'driverRecord', 'driverStdout'):
            bound(report[key])
        for key in ('prepared', 'policy'):
            assert report[key] == matrix[key]
        policy = read(matrix['policy']['path'])
        assert policy['prepared'] == matrix['prepared'] and policy['originalProfile'] == matrix['profile']
        assert policy['schedule'] == [{k: c[k] for k in ('preset', 'repetition', 'captureMode')}
                                      for c in matrix['cells']]
        method_path = Path(matrix['prepared']['path']).with_name('method.json')
        method = read(method_path)
        assert matrix['bindings'][str(method_path)] == ref(method_path)['sha256']
        assert method['verifier'] == report['verifier']
        assert method['actorBusinessLoopByteIdentical'] is True
        assert method['originalIndependentCellLoopUnchanged'] is True
        pilot = read(matrix['pilot']['path'])
        bound(matrix['pilot'])
        assert pilot['status'] == 'SCOPED_PREVIEW_CLEANUP_PILOT_VERIFIED'
        assert pilot['prepared'] == matrix['prepared'] and pilot['policy'] == matrix['policy']
        batch_only = {str(method_path)} | {method[k]['path'] for k in ('preparer', 'actor', 'verifier')}
        batch_only |= {matrix[k]['path'] for k in ('policy', 'prepared', 'pilot')}
        batch_only |= {pilot[k]['path'] for k in ('matrix', 'driverExit')}
        assert matrix['bindings'].keys() - shared == batch_only
        driver = read(report['driverExit']['path'])
        assert driver['exitCode'] == 0 and driver['signal'] is None
        assert Path(driver['command'][1]).resolve() == Path(method['actor']['path']).resolve()
        assert [c['result'] for c in report['cells']] == [
            dict(path=c['result'], sha256=c['sha256']) for c in matrix['cells']]
        assert all(c['status'] == 'PASS' for c in matrix['cells'])
        validate_inventory(matrix['artifacts'],
                           [p for p in Path(report['matrix']['path']).parent.rglob('*')
                            if p.is_file() and p.resolve() != Path(report['matrix']['path']).resolve()],
                           report['matrix']['path'])
        for collection in (matrix['bindings'], matrix['artifacts']):
            for path, digest in collection.items():
                assert path not in all_bindings or all_bindings[path] == digest, path
                all_bindings[path] = digest
    # Revalidate both raw evidence sets without repeating the GUI workload.
    for path, digest in all_bindings.items():
        assert ref(path)['sha256'] == digest, path
    cells = full['cells'] + mixed['cells']
    assert len({c['result']['path'] for c in cells}) == 18
    groups = full['distributions'] + mixed['distributions']
    pairs = []
    index = {cell_key(d) + (d['phase'], d['slot'], d['kind']): d for d in groups}
    for c in groups:
        if c['captureMode'] != 'common':
            continue
        f = index[(c['repetition'], c['preset'], 'full', c['phase'], c['slot'], c['kind'])]
        assert c['exactPaths'] == f['exactPaths'] and c['cycleStratumCounts'] == f['cycleStratumCounts']
        for endpoint, metric in c['metrics'].items():
            observed = f['metrics'][endpoint]
            pairs.append({k: c[k] for k in ('preset', 'repetition', 'phase', 'slot', 'kind')} |
                         dict(endpoint=endpoint, common=metric, full=observed,
                              p95Difference=observed['p95'] - metric['p95']))
    findings = [{k: d[k] for k in (*FIELDS, 'slot', 'kind')} | dict(endpoint=e, **m)
                for d in groups if d['phase'] == 'measured' for e, m in d['metrics'].items()
                if m['p95'] > profile['referenceTargetMs']]
    coverage = {k: full['coverage'][k] + mixed['coverage'][k] for k in full['coverage']}
    assert coverage['cells'] == 18 and coverage['forward'] == coverage['verifiedUndos'] == 15552
    assert coverage['actions'] == 108864 and coverage['measuredGroups'] == 1008
    assert len(pairs) == 3168 and sum(p['phase'] == 'measured' for p in pairs) == 1584
    out = Path(tempfile.mkdtemp(prefix='assembled-', dir=full_path.parent.parent))
    target = out / 'verification.json'
    result = dict(identity='r17-current-capture-assembly/1', status='SCOPED_CURRENT_18_CELLS_VERIFIED',
                  assembler=ref(__file__), current16=ref(full_path), retained2=ref(mixed_path),
                  profile=a['profile'], prepared=a['prepared'], hardware=a['hardware'], versions=a['versions'],
                  rawMatrices=[r['matrix'] for r in (full, mixed)],
                  driverExits=[r['driverExit'] for r in (full, mixed)], wholeDriverExit=None,
                  checkedBindings=len(all_bindings), sharedBindings=len(shared),
                  originalCellLoopAstSha256=full['originalCellLoopAstSha256'], coverage=coverage,
                  cells=cells, distributions=groups, pairedDescriptiveMetrics=pairs,
                  handlerGroups=full['handlerGroups'] + mixed['handlerGroups'], aboveReferenceP95=findings,
                  referenceTimingStatus='WITHIN_REFERENCE' if not findings else 'ABOVE_REFERENCE',
                  qualification='NOT_RUN', formalAdmission=False,
                  limits=['Two separately completed batches on the same source/build and machine, not one uninterrupted run.',
                          'All original slots, repetitions and failed historical batches are retained; no favorable selection.',
                          'Common instrumentation remains present. Pair differences are descriptive and are not subtracted.',
                          'Physical input/compositor, memory, GPU and whole-round dependencies remain separate.'])
    target.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps(dict(verification=ref(target), coverage=coverage, aboveReferenceP95=len(findings))))


if __name__ == '__main__':
    main()
