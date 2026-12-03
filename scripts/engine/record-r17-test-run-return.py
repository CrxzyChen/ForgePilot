"""Audit actual native test summary admission without promoting round acceptance."""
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
    'baseline': 'artifacts/engine-functional/R17/P88-02-test-run-return/run-SMR6S2/result.json',
    'current': 'artifacts/engine-functional/R17/P88-02-test-run-return/run-e16mPW/result.json',
    'boundary': 'artifacts/engine-functional/R17/P88-02-test-run-return-boundary/run-ngKaL2/result.json',
    'verification': 'artifacts/engine-functional/r17-test-run-return-verification/run-d1xvqwdm/result.json',
}
contract_path = 'docs/design/R17-TEST-RUN-RETURN-CONTRACT-v1.json'
contract = read(contract_path)
reports = {key: read(path) for key, path in paths.items()}
for key, report in reports.items():
    for path, digest in report.get('hashes', {}).items():
        original = path
        if key == 'baseline':
            path = Path(paths[key]).parent / report['sourceSnapshots'][path]
        assert sha(path) == digest, original
    for path, digest in report.get('artifactHashes', {}).items():
        assert sha(path) == digest, path
for key in ['baseline', 'current']:
    report = reports[key]
    report['observations'] = read(next(p for p in report['artifactHashes'] if p.endswith('observations.json')))
    report['replies'] = [read(next(p for p in report['artifactHashes'] if p.endswith(c + '-reply.json'))) for c in contract['cases']]
    report['durable'] = [read(o['reportPath']) for o in report['observations']]
    for o in report['observations']:
        assert sha(o['reportPath']) == o['reportSha256']
    report['recovery'] = read(next(p for p in report['artifactHashes'] if p.endswith('detail-and-recovery.json')))


def audit(data):
    for key, count in [('baseline', 3), ('current', 3), ('boundary', 4)]:
        report = data[key]
        assert not report['skips'] and not report['changedInputs']
        assert len(report['cases']) == count and len({c['id'] for c in report['cases']}) == count
        if key == 'baseline':
            assert report['status'] == 'FAIL'
            assert [c['id'] for c in report['failures']] == [contract['cases'][2]]
        else:
            assert report['status'] == 'PASS' and not report['failures']
            assert all(c['status'] == 'PASS' for c in report['cases'])
    for key in ['baseline', 'current']:
        report = data[key]
        assert [c['id'] for c in report['cases']] == contract['cases']
        assert len(report['observations']) == 3
        for index, (reply, durable, observation) in enumerate(zip(report['replies'], report['durable'], report['observations'])):
            assert reply['passed'] == (index == 0)
            assert reply['status'] == durable['result']['status'] == ('completed' if index == 0 else 'failed')
            assert reply['testRunId'] == durable['testRunId'] == reply['detailTool']['arguments']['id']
            assert reply['reportSha256'] == observation['reportSha256']
            expected_message = 'SMALL_TEST_FAILURE' if index == 1 else 'X' * (3 * 1024 * 1024)
            if index:
                assert durable['result']['diagnostics'][0]['code'] == 'SDK_SYSTEM_FAILED'
                assert durable['result']['diagnostics'][0]['message'] == expected_message
                assert durable['result']['assertions'][0]['status'] == 'unavailable'
            if index != 2 or key == 'baseline':
                assert reply['diagnostics'] == durable['result']['diagnostics']
            else:
                assert reply['diagnostics'] == [] and reply['diagnosticsStatus'] == 'OMITTED_OVER_BUDGET'
                assert reply['diagnosticsCount'] == len(durable['result']['diagnostics']) == 2
        assert report['recovery']['summary']['result']['status'] == 'failed'
        assert report['recovery']['rejected']['code'] == 'TEST_RESULT_ITEM_LIMIT'
        assert report['recovery']['recovery']['passed'] is True
    assert [o['replyBytes'] for o in data['baseline']['observations']] == [510, 823, 3146533]
    assert [o['replyBytes'] for o in data['current']['observations']] == [510, 823, 571]
    for case in data['boundary']['cases'][:2]:
        assert case['details']['exactBytes'] == 2097152
        assert case['details']['rejectedFullBytes'] == 2097153
    assert data['boundary']['cases'][2]['details']['independentMetadataFields'] == 3
    assert all(c['exitCode'] == 0 for c in data['verification']['checks'])


audit(reports)
controls = []
for label, mutate in [
    ('missing-case', lambda d: d['current']['cases'].pop()),
    ('hidden-skip', lambda d: d['current']['skips'].append('skip')),
    ('source-drift', lambda d: d['current']['changedInputs'].append('drift')),
    ('false-pass', lambda d: d['current']['replies'][2].update(passed=True)),
    ('silent-omission', lambda d: d['current']['replies'][2].update(diagnosticsStatus='COMPLETE')),
    ('lost-durable-detail', lambda d: d['current']['durable'][2]['result']['diagnostics'][0].update(message='shortened')),
    ('lost-recovery', lambda d: d['current']['recovery']['recovery'].update(passed=False)),
    ('lowered-boundary', lambda d: d['boundary']['cases'][0]['details'].update(exactBytes=2097151)),
]:
    changed = copy.deepcopy(reports)
    mutate(changed)
    try:
        audit(changed)
    except AssertionError:
        controls.append({'id': label, 'status': 'REJECTED'})
    else:
        raise AssertionError(label)
actor = 'scripts/engine/check-r17-test-run-return.ts'
assert reports['baseline']['hashes'][actor] == reports['current']['hashes'][actor] == sha(actor)
before, after = reports['baseline']['hashes'], reports['current']['hashes']
changed_sources = sorted(p for p in before.keys() & after.keys() if before[p] != after[p])
assert changed_sources == ['studio/server/engine-mcp-server.ts', 'studio/server/mcp-result-projections.ts']
base = Path('artifacts/engine-functional/r17-test-run-return-record')
base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='record-', dir=base)).resolve()
record = {
    'identity': 'r17-test-run-return-record/1',
    'status': 'SCOPED_NATIVE_TEST_RUN_REPLY_BOUNDED_WITH_DURABLE_EVIDENCE',
    'contract': {'path': contract_path, 'sha256': sha(contract_path)},
    'evidence': {k: {'path': p, 'sha256': sha(p)} for k, p in paths.items()},
    'baseline': {'passed': 2, 'failed': 1, 'oversizedReplyBytes': 3146533, 'bindings': len(before)},
    'current': {'nativeCases': 3, 'boundaryCases': 4, 'largeFailureReplyBytes': 571, 'durableErrorMessageBytes': 3145728, 'recoveryRuns': 1, 'skips': 0},
    'negativeAuditControls': controls,
    'sourceHashes': {p: sha(p) for p in [*changed_sources, actor, 'scripts/engine/check-r17-test-run-return-boundary.ts', __file__]},
    'limitations': contract['limits'] + [
        'Initial run-EivTEM expected isError=false for failed tests. The client correctly rejected that expectation. Corrected baseline run-SMR6S2 was frozen before either product file changed; initial artifacts remain historical.',
        'First boundary run-vqlkH6 compared an undefined JS property with a missing property. Compact JSON is the declared measure; the corrected oracle compares exact serialized bytes. Both earlier failures are retained.',
        'Prior timing matrices retain their source epochs. No CPU, RSS, complete envelope or installed-host qualification inferred.',
    ],
    'formalAdmission': False, 'qualification': 'NOT_RUN',
    'formalProgress': {'accepted': 33, 'total': 48, 'R16': '3/6', 'R17': '0/6'},
}
target = out / 'record.json'
target.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
status_path = Path('docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json')
status = read(status_path)
assert status['formalProgress'] == record['formalProgress']
status['currentTestRunSummaryAdmission'] = {'path': str(target), 'sha256': sha(target)}
status['next'][1] = 'Continue remaining compiler/test/build exception-detail admission from actual failure baselines. Actual native test.run summaries now enforce the existing 2 MiB report reply ceiling with explicit diagnostic omission and retained durable evidence; source construction RSS, complete envelopes and installed-host qualification remain outstanding.'
status['limitations'].append('test.run summary admission includes final identity/hash/detailTool at 2 MiB. Oversized diagnostics are explicitly omitted from the reply while the full durable report and failed verdict are preserved. Native transport and persistence construction remain separate; see currentTestRunSummaryAdmission.')
status_path.write_text(json.dumps(status, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(target)
