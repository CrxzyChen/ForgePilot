"""Register verified original evidence-audit scope without promoting formal tasks."""
import hashlib
import json
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r17-evidence-acceptance'
RECEIPT = BASE / 'admission-ooc4pj35/record.json'


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def read(path):
    return json.loads(path.read_text(encoding='utf-8'))


def main():
    receipt = read(RECEIPT)
    assert receipt['status'] == 'PASS_ORIGINAL_EVIDENCE_AUDIT_CASE'
    assert receipt['case'] == 'P89-02-C3'
    assert receipt['failures'] == [] and receipt['skips'] == []
    assert receipt['qualification'] == 'NOT_RUN' and receipt['formalAdmission'] is False
    assert len(receipt['originalControls']) == 9 and len(receipt['independentControls']) == 5
    for path, expected in receipt['bindings'].items():
        assert sha(Path(path)) == expected, path
    protected = {
        'lib/roadmap.ts': '328db984ecd387281d00a7bc67c1ac61ab249c22df2dbbc2f111f1be552aad9e',
        'docs/design/ENGINE-FUNCTIONAL-PLAN.json': 'e0c5b07fae2c5dbe08a896b5996303077847919bf235e5fc299e107152cac8bd',
        'docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json': '17235509eff96614c912684c8725bfc89ac75b45ba06132bd52a8b8ae0fe4669',
        'docs/testing/R16-MEMORY-ACCEPTANCE-AMENDMENT.json': '36808b6572cf7e908f9880e329fa0ce9cbd4cff53028d4b78e333b5c4f662b65',
        'docs/design/R18-COMBINED-CONTRACT-v1.json': '5cf2f0169c7d638567a7271fca6cd7370e6aaf5e31e4720a9b5516354b79238e',
    }
    for path, expected in protected.items():
        assert sha(ROOT / path) == expected, path
    status_path = ROOT / 'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json'
    queue_path = ROOT / 'docs/testing/ENGINE-DELIVERY-QUEUE-v1.json'
    status, queue = read(status_path), read(queue_path)
    r18 = read(ROOT / 'docs/testing/R18-INDEPENDENT-CONSTRUCTION-STATUS.json')
    assert r18['currentOriginalCriteriaSummary']['executedOriginalCriteria'] == 15
    original_cases = [(c['id'], c['scenario'], c['expected'], c['formalStatus']) for c in status['cases']]
    assert len(original_cases) == 24 and all(c[3] == 'NOT_RUN' for c in original_cases)
    original_failures = status['preservedFailures']
    ref = {'path': str(RECEIPT), 'sha256': sha(RECEIPT)}
    entry = {**ref, 'status': receipt['status'], 'originalCase': receipt['case'],
             'summary': receipt['summary'], 'independentFilesVerified': receipt['independentFilesVerified'],
             'negativeControls': 14, 'qualification': 'NOT_RUN', 'formalAdmission': False,
             'scope': 'Original evidence-audit case only. Twenty prior executed criteria keep their recorded source scopes; 16 changed current inputs are explicit, not refreshed functional passes. Historical failures remain evidence, not a current unresolved-defect count.'}
    status['currentEvidenceAcceptanceAudit'] = entry
    status['support']['evidenceAcceptanceAudit'] = {
        'receipt': str(RECEIPT.relative_to(ROOT)).replace('\\', '/'),
        'receiptSha256': ref['sha256'], 'status': receipt['status'],
        'caseSupport': ['P89-02-C3'], 'scope': entry['scope'],
        'qualification': 'NOT_RUN', 'formalAdmission': False,
    }
    case = next(c for c in status['cases'] if c['id'] == 'P89-02-C3')
    case['independentConstructionStatus'] = 'PASS_EVIDENCE_AUDIT_SCOPE'
    if 'evidenceAcceptanceAudit' not in case['support']:
        case['support'].append('evidenceAcceptanceAudit')
    case['executionEvidence'] = ref
    status['currentFunctionalCaseSummary']['remainingOriginalCases'] = ['P89-02-C1', 'P89-02-C2', 'P89-02-C4']
    status['currentFunctionalCaseSummary']['evidenceAuditCasesExecuted'] = 1
    status['currentFunctionalCaseSummary']['totalExecutedOriginalCases'] = 21
    status['currentFunctionalCaseSummary']['sourceApplicability'] = entry['scope']
    status['next'][0] = '前五项20个原案例保留已执行范围和原修订；P89-02-C3证据审计已独立复核，共21/24。仍需P89-02-C1当前适用功能汇总、C2工作量和数值资格、C4依赖满足后的交付结项。16个变化输入不可沿用为当前功能PASS。R18六组60分钟已执行，保留原修订范围；不重复无变化长测。优先完成R16独立有界内存方法，再验证稳定候选的真正缺项。'
    queue['currentR17EvidenceAcceptanceAudit'] = entry
    closure = next(q for q in queue['queue'] if q['id'] == 'original-case-closure')
    closure['currentExecutedOriginalCriteria'] = 21
    closure['currentEvidenceAudit'] = ref
    closure['firstAction'] = 'P89-02-C3 completed in evidence-audit scope; reuse its addressed graph and explicit16changed-input applicability. Remaining original cases are C1/C2/C4. Do not rerun unchanged20criteria or audit graphs; refresh only actually affected assertions for a stable candidate, qualify fixed numerical obligations, then reconcile formal dependencies. Independent R16 bounded-memory method remains first priority.'
    delivery = queue['deliveryClosure']
    delivery['whyUnchanged'][2] = 'R17 has21/24 original criteria executed in distinct contract/baseline/functional/evidence-audit scopes; prior20retain source-era applicability. C1/C2/C4 and R16 formal dependency remain.'
    delivery['whyUnchanged'][3] = 'R18 has15/24 scoped original criteria, including qualification-refusal behavior; numerical qualification, complete observer/default-path coverage and final acceptance remain. Existing six60minute runs retain their recorded source scope.'
    for row in delivery['remainingAcceptance']:
        if row['round'] == 'R17':
            row['cases'] = ['P89-02-C1', 'P89-02-C2', 'P89-02-C4']
            row['scopedExecuted'] = 21
            row['missing'] = ['Current applicable functional reconciliation, whole-round numeric qualification and dependent delivery closure. C3 evidence audit passed; this does not refresh the20prior cases to changed sources.']
        if row['round'] == 'R18':
            row['cases'] = [c for c in row['cases'] if c != 'P91-02-C2']
            row['scopedExecuted'] = 15
    rule = 'P89-02-C3 original evidence-audit scope passed:1585reports,11659addressed links,16178independently hashed files,14negative controls. Preserve191historical FAIL reports and26failure references;16changed current sources remain explicit. R17 scoped21/24 and R18 scoped15/24 do not promote formal33/48.'
    if rule not in queue['rules']:
        queue['rules'].append(rule)
    assert original_cases == [(c['id'], c['scenario'], c['expected'], c['formalStatus']) for c in status['cases']]
    assert original_failures == status['preservedFailures']
    assert delivery['formalTasks']['passed'] == 33 and delivery['formalTasks']['remaining'] == 15
    out = Path(tempfile.mkdtemp(prefix='registration-', dir=BASE))
    before = {}
    for path, data in [(status_path, status), (queue_path, queue)]:
        before[str(path)] = sha(path)
        (out / (path.stem + '-before.json')).write_bytes(path.read_bytes())
        path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
        assert read(path) == data
    for path, expected in protected.items():
        assert sha(ROOT / path) == expected, path
    record = {'identity': 'r17-evidence-acceptance-registration/1', 'status': 'PASS_SCOPED_REGISTRATION',
              'receipt': ref, 'originalCasesPreserved': 24, 'priorExecutedCases': 20,
              'evidenceAuditCases': 1, 'totalScopedCases': 21, 'originalCaseTotal': 24,
              'remainingCases': ['P89-02-C1', 'P89-02-C2', 'P89-02-C4'],
              'before': before, 'after': {str(p): sha(p) for p in [status_path, queue_path]},
              'protected': protected, 'formalTasksPromoted': 0, 'formalProgress': '33/48',
              'qualification': 'NOT_RUN', 'formalAdmission': False, 'failures': [], 'skips': []}
    (out / 'record.json').write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps(record, ensure_ascii=False))
    print(out / 'record.json')


if __name__ == '__main__':
    main()
