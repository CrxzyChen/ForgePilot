"""Audit the common MCP exception projection against frozen native failures."""
import copy
import hashlib
import json
from pathlib import Path
import tempfile


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8'))


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def size(value):
    return len(json.dumps(value, ensure_ascii=False, separators=(',', ':')).encode('utf-8', errors='backslashreplace'))


paths = {
    'baseline': 'artifacts/engine-functional/R17/P88-02-mcp-error-return/run-ROz1Ke/result.json',
    'current': 'artifacts/engine-functional/R17/P88-02-mcp-error-return/run-X8pw3v/result.json',
    'boundary': 'artifacts/engine-functional/R17/P88-02-mcp-error-boundary/run-7CtmUF/result.json',
    'replay': 'artifacts/engine-functional/R17/P88-02-replay-error-return/run-xy1GOp/result.json',
    'replayBoundary': 'artifacts/engine-functional/R17/P88-02-replay-error-boundary/run-tChKmO/result.json',
    'testRun': 'artifacts/engine-functional/R17/P88-02-test-run-return/run-47sa3g/result.json',
    'regressionProcess': 'artifacts/engine-functional/r17-mcp-error-regression/run-j8r0tjch/result.json',
    'verification': 'artifacts/engine-functional/r17-mcp-error-verification/run-o8drb8nr/result.json',
    'architectureGuard': 'artifacts/r10-architecture/P68-01/run-uwkUrn/result.json',
}
reports = {k: read(p) for k, p in paths.items()}
contract_path = 'docs/design/R17-MCP-ERROR-RETURN-CONTRACT-v1.json'
contract = read(contract_path)
for key, report in reports.items():
    for path, digest in report.get('hashes', {}).items():
        actual = Path(paths[key]).parent / report['sourceSnapshots'][path] if key == 'baseline' else path
        assert sha(actual) == digest, path
    for path, digest in report.get('artifactHashes', {}).items():
        assert sha(path) == digest, path
for key in ['baseline', 'current']:
    report = reports[key]
    report['observations'] = read(next(p for p in report['artifactHashes'] if p.endswith('observations.json')))
    report['replies'] = [read(next(p for p in report['artifactHashes'] if p.endswith(c + '-reply.json'))) for c in contract['cases']]
    report['recoveries'] = [read(next(p for p in report['artifactHashes'] if p.endswith(c + '-recovery.json'))) for c in contract['cases']]
reports['boundary']['actualReplies'] = read(next(p for p in reports['boundary']['artifactHashes'] if p.endswith('actual-replies.json')))


def audit(data):
    for key, count in [('current', 3), ('boundary', 6), ('replay', 4), ('replayBoundary', 2), ('testRun', 3), ('architectureGuard', 4)]:
        report = data[key]
        assert report['status'] == 'PASS' and not report['failures'] and not report.get('skips') and not report.get('changedInputs')
        assert len(report['cases']) == count and len({c['id'] for c in report['cases']}) == count
        assert all(c['status'] == 'PASS' for c in report['cases'])
    baseline = data['baseline']
    assert baseline['status'] == 'FAIL' and not baseline['skips'] and not baseline['changedInputs']
    assert [c['id'] for c in baseline['failures']] == contract['cases']
    for key in ['baseline', 'current']:
        report = data[key]
        assert [c['id'] for c in report['cases']] == contract['cases']
        assert len(report['observations']) == len(report['replies']) == len(report['recoveries']) == 3
        for observation, reply, recovery in zip(report['observations'], report['replies'], report['recoveries']):
            assert reply['ok'] is False and reply['code'] == 'NATIVE_PROJECT_FIELD_UNKNOWN'
            assert observation['bytes'] == size(reply) == (1048895 if key == 'baseline' else 251)
            assert observation['sourceWrites'] == 0
            assert recovery['passed'] is True and recovery['status'] == 'completed'
            if key == 'baseline':
                assert reply['message'] == 'x' * 1048832
            else:
                assert reply['details']['messageStatus'] == reply['details']['diagnosticsStatus'] == 'OMITTED_OVER_BUDGET'
                assert reply['details']['maxReturnedBytes'] == contract['maxReturnedBytes'] == 1048576
    boundary = data['boundary']
    assert len(boundary['actualReplies']) == 4
    for row in boundary['actualReplies']:
        assert row['originalBytes'] == 1048576 + row['delta']
        assert row['replyBytes'] == size(row['reply']) <= 1048576
        if row['delta'] == 0:
            assert row['replyBytes'] == 1048576 and 'details' not in row['reply']
        else:
            assert row['reply']['details']['messageStatus'] == 'OMITTED_OVER_BUDGET'
    assert boundary['cases'][0]['details']['exactParity']
    assert boundary['cases'][4]['details']['invalidForms'] == 3
    assert data['testRun']['cases'][2]['details']['replyBytes'] == 571
    assert data['testRun']['cases'][2]['details']['recoveryRuns'] == 1
    assert data['replay']['cases'][3]['details']['comparedHashes'] == 4
    for row in data['verification']['checks']:
        assert row['exitCode'] == 0
    for row in data['regressionProcess']['checks']:
        assert row['exitCode'] == 0 and row['unchanged']


audit(reports)
controls = []
for label, mutate in [
    ('missing-entry', lambda d: d['current']['cases'].pop()),
    ('hidden-skip', lambda d: d['current']['skips'].append('skip')),
    ('source-drift', lambda d: d['current']['changedInputs'].append('drift')),
    ('wrong-code', lambda d: d['current']['replies'][0].update(code='SUCCESS')),
    ('silent-omission', lambda d: d['current']['replies'][0]['details'].update(messageStatus='COMPLETE')),
    ('lost-recovery', lambda d: d['current']['recoveries'][1].update(passed=False)),
    ('lowered-boundary', lambda d: d['boundary']['actualReplies'][0].update(replyBytes=1048575)),
    ('test-regression', lambda d: d['testRun']['cases'][2]['details'].update(replyBytes=3146533)),
]:
    changed = copy.deepcopy(reports)
    mutate(changed)
    try:
        audit(changed)
    except AssertionError:
        controls.append({'id': label, 'status': 'REJECTED'})
    else:
        raise AssertionError(label)
actor = 'scripts/engine/check-r17-mcp-error-return.ts'
before, after = reports['baseline']['hashes'], reports['current']['hashes']
assert before[actor] == after[actor] == sha(actor)
assert sorted(p for p in before.keys() & after.keys() if before[p] != after[p]) == ['studio/server/engine-mcp-server.ts']
assert [p for p in after.keys() - before.keys() if p.startswith('studio/')] == ['studio/server/mcp-error-result.ts']
for row in reports['regressionProcess']['checks']:
    assert sha(row['actor']) == row['sha256']
base = Path('artifacts/engine-functional/r17-mcp-error-record')
base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='record-', dir=base)).resolve()
record = {
    'identity': 'r17-mcp-error-record/1', 'status': 'SCOPED_COMMON_MCP_EXCEPTION_RETURN_BOUNDED',
    'contract': {'path': contract_path, 'sha256': sha(contract_path)},
    'evidence': {k: {'path': p, 'sha256': sha(p)} for k, p in paths.items()},
    'baseline': {'passed': 0, 'failed': 3, 'eachReplyBytes': 1048895, 'bindings': len(before)},
    'current': {'actualMcpEntries': 3, 'eachReducedReplyBytes': 251, 'nativeRecoveryRuns': 3, 'boundaryCases': 6, 'unchangedRegressionCases': 9, 'architectureCases': 4, 'skips': 0},
    'negativeAuditControls': controls,
    'sourceHashes': {p: sha(p) for p in ['studio/server/engine-mcp-server.ts', 'studio/server/mcp-error-result.ts', 'studio/commands/command-result.ts', actor, 'scripts/engine/check-r17-mcp-error-boundary.ts', __file__]},
    'limitations': contract['limits'] + ['The first boundary script used a BigInt literal incompatible with the ES2017 type target; changed only to BigInt(1), then reran boundary and both static checks. Original failed verification remains recorded.', 'Historical performance measurements retain their original source epochs; no new CPU/RSS or complete-envelope qualification is claimed.'],
    'formalAdmission': False, 'qualification': 'NOT_RUN',
    'formalProgress': {'accepted': 33, 'total': 48, 'R16': '3/6', 'R17': '0/6'},
}
target = out / 'record.json'
target.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
status_path = Path('docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json')
status = read(status_path)
assert status['formalProgress'] == record['formalProgress']
status['currentMcpExceptionAdmission'] = {'path': str(target), 'sha256': sha(target)}
status['next'][1] = 'The common MCP tool exception exit now enforces the frozen 1 MiB diagnostic-data ceiling, proven on actual compiler errors through test/replay/build and exact UTF-8 boundaries; other commandError adapters are unchanged. Next address full transport envelopes and construction/retention memory from actual baselines. Successful-result byte caps and error-data caps are not complete-envelope or memory qualification.'
status['limitations'].append('Common MCP exception data is bounded with explicit detail/message/code omission as necessary, preserving ordinary errors and original codes that fit. Oversized exception text is not persisted here. Other transports and startup failures remain outside this slice; see currentMcpExceptionAdmission.')
status_path.write_text(json.dumps(status, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(target)
