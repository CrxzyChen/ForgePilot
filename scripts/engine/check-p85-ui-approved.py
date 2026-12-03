"""Execute original P85 cases under the owner's exact historical-failure revision.

The previous assembler, review checker and FAIL receipts stay byte-identical.
Only exact administrative runner metadata receives plan source readmission.
"""
import copy
import importlib.util
import json
from pathlib import Path
import sys
import tempfile
import traceback

ROOT = Path(__file__).resolve().parents[2]
POLICY = ROOT / 'docs/testing/R16-P85-C2-APPROVED-ADMISSION.json'
RUNNER = dict(status='AVAILABLE', command='python -X utf8 scripts/engine/check-p85-ui-approved.py')


def load_module(name, path):
    spec = importlib.util.spec_from_file_location(name, ROOT / path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


original = load_module('preserved_p85_assembly', 'scripts/engine/check-p85-ui.py')
review = load_module('preserved_c2_review', 'scripts/engine/check-r16-current-c2-review.py')


def authority(value):
    assert value['identity'] == 'r16-p85-c2-owner-decision/1'
    assert value['status'] == 'OWNER_APPROVED'
    assert value['ownerReply'] == '批准'
    assert value['proposalIdentity'] == 'r16-p85-c2-historical-failure-revision-proposal/1'
    assert value['task'] == 'P85-01' and value['case'] == 'P85-01-C2'
    assert value['historicalCause'] == 'UNEXPLAINED'
    assert value['qualification'] == 'NOT_RUN'
    assert value['changedCriteriaOrBudgets'] is False
    assert value['installationOrPublication'] is False
    assert value['r17WorkOrderApproved'] is False


def registered_plan(before, current):
    expected = copy.deepcopy(before)
    original.task(expected)['runner'] = RUNNER
    assert current == expected, 'Only approved P85 runner registration may differ'


class ApprovedAssembly(original.Assembly):
    def __init__(self, out):
        self.out, self.bindings, self.cache, self.projections = out, {}, {}, []
        self.policy = self.read(POLICY)
        assert self.policy['identity'] == 'r16-p85-c2-approved-admission/1'
        self.decision = self.read(self.policy['ownerDecision']['path'])
        self.bind(self.policy['ownerDecision']['path'], self.policy['ownerDecision']['sha256'])
        authority(self.decision)
        for field in ['preparedReview', 'executedReview']:
            self.bind(self.decision[field]['path'], self.decision[field]['sha256'])
        assert self.policy['reviewReport'] == self.decision['executedReview']['path']
        self.bind(self.policy['originalCriteria']['path'], self.policy['originalCriteria']['sha256'])
        for source in self.policy['preservedSources']:
            self.bind(source['original'], source['sha256'])
            self.bind(source['snapshot'], source['sha256'])
        proposal = self.read(self.decision['proposal']['path'])
        self.bind(self.decision['proposal']['path'], self.decision['proposal']['sha256'])
        assert proposal['identity'] == self.decision['proposalIdentity']
        assert proposal['status'] == 'PENDING_OWNER_DECISION_NOT_AUTHORIZED'
        self.config = self.read(original.CONFIG)
        self.receipts = self.config['receipts']
        self.old_plan = self.read(self.config['planBeforeRunner']['path'])
        self.bind(self.config['planBeforeRunner']['path'], self.config['planBeforeRunner']['sha256'])
        before = self.read(self.policy['planBeforeRegistration']['path'])
        self.bind(self.policy['planBeforeRegistration']['path'], self.policy['planBeforeRegistration']['sha256'])
        original.plan_registration(self.old_plan, before)
        self.plan = self.read(original.PLAN)
        registered_plan(before, self.plan)
        assert original.task(self.plan)['status'] == 'ACTIVE'
        original.vector([dict(id=c['id'], status='PASS') for c in original.task(self.plan)['cases']], self.config['caseIds'])
        assert all(c['status'] == 'NOT_RUN' for c in original.task(self.plan)['cases'])
        assert original.task(self.plan)['evidence'] == []
        self.bind(__file__)
        self.bind('scripts/engine/check-r16-current-c2-review.py')
        self.bind('docs/testing/ROUND-16-CRITERIA.md')

    def bind(self, path, expected=None):
        # Direct historical review bindings use the same narrow admission as
        # closure(); no product, fixture, binary or raw artifact is projected.
        if (self.fullpath(path) == original.PLAN.resolve() and expected is not None
                and expected != self.sha(path)):
            snapshots = [self.config['planBeforeRunner'], self.policy['planBeforeRegistration']]
            item = next((s for s in snapshots if s['sha256'] == expected), None)
            assert item is not None, 'Unknown historical plan revision'
            super().bind(item['path'], expected)
            super().bind(path)
            self.projections.append(dict(file=str(path), originalHash=expected,
                currentHash=self.sha(path), snapshot=item['path'],
                scope='Exact two runner-registration metadata deltas; all case/status/dependency/criteria fields unchanged.'))
            return
        super().bind(path, expected)

    def closure(self, path, status='PASS', native=False):
        data = self.read(path)
        assert data['status'] == status, str(path)
        for field in ['failures', 'skips', 'changedInputs']:
            assert not data.get(field), f'{path}: {field}'
        for field in ['hashes', 'artifactHashes']:
            for source, old_hash in data.get(field, {}).items():
                full = self.fullpath(source)
                if field == 'hashes' and full == original.PLAN.resolve():
                    self.bind(source, old_hash)
                elif native and field == 'hashes' and self.sha(source) != old_hash:
                    relative = full.relative_to(ROOT).as_posix()
                    assert relative in self.config['nativeExternalHostChanges'], relative
                    super().bind(source)
                    self.projections.append(dict(receipt=str(path), file=relative,
                        originalHash=old_hash, currentHash=self.sha(source),
                        scope='Original native external-TS scope admission; exact native binary/font/packages checked separately.'))
                else:
                    # Raw artifacts must always match, including PLAN if ever
                    # misclassified as an artifact rather than a source.
                    super().bind(source, old_hash)
        return data

    def current_c2(self):
        # Reexecute all five unchanged review groups and their seventeen
        # adversarial controls. Approval is separate from that historical
        # pending-review payload; no old decision or FAIL is rewritten.
        prior = self.closure(self.policy['reviewReport'], 'READY_FOR_OWNER_REVIEW_NOT_ACCEPTED')
        review.verify_review(prior)
        assert len(prior['rejectionControls']) == 17
        assert all(c['status'] == 'PASS' for c in prior['rejectionControls'])
        before_receipts = set(review.BASE.glob('run-*/result.json'))
        prior_class = review.original.Assembly
        review.original.Assembly = ApprovedAssembly
        try:
            assert review.main() == 0
        finally:
            review.original.Assembly = prior_class
        # main creates exactly one fresh addressed review receipt.
        new_receipts = set(review.BASE.glob('run-*/result.json')) - before_receipts
        assert len(new_receipts) == 1, 'Ambiguous current review receipt'
        fresh = new_receipts.pop()
        assert self.fullpath(self.policy['reviewReport']) != fresh.resolve()
        current = self.closure(fresh, 'READY_FOR_OWNER_REVIEW_NOT_ACCEPTED')
        review.verify_review(current)
        assert len(current['rejectionControls']) == 17
        assert all(c['status'] == 'PASS' for c in current['rejectionControls'])
        return dict(ownerDecision=self.policy['ownerDecision'], executedCurrentReview=str(fresh),
            originalGroups=current['cases'], rejectionControls=current['rejectionControls'],
            retainedFailures=self.retained_failures(), historicalCause='UNEXPLAINED',
            qualification='NOT_RUN', currentCapabilityAcceptedUnderOwnerRevision=True,
            limitations=current['applicableScope'])


def self_test(out):
    original.self_test(out)
    decision = json.loads((ROOT / json.loads(POLICY.read_text(encoding='utf8'))['ownerDecision']['path']).read_text(encoding='utf8'))
    authority(decision)
    controls = []
    def rejects(name, fn):
        try: fn()
        except (AssertionError, KeyError):
            controls.append(dict(id=name, status='PASS'))
            return
        raise AssertionError('Invalid approval admission: ' + name)
    for key, bad in [('status', 'PENDING'), ('ownerReply', ''), ('proposalIdentity', 'other/1'),
                     ('historicalCause', 'FIXED'), ('qualification', 'PASS'),
                     ('changedCriteriaOrBudgets', True), ('installationOrPublication', True),
                     ('r17WorkOrderApproved', True)]:
        altered = {**decision, key: bad}
        rejects('reject-' + key, lambda altered=altered: authority(altered))
    before = dict(rounds=[dict(tasks=[dict(id='P85-01', status='ACTIVE', runner=original.RUNNER, dependsOn=['P84-02'])])], accepted=32)
    current = copy.deepcopy(before); original.task(current)['runner'] = RUNNER
    registered_plan(before, current)
    for name, edit in [('changed-acceptance', lambda p: p.update(accepted=33)),
                       ('changed-case-status', lambda p: original.task(p).update(status='PASSED')),
                       ('changed-dependency', lambda p: original.task(p).update(dependsOn=[]))]:
        altered = copy.deepcopy(current); edit(altered)
        rejects(name, lambda altered=altered: registered_plan(before, altered))
    original.write(out / 'approval-self-test.json', dict(status='PASS', cases=controls, positiveControls=2))
    return controls


def main():
    assert sys.argv[1:] in [[], ['--self-test']], 'Unknown argument'
    out = Path(tempfile.mkdtemp(prefix='run-', dir=ROOT / 'artifacts/engine-functional/R16/P85-01'))
    controls = self_test(out)
    if sys.argv[1:]:
        print(json.dumps(dict(status='PASS', originalControls=18, approvedControls=len(controls), path=str(out))))
        return 0
    assembly = ApprovedAssembly(out)
    cases = []
    def case(identifier, observe):
        try: item = dict(id=identifier, status='PASS', details=observe())
        except Exception: item = dict(id=identifier, status='FAIL', error=traceback.format_exc())
        cases.append(item)
        original.write(out / (identifier + '.json'), item)
        print(identifier + ': ' + item['status'], flush=True)
    case('P85-01-C1', lambda: dict(studio=assembly.studio(['input']), native=assembly.native('nativeInputs'), font=assembly.metrics()))
    case('P85-01-C2', assembly.current_c2)
    case('P85-01-C3', lambda: dict(studio=assembly.studio(['input', 'scenes', 'source']), native=assembly.native('nativeScenes'), font=assembly.metrics()))
    case('P85-01-C4', lambda: dict(component=assembly.metrics(), resources=assembly.resource_gap()))
    changed = [p for p, h in assembly.bindings.items() if original.digest(p) != h]
    # The complete plan is checked live above, then bound as an immutable
    # execution snapshot: accepting this result necessarily edits its own
    # status/evidence metadata. Product/source/criteria bindings stay live.
    plan_hash = assembly.bindings.pop(str(original.PLAN.resolve()))
    snapshot = out / 'plan-at-execution.json'
    snapshot.write_bytes(original.PLAN.read_bytes())
    assembly.bind(snapshot, plan_hash)
    board = ROOT / 'lib/roadmap.ts'
    board_hash = assembly.bindings.pop(str(board.resolve()))
    board_snapshot = out / 'roadmap-at-execution.ts'
    board_snapshot.write_bytes(board.read_bytes())
    assembly.bind(board_snapshot, board_hash)
    report = dict(version='engine-functional-evidence/1', plan='engine-functional-r11-r18/1',
        round='R16', identity='r16-game-ui-audio/1', task='P85-01',
        scope='FOUR_ORIGINAL_UI_CASES_OWNER_APPROVED_CURRENT_C2_HISTORICAL_FAILURES_RETAINED',
        status='PASS' if all(c['status'] == 'PASS' for c in cases) and not changed else 'FAIL',
        cases=cases, failures=[c for c in cases if c['status'] != 'PASS'], skips=[], changedInputs=changed,
        hashes=assembly.bindings, sourceSnapshots={},
        artifactHashes={str(p): original.digest(p) for p in out.iterdir() if p.is_file()},
        command=['python', '-X', 'utf8', 'scripts/engine/check-p85-ui-approved.py'],
        versions=dict(python=sys.version), qualification='NOT_RUN', ownerDecision=assembly.policy['ownerDecision'],
        administrativePlanInput=dict(path=str(original.PLAN), sha256=plan_hash, snapshot=str(snapshot),
            checkedLiveAndUnchanged=True, disposition='Execution snapshot; subsequent acceptance metadata is separately verified.'),
        administrativeBoardInput=dict(path=str(board), sha256=board_hash, snapshot=str(board_snapshot),
            checkedLiveAndUnchanged=True, disposition='Execution snapshot; exact progress/title metadata edit verified at acceptance.'),
        scopedHistoricalProjections=assembly.projections,
        formalProgressAtExecution='32/48;R16accepted2/6;P85-01ACTIVE;formalPlanCasesNOT_RUN')
    original.write(out / 'result.json', report)
    print(json.dumps(dict(path=str(out / 'result.json'), status=report['status'], cases=[c['status'] for c in cases], bindings=len(report['hashes']), changedInputs=len(changed))))
    return 0 if report['status'] == 'PASS' else 1


if __name__ == '__main__':
    raise SystemExit(main())
