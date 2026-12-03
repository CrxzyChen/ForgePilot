"""Register verified eighteen-cell timing without closing original cases."""
import copy
import hashlib
import json
from pathlib import Path
import shutil
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]


def read(path):
    return json.loads(Path(path).read_text(encoding='utf8'))


def ref(path):
    path = Path(path).resolve()
    with path.open('rb') as stream:
        digest = hashlib.file_digest(stream, 'sha256').hexdigest()
    return dict(path=str(path), sha256=digest)


def bound(value):
    assert ref(value['path']) == value, value['path']


def write(path, value):
    Path(path).write_text(json.dumps(value, indent=2, ensure_ascii=False) + '\n', encoding='utf8')


def main():
    assembly_path, tail_path, controls_path = [Path(p).resolve() for p in sys.argv[1:4]]
    report, tail, controls = map(read, (assembly_path, tail_path, controls_path))
    assert report['status'] == 'SCOPED_CURRENT_ORDINARY_APPROVAL_18_CELLS_VERIFIED'
    assert tail['status'] == 'SCOPED_CURRENT_18_CELL_TAILS_RECONCILED'
    assert tail['verification'] == ref(assembly_path)
    assert tail['coverage'] == report['coverage'] and tail['aboveReferenceP95'] == report['aboveReferenceP95']
    for value in (report, tail):
        assert value['qualification'] == 'NOT_RUN' and value['formalAdmission'] is False
    for key in ('assembler', 'originalAssemblyChecks', 'retained2', 'current16', 'profile', 'prepared'):
        bound(report[key])
    bound(tail['analysisScript'])
    assert controls['status'] == 'PASS' and controls['failures'] == controls['skips'] == []
    assert len(controls['cases']) == 26 and sum(c['expectedRejection'] for c in controls['cases']) == 23
    assert all(c['status'] == 'PASS' for c in controls['cases'])
    for binding in controls['bindings']:
        bound(binding)
    assert report['assembler'] in controls['bindings']
    coverage = report['coverage']
    assert coverage['cells'] == 18 and coverage['forward'] == coverage['verifiedUndos'] == 15552
    assert coverage['actions'] == 108864 and coverage['measuredGroups'] == 1008
    assert coverage['requiredSkips'] == coverage['pilotGroups'] == 0
    assert len(tail['measuredActionsAboveReference']) == sum(
        d['metrics']['secondAnimationFrameMs']['aboveReference']
        for d in report['distributions'] if d['phase'] == 'measured')
    for matrix_ref, exit_ref in zip(report['rawMatrices'], report['driverExits']):
        bound(matrix_ref)
        bound(exit_ref)
        matrix, driver = read(matrix_ref['path']), read(exit_ref['path'])
        assert matrix['status'] == 'COLLECTED_PREVIEW_CLEANUP_REPLAY_REQUIRES_REVIEW'
        assert matrix['changedInputs'] == [] and driver['exitCode'] == 0 and driver['signal'] is None
        for path, digest in matrix['bindings'].items():
            assert ref(path)['sha256'] == digest, path
    protected_paths = ['lib/roadmap.ts', 'docs/design/ENGINE-FUNCTIONAL-PLAN.json',
                       'docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json', 'docs/testing/R16-MEMORY-ACCEPTANCE-AMENDMENT.json']
    protected = [ref(ROOT / p) for p in protected_paths]
    status_path = ROOT / 'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json'
    cases_path = ROOT / 'docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json'
    status, cases = read(status_path), read(cases_path)
    assert status['qualification'] == cases['qualification'] == 'NOT_RUN'
    assert status['formalAdmission'] is cases['formalAdmission'] is False
    assert len(cases['cases']) == 24
    invariants = [{k: copy.deepcopy(c[k]) for k in ('id', 'remaining', 'mappingStatus', 'formalStatus', 'formalAdmission')}
                  for c in cases['cases']]
    original_execution = copy.deepcopy(cases['executionState'])
    out = Path(tempfile.mkdtemp(prefix='full-registration-', dir=assembly_path.parent.parent))
    shutil.copyfile(status_path, out / 'status-before.json')
    shutil.copyfile(cases_path, out / 'cases-before.json')
    evidence = cases['currentOrdinaryApprovalEvidence']
    evidence['previousReconciliationSnapshot'] = ref(out / 'cases-before.json')
    evidence['references']['ordinaryApprovalFullTiming'] = ref(assembly_path) | dict(
        status=report['status'], qualification='NOT_RUN', formalAdmission=False)
    cases['references']['ordinaryApprovalFullTiming'] = copy.deepcopy(evidence['references']['ordinaryApprovalFullTiming'])
    profile = read(report['profile']['path'])
    order = [dict(repetition=r, preset=p, captureMode=m) for r in profile['repetitions']
             for p in profile['presets'] for m in (profile['modes'][::-1] if r == 2 else profile['modes'])]
    assert {tuple(c[k] for k in ('repetition', 'preset', 'captureMode')) for c in report['cells']} == {
        tuple(c[k] for k in ('repetition', 'preset', 'captureMode')) for c in order}
    evidence['currentTimingCells'], evidence['missingCurrentTimingCells'] = order, []
    evidence['tailAnalysis'], evidence['assemblyControls'] = ref(tail_path), ref(controls_path)
    evidence['verifier'] = ref(__file__)
    evidence['findings'] = [
        'Current approval isolation, complete GUI review, authority and capacity evidence retains its original verified scope.',
        'All original18 timing cells now have current repaired-build evidence: retained2 plus newly verified16, with exact source/build/tool/machine and paired operation equivalence. No completed pair was repeated.',
        f"All1008measured groups preserve100samples each; above-reference P95 entries={len(report['aboveReferenceP95'])}. All{len(tail['measuredActionsAboveReference'])}individual slow actions are retained in the linked analysis.",
        'Two separately completed batches are not an uninterrupted run. Common mode remains instrumented; paired differences are descriptive, not causal overhead subtraction.',
        'Physical input/compositor responsiveness, memory calibration, other original-case requirements and formal round dependencies remain separate. Historical failures remain preserved.']
    for case in cases['cases']:
        if case['id'] in ('P89-02-C2', 'P89-02-C3'):
            if 'ordinaryApprovalFullTiming' not in case['evidence']:
                case['evidence'].append('ordinaryApprovalFullTiming')
            links = evidence['scopedCaseLinks'][case['id']]
            if 'ordinaryApprovalFullTiming' not in links:
                links.append('ordinaryApprovalFullTiming')
            case['reconciliation'] += (
                f" 普通审批修复后的18组计时已完整核验：保留2组并补齐16组，15552次修改/撤销、108864操作、1008测量组，零必测跳过；"
                f"原1秒参考P95超限{len(report['aboveReferenceP95'])}项，逐样本超限{len(tail['measuredActionsAboveReference'])}项全部保留。"
                '实际源/构建/工具/机器与配对等价已核对；两批并非连续单次运行，历史失败不移除。物理输入/呈现、内存、其他范围及正式依赖未因此关闭。')
    assert invariants == [{k: c[k] for k in row} for c, row in zip(cases['cases'], invariants)]
    assert cases['executionState'] == original_execution
    write(cases_path, cases)
    record = dict(status='SCOPED_CURRENT_ORDINARY_APPROVAL_FULL_TIMING_REGISTERED',
        registrationScript=ref(__file__), verification=ref(assembly_path), tailAnalysis=ref(tail_path),
        assemblyControls=ref(controls_path), coverage=coverage, aboveReferenceP95=report['aboveReferenceP95'],
        slowActions=len(tail['measuredActionsAboveReference']), summaries=tail['summaries'],
        statusBefore=ref(out / 'status-before.json'), casesBefore=ref(out / 'cases-before.json'), casesAfter=ref(cases_path),
        historicalFailure=ref(ROOT / 'artifacts/engine-functional/r17-current-capture-qualification/assembled-9qsc3pmc/verification.json'),
        protected=protected, preservedOriginalCases=24, promotedOriginalCases=0,
        qualification='NOT_RUN', formalAdmission=False)
    record_path = out / 'record.json'
    write(record_path, record)
    status['currentOrdinaryApprovalFullTiming'] = dict(status=record['status'], record=ref(record_path),
        coverage=coverage, aboveReferenceP95=len(report['aboveReferenceP95']), slowActions=record['slowActions'],
        qualification='NOT_RUN', formalAdmission=False)
    remainder = status['currentOrdinaryApprovalRemainder']
    remainder['executionStart'] = remainder['record']
    remainder.update(status='SCOPED_ORDINARY_APPROVAL_REMAINDER_MEASURED', record=ref(record_path),
                     verification=report['current16'], coverage=read(report['current16']['path'])['coverage'])
    status['currentOriginalCaseAssembly']['sha256'] = ref(cases_path)['sha256']
    status['next'] = ('Current ordinary approval18-cell timing is measured and every slow action retained. '
        'Use linked tail evidence to select any justified repair; do not repeat unchanged timing cells. '
        'Continue original observer/internal-phase, input and memory requirements with their own frozen scope; '
        'this scoped timing does not prove physical input/compositor or whole-round qualification. '
        'GPU and second physical audio remain owner-deferred; formal33/48 and round dependencies remain unchanged.')
    write(status_path, status)
    for value in protected:
        bound(value)
    assert read(cases_path)['executionState'] == original_execution
    print(json.dumps(dict(record=ref(record_path), status=record['status'], coverage=coverage,
                         aboveReferenceP95=len(report['aboveReferenceP95']), slowActions=record['slowActions'], promotedOriginalCases=0)))


if __name__ == '__main__':
    main()
