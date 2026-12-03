"""Verify the integrated report and register its limited admission result."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8'))


def ref(path):
    path = (ROOT / path).resolve()
    with path.open('rb') as f:
        return dict(path=str(path), sha256=hashlib.file_digest(f, 'sha256').hexdigest())


def main():
    report_path, controls_path, original_controls_path = map(Path, sys.argv[1:])
    result = read(report_path)
    contract_path = ROOT / 'docs/testing/R16-CURRENT-FUNCTIONAL-PROFILE-v1.json'
    contract = read(contract_path)
    baseline = read(ROOT / contract['baseline']['path'])
    profile_ref = result['currentFunctionalProfile']
    profile_path = ROOT / profile_ref['path']
    assert ref(profile_path)['sha256'] == profile_ref['sha256']
    profile = read(profile_path)
    assert profile['contract']['sha256'] == ref(contract_path)['sha256']
    assert result['status'] == 'FAIL' and result['changedInputs'] == []
    assert result['qualification'] == profile['qualification'] == 'NOT_RUN'
    assert result['formalAdmission'] is profile['formalAdmission'] is False
    assert profile['fullMeasurementNeutrality'] == 'INCOMPLETE'
    assert profile['status'] == 'CURRENT_SCOPED_FUNCTIONAL_PROFILES'
    assert profile['inspectedBindings'] == 91169
    assert result['inspectedUniqueFiles'] == 94550
    assert [r['task'] for r in result['tasks']] == ['P85-02', 'P86-01', 'P86-02']
    assert [r['status'] for r in result['tasks']] == ['FAIL', 'INCOMPLETE', 'FAIL']
    assert [len(r['policyCases']) for r in result['tasks']] == [4, 4, 4]
    expected = {'P85-02': ['PASS', 'PASS', 'INCOMPLETE', 'PASS'],
                'P86-01': ['INCOMPLETE', 'PASS', 'INCOMPLETE', 'PASS']}
    for task in result['tasks'][:2]:
        assert [c['currentFunctionalEvidence']['functionalStatus'] for c in task['policyCases']] == expected[task['task']]
        for row, original in zip(task['policyCases'], profile['tasks'][task['task']]):
            attached = dict(row['currentFunctionalEvidence'])
            assert attached.pop('profile') == profile_ref
            assert attached == original and not attached['formalAdmission']
    old = baseline['tasks'][0]
    now = result['tasks'][1]
    for old_case, new_case in zip(old['policyCases'], now['policyCases']):
        assert {k:v for k,v in new_case.items() if k != 'currentFunctionalEvidence'} == old_case
    assert now['bindingAudit'] == old['bindingAudit']
    assert result['tasks'][2]['supportingFunctionalProfile'] == profile_ref
    assert all('currentFunctionalEvidence' not in c for c in result['tasks'][2]['policyCases'])
    assert [p['receipt'] for p in profile['sourceProjection']['occurrences']] == ['audio', 'crossAudio', 'input']
    assert profile['remaining'] == ['SECOND_PHYSICAL_OUTPUT_DEFERRED_NOT_RUN', 'NATIVE_192_DPI_NOT_RUN',
        'BOUNDED_MEMORY_TREND_INCOMPLETE', 'COMPLETE_GPU_FRAME_ASSOCIATION_INCOMPLETE', 'FULL_PERFORMANCE_QUALIFICATION_NOT_RUN']
    for path, count in [(controls_path, 30), (original_controls_path, 25)]:
        control = read(path)
        assert control['status'] == 'PASS' and len(control['cases']) == count
        assert all(c['status'] == 'PASS' for c in control['cases'])
        assert not control.get('failures') and not control.get('skips')
        for source, digest in control['hashes'].items():
            assert ref(source)['sha256'] == digest, source
    for source, digest in result['hashes'].items():
        assert ref(source)['sha256'] == digest, source
    protected = {
        'lib/roadmap.ts': '328db984ecd387281d00a7bc67c1ac61ab249c22df2dbbc2f111f1be552aad9e',
        'docs/design/ENGINE-FUNCTIONAL-PLAN.json': 'e0c5b07fae2c5dbe08a896b5996303077847919bf235e5fc299e107152cac8bd',
        'docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json': '17235509eff96614c912684c8725bfc89ac75b45ba06132bd52a8b8ae0fe4669',
        'docs/testing/R16-MEMORY-ACCEPTANCE-AMENDMENT.json': '36808b6572cf7e908f9880e329fa0ce9cbd4cff53028d4b78e333b5c4f662b65',
    }
    for path, digest in protected.items():
        assert ref(path)['sha256'] == digest, path
    out = Path(tempfile.mkdtemp(prefix='record-', dir=ROOT / 'artifacts/engine-functional/r16-current-functional-profile'))
    record = dict(identity='r16-current-functional-profile-record/1', status='SCOPED_CURRENT_FUNCTIONAL_PROFILE_VERIFIED',
        readiness=ref(report_path), profile=ref(profile_path), contract=ref(contract_path),
        baseline=contract['baseline'], controls=[ref(controls_path), ref(original_controls_path)],
        registrar=ref(__file__), inspectedUniqueFiles=result['inspectedUniqueFiles'],
        functionalReceiptBindings=profile['inspectedBindings'], originalCases=12, functionalCaseStatuses=expected,
        existingSourceProjectionOccurrences=3, regressionControls=55,
        originalReadinessStatuses=['FAIL', 'INCOMPLETE', 'FAIL'],
        qualification='NOT_RUN', formalAdmission=False, formalProgress=dict(accepted=33, total=48),
        remaining=profile['remaining'], protectedSources=protected,
        command='python -X utf8 scripts/engine/check-r16-acceptance-v2.py --task all --current-functional-profiles',
        scope='Executable current functional admission only; historical failures and all missing full qualification remain explicit. No new window or workload collection.')
    path = out / 'record.json'
    path.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    status_path = ROOT / 'docs/testing/R16-ACCEPTANCE-V2-STATUS.json'
    status = read(status_path)
    status['currentFunctionalProfileAdmission'] = dict(record=ref(path), status=record['status'], command=record['command'],
        functionalCaseStatuses=expected, originalCases=12, inspectedUniqueFiles=record['inspectedUniqueFiles'],
        regressionControls=55, qualification='NOT_RUN', formalAdmission=False, remaining=record['remaining'])
    status['next'].insert(0, 'Current six functional receipts are now admitted by --current-functional-profiles with exact bindings and the previously verified Workbench repair mapping. Original12cases and FAIL/INCOMPLETE/FAIL stay visible alongside scoped audio PASS/PASS/INCOMPLETE/PASS and integration INCOMPLETE/PASS/INCOMPLETE/PASS. Reuse this adapter and its55controls; do not recollect unchanged functional workloads. Remaining native192DPI, deferred second output, bounded memory trend, full GPU association and performance qualification remain explicit; formal33/48 unchanged.')
    status_path.write_text(json.dumps(status, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps(dict(record=ref(path), status=record['status'], regressionControls=55, formalProgress=record['formalProgress'])))


if __name__ == '__main__':
    main()
