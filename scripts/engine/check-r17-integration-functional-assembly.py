"""Original P89-01 integration criteria; current evidence, no round promotion."""
import copy
import hashlib
import importlib.util
import json
from pathlib import Path
import tempfile
import traceback

ROOT = Path(__file__).resolve().parents[2]
PROFILE = ROOT / 'docs/testing/R17-INTEGRATION-FUNCTIONAL-ASSEMBLY-v1.json'
PRESETS = ['2d', '3d', 'mixed']


def read(path):
    return json.loads(Path(path).read_text(encoding='utf8'))


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def revisions(rows):
    assert len(rows) == 6 and {(r['preset'], r['host']) for r in rows} == {(p, h) for p in PRESETS for h in ['studio', 'mcp']}
    for row in rows:
        assert not row.get('error') and row['closed'] and row['stopped']['status'] == 'stopped'
        assert row['before'] == row['after'] and row['documentationExcluded']
        assert row['first']['sessionId'] == row['preflightPreserved']['sessionId']
        assert row['first']['tick'] == row['preflightPreserved']['tick'] == 1
        assert row['failedOwner']['status'] == 'failed' and 'sessionId' not in row['failedOwner']
        assert row['failedOwner']['observation'] is None
        assert len({row['first']['sessionId'], row['recovered']['sessionId'], row['revised']['sessionId'], row['finalTrace']['sessionId']}) == 4
        assert row['initialTrace']['observation']['components'] == row['finalTrace']['observation']['components']
        assert row['originalLogSha256'] == row['finalLogSha256']
        revised = next(c for c in row['revisedTrace']['observation']['components'] if c['key']['component'] == 'fixture:ui-state')
        assert revised['component']['value']['text'] == 'Revised neutral'
        errors = [q['result']['code'] for q in row['requests'] if q['error']]
        assert sorted(errors) == sorted(['NATIVE_INPUT_LOG_REVISION_CONFLICT'] * 4 + ['NATIVE_RESOURCE_HASH_MISMATCH'] * 2 + ['RUNTIME_CHECKPOINT_CONFLICT'])


def main():
    profile = read(PROFILE)
    base = ROOT / 'artifacts/engine-functional/r17-integration-functional-assembly'
    base.mkdir(exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
    bindings, cache = {}, {}

    def bind(path, expected=None):
        path = str((ROOT / path).resolve())
        if path not in bindings:
            bindings[path] = sha(path)
        assert expected is None or bindings[path] == expected, path
        return path

    def document(name):
        if name not in cache:
            ref = profile['references'][name]
            value = read(bind(ref['path'], ref['sha256']))
            for field in ['hashes', 'artifactHashes', 'bindings']:
                for path, digest in value.get(field, {}).items():
                    bind(path, digest)
            if name in profile['gateCounts']:
                assert value['status'] == 'PASS' and len(value['cases']) == profile['gateCounts'][name]
                assert value['failures'] == value['skips'] == value['changedInputs'] == []
                assert all(c['status'] == 'PASS' for c in value['cases'])
            cache[name] = value
        return cache[name]

    def artifact(name, suffix):
        paths = [p for p in document(name)['artifactHashes'] if p.endswith(suffix)]
        assert len(paths) == 1, (name, suffix)
        return read(paths[0])

    def helper(name, path):
        spec = importlib.util.spec_from_file_location(name, bind(path))
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        return module

    def proof(name, task):
        value = document(name)
        assert value['status'] == 'PASS' and value['task'] == task
        assert [(c['id'], c['status']) for c in value['cases']] == [(f'{task}-C{i}', 'PASS') for i in range(1, 5)]
        assert value['failures'] == value['skips'] == value['changedInputs'] == []
        assert value['qualification'] == 'NOT_RUN' and value['formalAdmission'] is False

    def c1():
        audit = document('hostAudit')
        assert audit['status'] == 'PASS_CURRENT_FOUR_HOST_COMPONENT_PARITY'
        host = helper('host_evidence', 'scripts/engine/check-r17-current-host-evidence.py')
        for preset, count in zip(PRESETS, [13, 17, 19], strict=True):
            host.verify_row(artifact('hosts', preset + '-observations.json'), count)
        for row in artifact('selectedAdmission', 'observations.json'):
            assert row['before'] == row['after'] and row['humanError']['code'] and row['aiError']['code']
        return dict(presets=3, ordinaryHostPaths=4, committedTicks=288, selectedComponents=[13, 17, 19], unsupportedSourceSelectionsRejected=10, sourceUnavailablePortableRuns=3)

    def c2():
        proof('authoring', 'P88-01')
        authoring = helper('authoring_evidence', 'scripts/engine/check-r17-authoring-functional-assembly.py')
        for preset in PRESETS:
            authoring.validate_journey(artifact('authorization', preset + '-journey.json'), preset)
        authoring.validate_rejections(artifact('authorization', 'rejections.json'))
        for case in document('lifetime')['cases']:
            assert case['details']['realWorker'] and case['details']['sourcePreservedAtRejection']
            assert case['details']['rejectedProposalCount'] == 0 and case['details']['scratchRestored']
        approvals = [c for c in document('ordinaryApproval')['cases'] if c['id'].endswith('ordinary-approval-24-source-and-undo')]
        assert len(approvals) == 3
        for case in approvals:
            value = case['details']
            assert value['approvals'] == value['applications'] == value['undos'] == value['actualPreparationWorkers'] == 24
            assert value['parentPreviewRegistryCreations'] == 0 and value['sourceRestored']
        return dict(authoredChanges=72, reviewedAuthorityChains=144, durableRejectionAudits=15, realWorkerCancelStaleClosedCases=9, ordinaryApprovalApplyUndo=72)

    def c3():
        for preset in PRESETS:
            row = artifact('templates', preset + '-observations.json')
            assert row['localSourcesBefore'] == row['localSourcesAfter'] and row['existingBefore'] == row['existingAfter']
            assert row['reopenCount'] == 4 and len(row['rejected']) == 3
        audit = document('runtimeAudit')
        assert audit['scopedChecks'] == 6 and len(audit['negativeControls']) == 9
        rows = [read(p) for p in document('runtime')['artifactHashes'] if p.endswith('-observations.json')]
        revisions(rows)
        return dict(currentTemplates=3, reopens=12, invalidTemplateSelections=9, hostRevisionJourneys=6, newSessions=24, failedOwnersRetired=6, preflightRefusalsPreservePausedOwner=6, staleLogRefusals=24)

    def c4():
        proof('diagnostics', 'P88-02')
        gui = document('gui')['cases'][0]['details']
        assert gui['status'] == 'PASS' and len(gui['cases']) == 18
        assert all(case['status'] == 'PASS' for case in gui['cases'])
        assert gui['errors'] == [] and gui['sourceRestored'] is True
        assert any(c['id'] == 'ordinary-v2-admission-and-unreviewed-approval-rejection' for c in gui['cases'])
        assert any(c['id'] == 'common-dialog-partial-review-cancel' for c in gui['cases'])
        return dict(actualWorkbenchReviewChecks=18, ordinarySourceAndPackagedMcp=True, defaultObservedBuildPayloadParity=True, sourceUnavailablePlayerEvidence='ACTUAL_PROCESS', physicalInputGpuAudioPerformance='NOT_RUN')

    bind(PROFILE); bind(__file__)
    plan, contract = document('plan'), document('originalContract')
    task = next(t for r in plan['rounds'] if r['code'] == 'R17' for t in r['tasks'] if t['id'] == 'P89-01')
    assert profile['caseIds'] == [c['id'] for c in task['cases']]
    for case in task['cases']:
        old = next(c for c in contract['caseParameters'] if c['id'] == case['id'])
        assert all(old[key] == case[key] for key in ['scenario', 'expected'])
    document('headlessAudit')
    cases = []
    for identity, check in zip(profile['caseIds'], [c1, c2, c3, c4], strict=True):
        try:
            cases.append(dict(id=identity, status='PASS', details=check()))
        except Exception:
            cases.append(dict(id=identity, status='FAIL', error=traceback.format_exc()))
        print(json.dumps(dict(case=identity, status=cases[-1]['status'])), flush=True)
    rows = [read(p) for p in document('runtime')['artifactHashes'] if p.endswith('-observations.json')]
    controls = []
    for name, corrupt in [('failed-owner-retained', lambda r: r[0]['failedOwner'].update(sessionId='old')), ('old-revision-reused', lambda r: r[0]['revised'].update(sessionId=r[0]['first']['sessionId']))]:
        damaged = copy.deepcopy(rows); corrupt(damaged)
        try:
            revisions(damaged)
        except AssertionError:
            controls.append(dict(id=name, status='PASS', corruptEvidenceRejected=True))
        else:
            raise AssertionError('Accepted damaged evidence: ' + name)
    failures = [case for case in cases if case['status'] != 'PASS']
    changed = [path for path, digest in bindings.items() if sha(path) != digest]
    result = dict(identity=profile['identity'], task='P89-01', scope='CURRENT_ORIGINAL_INTEGRATION_FUNCTIONAL_CRITERIA', status='PASS' if not failures and not changed else 'FAIL', cases=cases, failures=failures, skips=[], changedInputs=changed, bindings=bindings, corruptionControls=controls, limits=profile['limits'], qualification='NOT_RUN', formalAdmission=False)
    target = out / 'result.json'; target.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
    print(json.dumps(dict(path=str(target), sha256=sha(target), status=result['status'], cases=len(cases), bindings=len(bindings))), flush=True)
    if result['status'] != 'PASS':
        raise SystemExit(1)


if __name__ == '__main__':
    main()
