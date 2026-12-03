"""Install a verified delivery report and register only its original case scope."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]


def read(p):
    return json.loads(Path(p).read_text(encoding='utf-8-sig'))


def sha(p):
    with Path(p).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def write(p, data):
    Path(p).write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


receipt_path = Path(sys.argv[1]).resolve()
receipt = read(receipt_path)
assert receipt['status'] == 'PASS_ORIGINAL_DELIVERY_REPORT_CASE' and receipt['case'] == 'P92-02-C4'
assert receipt['dimensions'] == {'delivery': 'PASS'}
assert receipt['failures'] == receipt['skips'] == []
assert len(receipt['controls']) == 12 and all(c['status'] == 'REJECTED' for c in receipt['controls'])
for p, digest in receipt['bindings'].items():
    assert sha(p) == digest, p
assert receipt['qualification'] == 'NOT_RUN' and receipt['formalAdmission'] is False
prepared = read(receipt['prepared']['path'])
for name, ref in prepared['snapshots'].items():
    assert sha(ROOT / name) == ref['sha256'], 'SOURCE_METADATA_CHANGED:' + name
protected = {str(ROOT / name): sha(ROOT / name) for name in ['lib/roadmap.ts', 'lib/engine-development.ts',
    'docs/design/ENGINE-FUNCTIONAL-PLAN.json', 'docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json',
    'docs/design/R18-COMBINED-CONTRACT-v1.json', 'docs/testing/R16-MEMORY-ACCEPTANCE-AMENDMENT.json']}
status_path, queue_path = ROOT / 'docs/testing/R18-INDEPENDENT-CONSTRUCTION-STATUS.json', ROOT / 'docs/testing/ENGINE-DELIVERY-QUEUE-v1.json'
status, queue = read(status_path), read(queue_path)
case = next(c for c in status['originalCases'] if c['id'] == 'P92-02-C4')
assert case['currentExecution']['status'] == 'NOT_RUN'
ref = {'path': str(receipt_path), 'sha256': sha(receipt_path), 'status': receipt['status'],
       'case': receipt['case'], 'summary': receipt['summary'], 'qualification': 'NOT_RUN', 'formalAdmission': False}
case['currentExecution'] = {'status': 'PASS_DELIVERY_REPORT_SCOPE', 'caseDimensions': ['delivery'],
    'evidence': [ref], 'remaining': 'Original delivery-report scope complete. Owner confirmation is NOT_CONFIRMED; whole-round qualification and formal dependencies remain. No installation/publication authorization.',
    'sourceApplicability': 'Original matrix execution scopes remain historical.1705bound product inputs were compared and28changes kept explicit; no full current-source capability readmission.'}
summary = status['currentOriginalCriteriaSummary']
assert summary['executedOriginalCriteria'] == 16 and summary['deliveryCriteriaExecuted'] == 1
summary['executedOriginalCriteria'] = 17
summary['deliveryCriteriaExecuted'] = 2
summary['executedDeliveryCaseIds'].append('P92-02-C4')
summary['sourceApplicability'] = 'Prior scopes retain recorded source/build identities. P92-02-C3 audits historical evidence; P92-02-C4 reconciles delivery reporting with current source differences explicit. Neither readmits historical functional/performance evidence.'
status['currentFinalDeliveryCase'] = ref
status['next'].insert(0, 'P92-02-C4 delivery reporting is complete:10features/5layers,24case dispositions,explicit28source changes,formal33/48 and owner NOT_CONFIRMED. Reuse this report; remaining7original cases concern numerical method,residency/performance,default paths and full-round functional/performance acceptance. Do not repeat report or long-run work unchanged.')
queue['currentFinalDeliveryCase'] = ref
queue['deliveryFocus']['r18ExecutedOriginalCriteria'] = 17
queue['deliveryFocus']['newProductImplementationThisReview'] = False
queue['deliveryFocus']['currentFinalDeliveryCase'] = ref
remaining = next(r for r in queue['deliveryClosure']['remainingAcceptance'] if r['round'] == 'R18')
assert remaining['scopedExecuted'] == 16 and 'P92-02-C4' in remaining['cases']
remaining['cases'].remove('P92-02-C4')
remaining['scopedExecuted'] = 17
queue['deliveryClosure']['whyUnchanged'][3] = 'R18 has17/24scoped original criteria, including final delivery reporting. Numerical qualification,complete observer/default-path coverage and whole-round functional/performance acceptance remain. Owner confirmation is separate; historical executions retain explicit source-era limitations.'
queue['closeoutCaseScopeCorrection']['cases']['P92-02-C4'].update(status='PASS_DELIVERY_REPORT_SCOPE', evidence=ref)
assert sum(c['currentExecution']['status'].startswith('PASS') for c in status['originalCases']) == 17
out = Path(tempfile.mkdtemp(prefix='registered-', dir=receipt_path.parent.parent))
changes = []


def replace(path, content):
    old = out / path.name
    old.write_bytes(path.read_bytes())
    path.write_bytes(content)
    changes.append({'path': str(path), 'before': {'path': str(old), 'sha256': sha(old)}, 'afterSha256': sha(path)})


for key, target in [('matrix', 'docs/testing/R18-CURRENT-DELIVERY-MATRIX.json'), ('guide', 'docs/testing/R18-DEVELOPER-DELIVERY-GUIDE.json')]:
    source = Path(receipt[key]['path'])
    assert sha(source) == receipt[key]['sha256']
    replace(ROOT / target, source.read_bytes())
for path, data in [(status_path, status), (queue_path, queue)]:
    replace(path, (json.dumps(data, ensure_ascii=False, indent=2) + '\n').encode('utf-8'))
doc = ROOT / 'docs/rounds/ROUND-18-ENGINE-QUALIFICATION.md'
heading, rest = doc.read_text(encoding='utf-8').split('\n\n', 1)
note = ('2026-10-17 原交付报告案例 P92-02-C4 已通过：10类能力分别列出内部、编译准入、guest、Studio、Player五层；'
        '24个原案例、1705个原矩阵绑定产品输入及28个源码变化均明确列示，12个错误报告负例被拒绝。'
        'R18范围计数由16/24增至17/24；正式仍0/6，总体33/48。负责人确认仍未完成，未授权安装或发布；'
        '历史执行没有升级为当前性能通过。剩余原案例为P90-02-C4、P91-01-C3、P91-02-C1/C3、P92-01-C4、P92-02-C1/C2。'
        f'见[交付报告验收](../../{receipt_path.relative_to(ROOT).as_posix()})。')
replace(doc, (heading + '\n\n' + note + '\n\n' + rest).encode('utf-8'))
for p, digest in protected.items():
    assert sha(p) == digest, p
write(out / 'record.json', {'identity': 'r18-final-delivery-registration/1', 'status': 'PASS', 'review': ref,
    'changes': changes, 'protected': protected, 'formalProgress': '33/48', 'r18ScopedCriteria': 17,
    'qualification': 'NOT_RUN', 'formalAdmission': False, 'source': {'path': str(Path(__file__).resolve()), 'sha256': sha(__file__)}})
print(json.dumps({'registration': str(out / 'record.json'), 'formalProgress': '33/48', 'r18ScopedCriteria': 17}))
