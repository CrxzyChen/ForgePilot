"""Check the targeted repair replay with the unchanged original cell assertions."""
import ast
import hashlib
import json
import sys
import tempfile
import traceback
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def read(path):
    return json.loads(Path(path).read_text(encoding='utf8'))


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def ref(path):
    return {'path': str(Path(path).resolve()), 'sha256': sha(path)}


def bound(value):
    assert ref(value['path']) == value, value['path']


def main():
    path, exit_path = [Path(p).resolve() for p in sys.argv[1:3]]
    matrix = read(path)
    assert matrix['identity'] == 'r17-preview-cleanup-replay/1'
    assert matrix['mode'] in ['PILOT', 'FULL_PER_SLOT_PAIR']
    is_pilot = matrix['mode'] == 'PILOT'
    assert matrix['status'] == ('COLLECTED_PREVIEW_CLEANUP_PILOT_REQUIRES_REVIEW' if is_pilot
                                else 'COLLECTED_PREVIEW_CLEANUP_REPLAY_REQUIRES_REVIEW')
    assert matrix['changedInputs'] == [] and matrix['qualification'] == 'NOT_RUN'
    assert matrix['formalAdmission'] is False
    for key in ['policy', 'profile', 'prepared']:
        bound(matrix[key])
    policy = read(matrix['policy']['path'])
    assert policy['prepared'] == matrix['prepared'] and policy['originalProfile'] == matrix['profile']
    assert len(matrix['cells']) == 1
    assert [{k: c[k] for k in ['preset', 'repetition', 'captureMode']} for c in matrix['cells']] == policy['schedule']
    assert policy['schedule'] == [{'preset': '3d', 'repetition': 3, 'captureMode': 'full'}]
    for p, h in matrix['bindings'].items():
        assert sha(p) == h, p
    for p, source in matrix['sources'].items():
        bound(source)
        assert source['sha256'] == matrix['bindings'][p]
    for p, h in matrix['artifacts'].items():
        assert sha(p) == h, p
    assert {Path(p).resolve() for p in matrix['artifacts']} == {
        p.resolve() for p in path.parent.rglob('*') if p.is_file() and p.resolve() != path}
    driver = read(exit_path)
    assert driver['exitCode'] == 0 and driver['signal'] is None
    assert Path(driver['command'][1]).resolve() == ROOT / 'scripts/engine/replay-r17-preview-cleanup.mjs'
    assert driver['command'][2] == ('pilot' if is_pilot else 'full')
    assert Path(driver['command'][3]).resolve() == Path(matrix['prepared']['path']).resolve()
    assert exit_path.name.endswith('-exit.json')
    record_path = exit_path.with_name(exit_path.name.replace('-exit.json', '-driver.json'))
    stdout_path = exit_path.with_name(exit_path.name.replace('-exit.json', '-stdout.txt'))
    assert all(driver[k] == v for k, v in read(record_path).items())
    output = [json.loads(s) for s in stdout_path.read_text(encoding='utf8').splitlines()]
    assert Path(output[-1]['matrix']).resolve() == path and output[-1]['status'] == matrix['status']
    assert [r['id'] for r in output if 'id' in r] == ['3-3d-full']
    if not is_pilot:
        bound(matrix['pilot'])
        assert Path(driver['command'][4]).resolve() == Path(matrix['pilot']['path']).resolve()
        pilot = read(matrix['pilot']['path'])
        assert pilot['status'] == 'SCOPED_PREVIEW_CLEANUP_PILOT_VERIFIED'
        assert pilot['prepared'] == matrix['prepared'] and pilot['policy'] == matrix['policy']
        for key in ['matrix', 'verifier', 'driverExit']:
            bound(pilot[key])
    original = policy['originalVerifier']
    bound(original)
    tree = ast.parse(Path(original['path']).read_text(encoding='utf8'))
    cell_loop = next(n for n in tree.body if isinstance(n, ast.For)
                     and ast.unparse(n.target) == 'cell' and ast.unparse(n.iter) == "matrix['cells']")
    scope = {'__file__': original['path'], '__name__': 'r17_cleanup_replay'}
    # Original imports, read/hash functions, then the entire original cell loop.
    exec(compile(ast.Module(body=[n for n in tree.body if n.lineno < 25], type_ignores=[]),
                 original['path'], 'exec'), scope)
    profile = read(matrix['profile']['path'])
    coverage = {k: 0 for k in ['cells', 'forward', 'verifiedUndos', 'completeReplies',
                               'unchangedConsoleUndos', 'requiredSkips', 'actions', 'measuredGroups',
                               'pilotGroups', 'fullCaptureCells', 'commonOnlyCells']}
    scope.update(path=path, matrix=matrix, profile=profile,
                 contract=read(ROOT / profile['observerContract']),
                 fixture=read(ROOT / profile['fixture']), reference=read(ROOT / profile['referenceProfile']),
                 is_pilot=is_pilot, phases=[('pilot', 3)] if is_pilot else [('warm', 8), ('measured', 100)],
                 expected_forward=24 if is_pilot else 864, expected_actions=168 if is_pilot else 6048,
                 coverage=coverage, reports=[], source_arms={}, distributions=[], handler_groups=[])
    out = Path(tempfile.mkdtemp(prefix='verified-', dir=path.parent.parent))
    target = out / 'verification.json'
    report = {'identity': 'r17-preview-cleanup-replay-verification/1', 'status': 'RUNNING',
              'matrix': ref(path), 'prepared': matrix['prepared'], 'policy': matrix['policy'],
              'verifier': ref(__file__), 'originalVerifier': original,
              'originalCellLoopAstSha256': hashlib.sha256(ast.dump(cell_loop, include_attributes=False).encode()).hexdigest(),
              'driverExit': ref(exit_path), 'driverRecord': ref(record_path), 'driverStdout': ref(stdout_path),
              'qualification': 'NOT_RUN', 'formalAdmission': False}
    def save():
        target.write_text(json.dumps(report, indent=2) + '\n', encoding='utf8')
    save()
    print(json.dumps({'verification': str(target), 'status': 'RUNNING'}), flush=True)
    try:
        exec(compile(ast.Module(body=[cell_loop], type_ignores=[]), original['path'], 'exec'), scope)
        assert coverage['cells'] == coverage['fullCaptureCells'] == 1
        assert coverage['commonOnlyCells'] == coverage['requiredSkips'] == 0
        assert coverage['forward'] == coverage['verifiedUndos'] == (24 if is_pilot else 864)
        assert coverage['actions'] == (168 if is_pilot else 6048)
        assert coverage['pilotGroups'] == (56 if is_pilot else 0)
        assert coverage['measuredGroups'] == (0 if is_pilot else 56)
        for p, h in matrix['bindings'].items():
            assert sha(p) == h, p
        bound(report['matrix'])
        report.update(status='SCOPED_PREVIEW_CLEANUP_PILOT_VERIFIED' if is_pilot else 'SCOPED_PREVIEW_CLEANUP_REPLAY_VERIFIED',
                      coverage=coverage, cells=scope['reports'], distributions=scope['distributions'],
                      handlerGroups=scope['handler_groups'],
                      limits='Only the failed3d/full journey on the repaired build. Original cell assertions remain unchanged; no common/full pairing, full matrix or whole performance qualification.')
        save()
        print(json.dumps({'verification': ref(target), 'status': report['status'], 'coverage': coverage}), flush=True)
    except BaseException:
        report.update(status='FAIL', error=traceback.format_exc())
        save()
        raise


if __name__ == '__main__':
    main()
