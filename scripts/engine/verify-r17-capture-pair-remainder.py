"""Independently verify six resumed sessions; never fabricate a whole driver."""
import ast
import hashlib
import json
import sys
import tempfile
import traceback
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def ref(path):
    return {'path': str(Path(path).resolve()), 'sha256': sha(path)}


def main():
    path, exit_path = [Path(p).resolve() for p in sys.argv[1:3]]
    matrix = read(path)
    assert matrix['status'] == 'COLLECTED_CAPTURE_PAIR_REMAINDER_REQUIRES_REVIEW'
    assert matrix['mode'] == 'FULL_PER_SLOT_PAIR' and matrix['changedInputs'] == []
    assert matrix['qualification'] == 'NOT_RUN' and matrix['formalAdmission'] is False
    recovery = matrix['recovery']
    for key in ['policy', 'reuseContract', 'prefix', 'originalMatrix', 'interruption', 'originalActor', 'admission']:
        assert ref(recovery[key]['path']) == recovery[key]
    policy, reuse, prefix = [read(recovery[k]['path']) for k in ['policy', 'reuseContract', 'prefix']]
    assert prefix['status'] == 'SCOPED_COMPLETED_PREFIX_VERIFIED_FULL_COLLECTION_INCOMPLETE'
    assert matrix['hardware']['id'] == recovery['hardware']['id'] == read(recovery['originalMatrix']['path'])['hardware']['id']
    assert [c['id'] for c in matrix['cells']] == policy['schedule']
    assert len(matrix['cells']) == 6 and all(c['repetition'] == 3 for c in matrix['cells'])
    driver = read(exit_path)
    assert driver['exitCode'] == 0 and driver['signal'] is None
    assert Path(driver['command'][1]).resolve() == (ROOT / policy['actor']).resolve()
    assert driver['command'][2] == 'remaining'
    assert Path(driver['command'][3]).resolve() == Path(matrix['prerequisite']['productRevision']['path']).resolve()
    assert Path(driver['command'][4]).resolve() == Path(matrix['prerequisite']['pilot']['path']).resolve()
    assert Path(driver['command'][5]).resolve() == Path(recovery['prefix']['path']).resolve()
    assert exit_path.name.endswith('-exit.json')
    record_path = exit_path.with_name(exit_path.name.replace('-exit.json', '-driver.json'))
    stdout_path = exit_path.with_name(exit_path.name.replace('-exit.json', '-stdout.txt'))
    assert all(driver[k] == v for k, v in read(record_path).items())
    output = [json.loads(line) for line in stdout_path.read_text(encoding='utf8').splitlines()]
    assert Path(output[-1]['matrix']).resolve() == path
    assert output[-1]['status'] == matrix['status']
    assert [row['id'] for row in output if 'id' in row] == policy['schedule']
    verifier_path = ROOT / reuse['originalVerifier']['path']
    assert sha(verifier_path) == reuse['originalVerifier']['sha256']
    tree = ast.parse(verifier_path.read_text(encoding='utf8'), filename=str(verifier_path))
    cell_loop = next(n for n in tree.body if isinstance(n, ast.For)
                     and ast.unparse(n.target) == 'cell' and ast.unparse(n.iter) == "matrix['cells']")
    # Keep the original artifact-index checks and every cell assertion. Only the
    # completed18-session status, expected count and schedule are replaced above.
    nodes = [n for n in tree.body if n.lineno < 25 or (27 <= n.lineno < cell_loop.lineno and n.lineno not in {29, 105, 111})]
    scope = {'__file__': str(verifier_path), '__name__': 'r17_remainder', 'path': path, 'matrix': matrix, 'expected_cells': 6}
    out = Path(tempfile.mkdtemp(prefix='remaining-verified-', dir=path.parent.parent))
    report_path = out / 'verification.json'
    inputs = [ref(path), ref(exit_path), ref(record_path), ref(stdout_path), ref(verifier_path), ref(__file__)]
    report = {'identity': 'r17-capture-pair-remainder-verification/1', 'status': 'RUNNING',
              'inputs': inputs, 'recovery': recovery, 'qualification': 'NOT_RUN', 'formalAdmission': False}
    def save():
        report_path.write_text(json.dumps(report, indent=2) + '\n', encoding='utf8')
    save()
    print(json.dumps({'output': str(report_path)}), flush=True)
    try:
        exec(compile(ast.Module(body=nodes, type_ignores=[]), str(verifier_path), 'exec'), scope)
        code = compile(ast.Module(body=cell_loop.body, type_ignores=[]), str(verifier_path), 'exec')
        for cell in matrix['cells']:
            scope['cell'] = cell
            exec(code, scope)
            report['coverage'] = scope['coverage']
            save()
            print(json.dumps({'verifiedCell': cell['id'], 'coverage': scope['coverage']}), flush=True)
        coverage = scope['coverage']
        assert coverage['cells'] == 6
        assert coverage['forward'] == coverage['verifiedUndos'] == 5184
        assert coverage['actions'] == 36288 and coverage['measuredGroups'] == 336
        assert coverage['pilotGroups'] == coverage['requiredSkips'] == 0
        assert coverage['fullCaptureCells'] == coverage['commonOnlyCells'] == 3
        pair_loop = next(n for n in tree.body if isinstance(n, ast.For) and ast.unparse(n.target) == 'repetition')
        scope.update(source_pairs=[], repetition=3)
        exec(compile(ast.Module(body=pair_loop.body, type_ignores=[]), str(verifier_path), 'exec'), scope)
        descriptive = [n for n in tree.body if 435 <= n.lineno <= 443]
        assert len(descriptive) == 3
        exec(compile(ast.Module(body=descriptive, type_ignores=[]), str(verifier_path), 'exec'), scope)
        assert len(scope['source_pairs']) == 3 and len(scope['distributions']) == 672
        assert len(scope['paired']) == 1056
        for p, expected in matrix['bindings'].items():
            assert sha(p) == expected, p
        assert all(ref(r['path']) == r for r in inputs)
        report.update(status='SCOPED_REMAINING_SIX_SESSIONS_VERIFIED', matrix=ref(path), driverExit=ref(exit_path),
                      coverage=coverage, cells=scope['reports'], sourcePairs=scope['source_pairs'],
                      distributions=scope['distributions'], handlerGroups=scope['handler_groups'],
                      pairedDescriptiveMetrics=scope['paired'], aboveReferenceP95=scope['findings'],
                      originalCellLoopAstSha256=hashlib.sha256(ast.dump(cell_loop, include_attributes=False).encode()).hexdigest(),
                      limits='Six new sessions only. The original interrupted driver is not a successful driver. Independent prefix verification and a complete18-session cross-run assembly remain required; no formal or universal performance claim.')
        save()
        print(json.dumps({'verification': ref(report_path), 'coverage': coverage}), flush=True)
    except BaseException:
        report.update(status='FAIL', error=traceback.format_exc())
        save()
        raise


if __name__ == '__main__':
    main()
