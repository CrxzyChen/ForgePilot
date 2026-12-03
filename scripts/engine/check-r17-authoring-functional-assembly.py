"""Original P88-01 functional cases, assembled from current executed evidence."""
import collections
import copy
import hashlib
import importlib.util
import json
from pathlib import Path
import tempfile
import traceback

ROOT = Path(__file__).resolve().parents[2]
PROFILE = ROOT / 'docs/testing/R17-AUTHORING-FUNCTIONAL-ASSEMBLY-v1.json'


def read(p):
    return json.loads(Path(p).read_text(encoding='utf8'))


def sha(p):
    with Path(p).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def write(p, value):
    Path(p).write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf8')


def validate_gate(report, count):
    assert report['status'] == 'PASS'
    assert len(report['cases']) == count and len({c['id'] for c in report['cases']}) == count
    assert all(c['status'] == 'PASS' for c in report['cases'])
    assert report['failures'] == report['skips'] == report['changedInputs'] == []


def validate_journey(rows, preset):
    assert [(r['cycle'], r['slot']) for r in rows] == [(c, s) for c in range(1, 4) for s in range(1, 9)]
    for index, row in enumerate(rows):
        assert row['preset'] == preset and row['before'] != row['after']
        if index:
            assert row['before'] == rows[index - 1]['after']
        diffs = []
        for entry, authority, approval in [('human', 'human', 'changeset.approve'),
                                            ('mcp', 'codex', 'changeset.policy-approve')]:
            value = row[entry]
            proposal = value['proposal']
            assert proposal['status'] == 'awaitingApproval'
            assert len(proposal['operations']) == 1
            assert proposal['operations'][0]['command'] == row['operation']['command']
            if entry == 'human':
                assert proposal['operations'][0]['input'] == row['operation']['input']
            events = value['events']
            for action in ['changeset.propose', approval, 'changeset.apply']:
                matched = [e for e in events if e['action'] == action and e['status'] == 'ok'
                           and e['changeId'] == proposal['id'] and e['proposalHash'] == proposal['proposalHash']]
                assert len(matched) == 1
                if action != 'changeset.propose':
                    assert matched[0]['approvalAuthority']['kind'] == authority
            selected = []
            for file in proposal['files']:
                assert file['beforeHash'] == row['before'].get(file['path'])
                assert file['afterHash'] == row['after'].get(file['path'])
                selected.append((file['path'], file['beforeHash'], file['afterHash']))
            assert selected
            diffs.append(selected)
        assert diffs[0] == diffs[1]
        assert row['mcp']['applied']['status'] == 'applied'


def validate_rejections(rows):
    assert len(rows) == 15
    for row in rows:
        assert row['before'] == row['after'] and row['recordBefore'] == row['recordAfter']
        assert len(row['events']) == 1
        event = row['events'][0]
        assert event['action'] == 'changeset.apply-validation' and event['status'] == 'rejected'
        assert event['errorCode'] == row['code']
        assert event['changeId'] == row['proposal']['id'] and event['proposalHash'] == row['proposal']['proposalHash']


def main():
    profile = read(PROFILE)
    base = ROOT / 'artifacts/engine-functional/r17-authoring-functional-assembly'
    base.mkdir(exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
    bindings = {}
    controls = []
    cache = {}

    def bind(p, expected=None):
        p = str((ROOT / p).resolve())
        if p not in bindings:
            bindings[p] = sha(p)
        assert expected is None or bindings[p] == expected, p
        return p

    def bound(ref):
        return read(bind(ref['path'], ref['sha256']))

    bind(PROFILE)
    bind(__file__)

    def gate(name):
        if name not in cache:
            report = bound(profile['references'][name])
            validate_gate(report, profile['counts'][name])
            for p, h in (report['hashes'] | report['artifactHashes']).items():
                bind(p, h)
            cache[name] = report
        return cache[name]

    def artifact(name, suffix):
        matches = [p for p in gate(name)['artifactHashes'] if p.endswith(suffix)]
        assert len(matches) == 1, (name, suffix)
        return read(matches[0])

    def reject(name, function):
        try:
            function()
        except AssertionError:
            controls.append({'id': name, 'status': 'PASS', 'expectedRejection': True})
        else:
            raise AssertionError('Accepted corrupt functional evidence: ' + name)

    def discovery():
        if 'discovery' not in cache:
            report = bound(profile['references']['discovery'])
            assert report['status'] == 'SCOPED_DISCOVERY_AND_EXECUTION_REVISION_VERIFIED'
            assert (report['discoveryCases'], report['completeDescriptorResults'], report['completeWireReplies']) == (9, 36, 24)
            for p, h in report['bindings'].items():
                bind(p, h)
            cache['discovery'] = report
        return cache['discovery']

    def c1():
        approval = gate('ordinaryApproval')
        gate('authorization')
        for preset in ['2d', '3d', 'mixed']:
            rows = artifact('authorization', preset + '-journey.json')
            validate_journey(rows, preset)
        details = [c['details'] for c in approval['cases'] if c['id'].endswith('ordinary-approval-24-source-and-undo')]
        assert len(details) == 3
        for value in details:
            assert value['approvals'] == value['applications'] == value['undos'] == 24
            assert value['parentPreviewRegistryCreations'] == 0 and value['actualPreparationWorkers'] == 24
            assert value['sourceRestored'] is True
        discovery()
        rows = artifact('authorization', '2d-journey.json')
        changed = copy.deepcopy(rows)
        changed.pop()
        reject('missing-semantic-operation', lambda: validate_journey(changed, '2d'))
        changed = copy.deepcopy(rows)
        changed[0]['human']['events'].pop()
        reject('missing-approval-audit', lambda: validate_journey(changed, '2d'))
        changed = copy.deepcopy(rows)
        changed[0]['mcp']['proposal']['files'][0]['afterHash'] = '0' * 64
        reject('different-mcp-product', lambda: validate_journey(changed, '2d'))
        return {'presets': 3, 'semanticChanges': 72, 'authoringPaths': 3, 'reviewedApplies': 144,
                'ordinaryWorkerApprovalsAndUndos': 72, 'discoveryEntries': 9,
                'sdkMetadataQualification': 'NOT_EVALUATED'}

    def c2():
        rows = artifact('authorization', 'rejections.json')
        validate_rejections(rows)
        gate('lifetime')
        ordinary = gate('ordinaryApproval')
        for preset in ['2d', '3d', 'mixed']:
            for mode in ['cancel-building', 'stale-source', 'changed-revision', 'closed-owner']:
                case = next(c for c in ordinary['cases'] if c['id'] == f'P89-01/{preset}/ordinary-approval-{mode}')
                details = case['details']
                assert all(details[k] is True for k in ['realWorker', 'rejectedWithoutApproval', 'sourcePreservedAtRejection', 'closedScratch', 'freshRecovery'])
        admission = artifact('sourceAdmission', 'observations.json')
        assert len(admission) == 10
        assert all(r['before'] == r['after'] and r['humanError']['code'] and r['aiError']['code'] for r in admission)
        # The original 3D/mixed invalid-render-value operations select image:missing.
        ids = {c['id'] for c in gate('sourceAdmission')['cases']}
        assert {'P88-01-C2/3d/invalid-render-value', 'P88-01-C2/mixed/invalid-render-value'} <= ids
        gui = gate('desktop')['cases'][0]['details']
        assert gui['status'] == 'PASS' and gui['errors'] == [] and gui['sourceRestored'] is True
        assert len(gui['cases']) == 18 and all(c['status'] == 'PASS' for c in gui['cases'])
        changed = copy.deepcopy(rows)
        changed[0]['after']['invented.txt'] = '0' * 64
        reject('rejection-writes-source', lambda: validate_rejections(changed))
        changed = copy.deepcopy(rows)
        changed[0]['events'] = []
        reject('missing-rejection-audit', lambda: validate_rejections(changed))
        changed = copy.deepcopy(gate('desktop'))
        changed['skips'] = ['required-case']
        reject('hidden-required-skip', lambda: validate_gate(changed, 1))
        return {'durableRejectionAudits': 15, 'sourceAdmissionRejections': 10, 'realWorkerLifetimeCases': 9,
                'ordinaryGuiReviewCases': 18, 'universalPreProposalDurableAudit': 'NOT_CLAIMED'}

    def c3():
        recovery = gate('recovery')
        details = recovery['cases'][0]['details']
        assert (details['actualPartialFailures'], details['recovered'], details['externalConflicts']) == (6, 3, 3)
        rows = artifact('recovery', 'observations.json')
        recovered = [r for r in rows if r.get('mode') == 'recovered']
        conflicts = [r for r in rows if r.get('mode') == 'external-conflict']
        reopened = [r for r in rows if 'reopenedRoot' in r]
        assert len(recovered) == len(conflicts) == len(reopened) == 3
        assert all(r['fault']['ready'] and r['failure']['code'] and r['exactOwnedBytesRestored'] for r in recovered)
        assert all(r['sourceWritesAfterConflict'] == 0 and r['pendingPreserved'] for r in conflicts)
        assert all(r['localRulePreserved'] and r['currentSdkInstalled'] for r in reopened)
        templates = gate('templates')
        totals = collections.Counter()
        for case in templates['cases']:
            details = case['details']
            assert details['localRulesPreserved'] and details['reopens'] == 4 and details['rejections'] == 3
            for field in ['filesCompared', 'referencesCompared', 'reopens', 'rejections']:
                totals[field] += details[field]
        for preset in ['2d', '3d', 'mixed']:
            row = artifact('templates', preset + '-observations.json')
            assert row['localSourcesBefore'] == row['localSourcesAfter']
            assert row['existingBefore'] == row['existingAfter']
            assert len(row['rejected']) == 3
        return {'partialCommitFailures': 6, 'exactSourceRecoveries': 3, 'externalConflictRefusals': 3,
                'projectSwitchAndReopenPresets': 3, 'templates': dict(totals),
                'solverRollback': 'NOT_ESTABLISHED', 'externalIoRollback': 'NOT_SUPPORTED'}

    def c4():
        ticks = artifact('ticks', 'raw-samples.json')
        helper = ROOT / 'scripts/engine/check-r17-baseline-assembly.py'
        bind(helper)
        spec = importlib.util.spec_from_file_location('baseline', helper)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        module.validate_ticks(ticks)
        assert all(isinstance(s['nativeMs'], (int, float)) and s['nativeMs'] >= 0 for s in ticks)
        assert sum(s['controlMs'] is not None for s in ticks) == 72
        report = discovery()
        assert report['realSdkExecution']['operations'] == 46 and report['realSdkExecution']['malformedCases'] == 11
        assert report['realSdkExecution']['explicitInputs'] == 9
        return {'orderedTicks': 216, 'exactStateComparisons': 144, 'controlCostSamples': 72,
                'admittedRevisionPinned': True, 'perTickSourceWorkDelta': 0,
                'hostExecutedSdkOperations': 46, 'explicitRevisionInputs': 9,
                'fullTransitiveBuildAttestation': 'NOT_ESTABLISHED', 'numericalQualification': 'NOT_RUN'}

    plan = bound(profile['references']['plan'])
    baseline = bound(profile['references']['baseline'])
    assert baseline['status'] == 'PASS' and len(baseline['cases']) == 4
    task = next(t for r in plan['rounds'] if r['code'] == 'R17' for t in r['tasks'] if t['id'] == 'P88-01')
    assert profile['caseIds'] == [c['id'] for c in task['cases']]
    cases = []
    for identity, function in zip(profile['caseIds'], [c1, c2, c3, c4]):
        try:
            cases.append({'id': identity, 'status': 'PASS', 'details': function()})
        except Exception:
            cases.append({'id': identity, 'status': 'FAIL', 'error': traceback.format_exc()})
        print(json.dumps({'case': identity, 'status': cases[-1]['status']}), flush=True)
    changed = [p for p, h in bindings.items() if sha(p) != h]
    failures = [c for c in cases if c['status'] == 'FAIL']
    result = {'identity': profile['identity'], 'task': 'P88-01', 'scope': 'CURRENT_FROZEN_AUTHORING_FUNCTIONAL_CASES',
              'status': 'PASS' if not failures and not changed else 'FAIL', 'cases': cases,
              'failures': failures, 'skips': [], 'changedInputs': changed, 'bindings': bindings,
              'corruptionControls': controls, 'limits': profile['limits'], 'qualification': 'NOT_RUN', 'formalAdmission': False}
    write(out / 'result.json', result)
    print(json.dumps({'path': str(out / 'result.json'), 'sha256': sha(out / 'result.json'),
                      'status': result['status'], 'cases': len(cases), 'controls': len(controls), 'bindings': len(bindings)}), flush=True)
    if failures or changed:
        raise SystemExit(1)


if __name__ == '__main__':
    main()
