"""Reconcile complete selected MCP envelopes, pre-dispatch rejection and review."""
import copy
import hashlib
import json
from pathlib import Path
import tempfile


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8'))


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


paths = {
    'baseline': 'artifacts/engine-functional/R17/P88-02-mcp-wire/run-7IYePH/result.json',
    'current': 'artifacts/engine-functional/R17/P88-02-mcp-wire/run-34n3qG/result.json',
    'boundary': 'artifacts/engine-functional/R17/P88-02-mcp-wire-boundary/run-d19VWI/result.json',
    'review': 'artifacts/engine-functional/R17/P88-02-mcp-wire-review/run-LsAGOK/result.json',
    'legacyReview': 'artifacts/engine-functional/R17/P88-01-review-envelope-v2/run-PUE61E/result.json',
    'errors': 'artifacts/engine-functional/R17/P88-02-mcp-error-return/run-HosymT/result.json',
    'errorBoundary': 'artifacts/engine-functional/R17/P88-02-mcp-error-boundary/run-ui0Uos/result.json',
    'testRun': 'artifacts/engine-functional/R17/P88-02-test-run-return/run-77M0tp/result.json',
    'guard': 'artifacts/r10-architecture/P68-01/run-d30PON/result.json',
    'verification': 'artifacts/engine-functional/r17-mcp-wire-verification/run-w9kttl9b/result.json',
    'regressionProcess': 'artifacts/engine-functional/r17-mcp-wire-regression/run-v8yc93e1/result.json',
}
reports = {k: read(p) for k, p in paths.items()}
contract_path = 'docs/design/R17-MCP-WIRE-CONTRACT-v1.json'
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
    report['wire'] = []
    for name in contract['baselineCases']:
        path = next(p for p in report['artifactHashes'] if p.endswith(name + '-wire.jsonl'))
        report['wire'].append([json.loads(line) for line in Path(path).read_text(encoding='utf-8').splitlines()])


def audit(data):
    for key, count in [('current', 3), ('boundary', 5), ('review', 1), ('errors', 3), ('errorBoundary', 6), ('testRun', 3), ('guard', 4)]:
        r = data[key]
        assert r['status'] == 'PASS' and not r['failures'] and not r.get('skips') and not r.get('changedInputs')
        assert len(r['cases']) == count and len({c['id'] for c in r['cases']}) == count
        assert all(c['status'] == 'PASS' for c in r['cases'])
    for key in ['baseline', 'current']:
        r = data[key]
        assert [c['id'] for c in r['cases']] == contract['baselineCases']
        assert len(r['observations']) == len(r['wire']) == 3
        for row, wire in zip(r['observations'], r['wire']):
            assert row['beforeRecoveryReports'] == (1 if key == 'baseline' else 0)
            assert row['recoveryPassed'] and wire[-1]['result']['structuredContent']['passed']
            if key == 'baseline':
                assert wire[0]['result']['structuredContent']['passed']
            else:
                assert wire[0]['id'] is None and wire[0]['error']['code'] == -32600
                assert row['responseBytes'] == 147
    r = data['baseline']
    assert r['status'] == 'FAIL' and len(r['failures']) == 3 and not r['skips'] and not r['changedInputs']
    assert r['observations'][0]['responseBytes'] == 1049762
    boundary = data['boundary']['cases']
    assert boundary[0]['details']['exactBytes'] == 4096 and boundary[0]['details']['oneByteOver'] == 4097
    profiles = boundary[1]['details']['profiles']
    assert len(profiles) == 10 and boundary[1]['details']['includesLf'] and boundary[1]['details']['admitsExactRejectsPlusOne']
    for row in profiles:
        assert row['maxEnvelopeBytes'] == 3 * contract['dataBytes'].get(row['name'], contract['exceptionDataBytes']) + 8192
    assert boundary[2]['details']['dataProfiles'] == 9 and boundary[2]['details']['fallbackAdmitted']
    assert boundary[3]['details']['mediaQualification'] == 'NOT_RUN'
    actual = boundary[4]['details']
    assert actual['dataBytes'] == 2097152 and actual['completeWireBytes'] == 5798523 and actual['requestMetadataBytes'] == 4096
    assert actual['actualStdoutMeasured'] and actual['testExecution'] == 'NOT_RUN_STORED_DTO_FIXTURE'
    review = data['review']['cases'][0]['details']
    assert review['rejectedIdentities'] == 9 and review['pages'] > 1
    assert review['exactSnapshotReconstructed'] and review['originalApprovalNullInsideSnapshot'] and review['noApprovalGranted']
    assert review['staleAndOutOfScopeRejected'] and review['incompleteDeliveryRejected'] and review['sourceWrites'] == 0
    legacy = data['legacyReview']
    assert legacy['status'] == 'FAIL' and not legacy['skips'] and not legacy['changedInputs']
    assert [c['id'] for c in legacy['failures']] == ['stale-and-out-of-scope-read-rejected']
    assert 'undefined' in legacy['failures'][0]['error'] and 'null' in legacy['failures'][0]['error']
    assert all(c['exitCode'] == 0 for c in data['verification']['checks'])
    for row in data['regressionProcess']['checks']:
        assert row['unchanged']
        assert row['exitCode'] == (1 if row['actor'].endswith('check-r17-review-envelope-v2.mjs') else 0)


audit(reports)
controls = []
for label, mutate in [
    ('missing-case', lambda d: d['current']['cases'].pop()),
    ('hidden-skip', lambda d: d['current']['skips'].append('skip')),
    ('executed-rejected-request', lambda d: d['current']['observations'][0].update(beforeRecoveryReports=1)),
    ('echoed-invalid-id', lambda d: d['current']['wire'][0][0].update(id='oversized')),
    ('wrong-wire-measure', lambda d: d['boundary']['cases'][4]['details'].update(completeWireBytes=2097152)),
    ('media-overclaim', lambda d: d['boundary']['cases'][3]['details'].update(mediaQualification='PASS')),
    ('lost-review-approval-boundary', lambda d: d['review']['cases'][0]['details'].update(noApprovalGranted=False)),
    ('hidden-legacy-failure', lambda d: d['legacyReview'].update(status='PASS')),
]:
    changed = copy.deepcopy(reports)
    mutate(changed)
    try:
        audit(changed)
    except AssertionError:
        controls.append({'id': label, 'status': 'REJECTED'})
    else:
        raise AssertionError(label)
actor = 'scripts/engine/check-r17-mcp-wire.ts'
before, after = reports['baseline']['hashes'], reports['current']['hashes']
assert before[actor] == after[actor] == sha(actor)
assert sorted(p for p in before.keys() & after.keys() if before[p] != after[p]) == ['studio/server/engine-mcp-server.ts']
assert [p for p in after.keys() - before.keys() if p.startswith('studio/')] == ['studio/server/mcp-wire-admission.ts']
for row in reports['regressionProcess']['checks']:
    assert sha(row['actor']) == row['sha256']
base = Path('artifacts/engine-functional/r17-mcp-wire-record'); base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='record-', dir=base)).resolve()
record = {
    'identity': 'r17-mcp-wire-record/1', 'status': 'SELECTED_COMPLETE_ENVELOPES_AND_PRE_DISPATCH_METADATA_ADMITTED',
    'contract': {'path': contract_path, 'sha256': sha(contract_path)},
    'evidence': {k: {'path': p, 'sha256': sha(p)} for k, p in paths.items()},
    'baseline': {'failed': 3, 'requestsIncorrectlyExecuted': 3, 'largeIdentityReplyBytes': 1049762},
    'current': {'rejectedBeforeExecution': 3, 'recoveryRuns': 3, 'rejectionWireBytes': 147, 'boundaryCases': 5, 'envelopeProfiles': 10, 'actualReportDataBytes': 2097152, 'actualReportWireBytes': 5798523, 'reviewCases': 1, 'errorAndTestRegressionCases': 12, 'architectureCases': 4},
    'legacyReview': {'passed': 4, 'failed': 1, 'reason': 'Original actor expects top-level approval:null; actual changeset-review/2 manifest uses approvalGranted:false, with original approval:null inside the reconstructed snapshot. Preserve the failed original assertion; current protocol regression separately verifies exact snapshot and no approval.'},
    'negativeAuditControls': controls,
    'sourceHashes': {p: sha(p) for p in ['studio/server/engine-mcp-server.ts', 'studio/server/mcp-wire-admission.ts', actor, 'scripts/engine/check-r17-mcp-wire-boundary.ts', 'scripts/engine/check-r17-mcp-wire-review.mjs', __file__]},
    'limitations': contract['limits'] + ['Static-check errors in the new boundary actor (unused import, unknown type, JS client numeric inference and unbound-method lint) were corrected without changing product behavior. Earlier verification results remain retained.', 'Review and successful test report projections preserve existing data and approval boundaries; the durable large report fixture does not claim test execution at that size.', 'No latency, memory or installed-host qualification inherited from prior source epochs.'],
    'formalAdmission': False, 'qualification': 'NOT_RUN',
    'formalProgress': {'accepted': 33, 'total': 48, 'R16': '3/6', 'R17': '0/6'},
}
target = out / 'record.json'; target.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
status_path = Path('docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json'); status = read(status_path)
assert status['formalProgress'] == record['formalProgress']
status['currentSelectedMcpWireAdmission'] = {'path': str(target), 'sha256': sha(target)}
status['next'][1] = 'Selected bounded text/error families now have full JSON-RPC envelope admission and all requests have pre-dispatch ID/progress metadata admission. Preserve the original review actor 4PASS/1FAIL and the separate passing current-protocol reconstruction proof. Next address remaining successful/media response families, progress bodies, input buffering/output backpressure and construction/retention memory from actual baselines; this is not global transport qualification.'
status['limitations'].append('Selected MCP wire caps include duplicate JSON/text escaping, request id and LF; they do not raise inner data budgets or cover media/other success families. Three invalid metadata requests now reject before execution. Legacy review actor still has its original null-vs-undefined failure; current protocol snapshot retains null and grants no approval. See currentSelectedMcpWireAdmission.')
status_path.write_text(json.dumps(status, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(target)
