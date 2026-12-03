"""Register only independently verified P92-02-C3 evidence scope."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8-sig'))


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def write(path, value):
    Path(path).write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def main():
    receipt_path = Path(sys.argv[1]).resolve()
    receipt = read(receipt_path)
    assert receipt['status'] == 'PASS_ORIGINAL_EVIDENCE_AUDIT_CASE' and receipt['case'] == 'P92-02-C3'
    assert receipt['dimensions'] == {'evidence': 'PASS'} and len(receipt['controls']) == 19
    assert all(c['status'] == 'REJECTED' for c in receipt['controls'])
    assert receipt['failures'] == receipt['skips'] == [] and receipt['qualification'] == 'NOT_RUN' and receipt['formalAdmission'] is False
    for path, digest in receipt['bindings'].items():
        assert sha(path) == digest, path
    audit = read(receipt['sourceAudit']['path'])
    # The verifier hashed every binding. Registration rejects any subsequent
    # filesystem change; it does not unnecessarily hash the entire graph again.
    for path, recorded in audit['fileStats'].items():
        p = Path(path)
        assert p.is_file() and [p.stat().st_size, p.stat().st_mtime_ns] == recorded, path
    status_path = ROOT / 'docs/testing/R18-INDEPENDENT-CONSTRUCTION-STATUS.json'
    queue_path = ROOT / 'docs/testing/ENGINE-DELIVERY-QUEUE-v1.json'
    status, queue = read(status_path), read(queue_path)
    assert sha(status_path) == audit['snapshot']['sha256'], 'STATUS_CHANGED_SINCE_AUDIT'
    formal = status['formalProgress']
    protected = {str(ROOT / p): sha(ROOT / p) for p in [
        'lib/roadmap.ts', 'docs/design/ENGINE-FUNCTIONAL-PLAN.json', 'docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json',
        'docs/design/R18-COMBINED-CONTRACT-v1.json', 'docs/testing/R16-MEMORY-ACCEPTANCE-AMENDMENT.json']}
    ref = {'path': str(receipt_path), 'sha256': sha(receipt_path), 'status': receipt['status'],
           'originalCase': receipt['case'], 'summary': receipt['summary'], 'negativeControls': 19,
           'qualification': 'NOT_RUN', 'formalAdmission': False, 'scope': receipt['scope']}
    target = next(c for c in status['originalCases'] if c['id'] == 'P92-02-C3')
    assert target['status'] == target['currentExecution']['status'] == 'NOT_RUN'
    target['currentExecution'] = {'status': 'PASS_EVIDENCE_AUDIT_SCOPE', 'dimensions': {'evidence': 'PASS'},
        'evidence': [{'path': str(receipt_path), 'sha256': sha(receipt_path)}],
        'remaining': 'None in this evidence-only case. Source changes remain explicit and do not readmit historical functional/performance results. Numeric qualification, whole-round dependencies and delivery owner confirmation remain separate.',
        'qualification': 'NOT_RUN', 'formalAdmission': False}
    status['currentEvidenceAcceptanceAudit'] = ref
    counts = status['currentOriginalCriteriaSummary']
    assert counts['executedOriginalCriteria'] == 15
    counts['executedOriginalCriteria'] = 16
    counts['evidenceAuditCriteriaExecuted'] = 1
    counts['executedEvidenceAuditCaseIds'] = ['P92-02-C3']
    counts['sourceApplicability'] = 'Prior15criteria retain recorded source scopes. P92-02-C3 explicitly audits current file identities versus historical inputs; it does not readmit changed functional/performance scope.'
    queue['currentR18EvidenceAcceptanceAudit'] = ref
    row = next(r for r in queue['deliveryClosure']['remainingAcceptance'] if r['round'] == 'R18')
    assert 'P92-02-C3' in row['cases'] and row['scopedExecuted'] == 15
    row['cases'].remove('P92-02-C3'); row['scopedExecuted'] = 16
    queue['deliveryClosure']['whyUnchanged'][3] = 'R18 has16/24 scoped original criteria, including evidence audit and qualification-refusal behavior. Numerical qualification, complete observer/default-path coverage and final delivery acceptance remain. Prior scopes retain explicit source-era limitations.'
    queue['closeoutCaseScopeCorrection']['cases']['P92-02-C3']['status'] = 'PASS_EVIDENCE_AUDIT_SCOPE'
    queue['closeoutCaseScopeCorrection']['cases']['P92-02-C3']['evidence'] = ref
    assert status['formalProgress'] == formal and sum(c['currentExecution']['status'].startswith('PASS') for c in status['originalCases']) == 16
    out = Path(tempfile.mkdtemp(prefix='registration-', dir=receipt_path.parent.parent))
    changes = []
    for path, data in [(status_path, status), (queue_path, queue)]:
        (out / path.name).write_bytes(path.read_bytes())
        write(path, data)
        changes.append({'path': str(path), 'beforeSha256': sha(out / path.name), 'afterSha256': sha(path)})
    doc = ROOT / 'docs/rounds/ROUND-18-ENGINE-QUALIFICATION.md'
    (out / doc.name).write_bytes(doc.read_bytes())
    heading, rest = doc.read_text(encoding='utf-8').split('\n\n', 1)
    note = ('2026-10-17 原案例证据核对：P92-02-C3 已通过独立证据维度核验，R18 范围计数由 15/24 增至 16/24；'
            '正式仍为 0/6，总体 33/48。原始失败、忽略及源码变化均保留，历史功能结果没有因此升级为当前修订通过。'
            f'见[证据核对结果](../../{receipt_path.relative_to(ROOT).as_posix()})。'
            '剩余原案例为 P90-02-C4、P91-01-C3、P91-02-C1/C3、P92-01-C4、P92-02-C1/C2/C4。')
    doc.write_text(heading + '\n\n' + note + '\n\n' + rest, encoding='utf-8')
    changes.append({'path': str(doc), 'beforeSha256': sha(out / doc.name), 'afterSha256': sha(doc)})
    for path, digest in protected.items():
        assert sha(path) == digest, path
    record = {'identity': 'r18-evidence-acceptance-registration/1', 'review': ref, 'changes': changes,
              'protected': protected, 'scopedOriginalCases': 16, 'formalProgress': '33/48',
              'qualification': 'NOT_RUN', 'formalAdmission': False}
    record['preservedAuditAttempts'] = []
    for relative, reason in [
        ('run-5_ncfvwq/result.json', 'Original filename grammar omitted19addressed root references; its281-report scope cannot admit the original case.'),
        ('verified-w78i22g5/record.json', 'Initial14control verification covered that incomplete grammar only; superseded, not used for case admission.'),
        ('run-h7ofqgaw/result.json', 'Expanded audit failed on2555incorrect repository-relative resolutions. Frozen producer-specific roots resolve these; original failed record retained.'),
    ]:
        path = receipt_path.parent.parent / relative
        record['preservedAuditAttempts'].append({'path': str(path), 'sha256': sha(path), 'recordedStatus': read(path)['status'], 'applicability': reason})
    write(out / 'record.json', record)
    print(json.dumps({'registration': str(out / 'record.json'), 'scopedOriginalCases': 16, 'formalProgress': '33/48'}))


if __name__ == '__main__':
    main()
