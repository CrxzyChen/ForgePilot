"""Register verified delivery scope and a delivery-first queue, not formal progress."""
import copy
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


def write(p, value):
    Path(p).write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


review_path = Path(sys.argv[1]).resolve()
review = read(review_path)
assert review['status'] == 'PASS_ORIGINAL_DELIVERY_REPORT_CASE' and review['case'] == 'P89-02-C4'
assert review['dimensions'] == {'delivery': 'PASS'} and review['failures'] == review['skips'] == []
assert len(review['controls']) == 14 and all(c['status'] == 'REJECTED' for c in review['controls'])
for path, digest in review['bindings'].items():
    assert sha(path) == digest, path
prepared = read(review['prepared']['path'])
assert sha(review['prepared']['path']) == review['prepared']['sha256']
for name, snapshot in prepared['snapshots'].items():
    assert sha(ROOT / name) == snapshot['sha256'], 'SOURCE_CHANGED_BEFORE_REGISTRATION:' + name
out = Path(tempfile.mkdtemp(prefix='registered-', dir=review_path.parent.parent))
changes = []


def save(name, value=None, raw=None):
    path = ROOT / name
    before = None
    if path.exists():
        target = out / path.name
        target.write_bytes(path.read_bytes())
        before = {'path': str(target), 'sha256': sha(target)}
    if raw is not None:
        path.write_bytes(raw)
    else:
        write(path, value)
    changes.append({'path': str(path), 'before': before, 'afterSha256': sha(path)})


protected = {name: sha(ROOT / name) for name in ['lib/roadmap.ts', 'docs/design/ENGINE-FUNCTIONAL-PLAN.json',
    'docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json', 'docs/testing/R16-MEMORY-ACCEPTANCE-AMENDMENT.json',
    'docs/design/R17-AUTHORING-CONTRACT-v1.json', 'docs/design/R18-COMBINED-CONTRACT-v1.json']}
entry = {'path': str(review_path), 'sha256': sha(review_path), 'status': review['status'], 'case': review['case'],
    'summary': review['summary'], 'qualification': 'NOT_RUN', 'formalAdmission': False}
for name, key in [('docs/testing/R17-CURRENT-DELIVERY-MATRIX.json', 'matrix'), ('docs/testing/R17-DEVELOPER-DELIVERY-GUIDE.json', 'guide')]:
    assert not (ROOT / name).exists()
    artifact = review[key]
    assert sha(artifact['path']) == artifact['sha256']
    save(name, raw=Path(artifact['path']).read_bytes())
status_path = 'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json'
status = read(ROOT / status_path)
old_cases = copy.deepcopy(status['cases'])
case = next(c for c in status['cases'] if c['id'] == 'P89-02-C4')
assert case['independentConstructionStatus'] == 'NOT_RUN'
case['independentConstructionStatus'] = 'PASS_DELIVERY_REPORT_SCOPE'
case['support'].append('finalDeliveryReport')
case['executionEvidence'] = entry
case['remaining'] = 'Delivery reporting complete. Current-source whole-round function/performance admission, R16 dependency and owner confirmation remain separate.'
status['currentFinalDeliveryCase'] = entry
status['support']['finalDeliveryReport'] = {'receipt': str(review_path), 'receiptSha256': entry['sha256'],
    'caseSupport': ['P89-02-C4'], 'status': entry['status'], 'scope': case['remaining'], 'qualification': 'NOT_RUN', 'formalAdmission': False}
summary = status['currentFunctionalCaseSummary']
assert summary['totalExecutedOriginalCases'] == 21
summary['deliveryReportCasesExecuted'] = 1
summary['totalExecutedOriginalCases'] = 22
summary['remainingOriginalCases'] = ['P89-02-C1', 'P89-02-C2']
summary['sourceApplicability'] += ' P89-02-C4 reconciles delivery reporting with 1705 product-source epochs and 38 differences explicit; it does not readmit historical functional execution.'
assert [c for c in old_cases if c['id'] != 'P89-02-C4'] == [c for c in status['cases'] if c['id'] != 'P89-02-C4']
assert all(a['formalStatus'] == b['formalStatus'] for a, b in zip(old_cases, status['cases'], strict=True))
save(status_path, status)

queue_path = 'docs/testing/ENGINE-DELIVERY-QUEUE-v1.json'
queue = read(ROOT / queue_path)
original_external = copy.deepcopy(queue['externalConditions'])
queue['currentR17FinalDeliveryCase'] = entry
focus = queue['deliveryFocus']
focus['r17ExecutedOriginalCriteria'] = 22
focus['currentR17FinalDeliveryCase'] = entry
focus['newProductImplementationThisReview'] = False
next_action = ('Finish delivery-critical qualification rather than extending isolated optimizations. First close the independent active-memory calibration method for R16/R17; '
    'do not fit tolerances to failed active qualification samples. In parallelizable independent scope, use the current repaired candidate for a bounded host/frame diagnostic only when source changes justify it; '
    'the earlier27.5ms host median is before the private-port repair and is not a current result. Freeze fullframe/input/observer profile and exact720p workload before numerical qualification. '
    'Refresh only affected original functional assertions against the stable candidate, then assemble R17 C1/C2 and R18 remaining qualification cases. '
    'Do not add the proposed private-label micro-optimization without evidence it prevents meeting a delivery budget. Do not repeat unchanged long tests or resume deferred devices.')
focus['nextAction'] = next_action
focus['priorityOrder'] = [
    {'order': 1, 'deliverable': '独立内存趋势校准与容量资格', 'cases': ['P86-02-C2', 'P89-02-C2', 'P90-02-C4', 'P91-01-C3'],
     'missingDevelopment': '活动/对照参考与平台、保留资源容量依据尚未闭环；先冻结有依据的方法与容差，再对独立运行资格判定。仅重现的容量或生命周期缺陷触发产品修复。',
     'state': 'MISSING_CALIBRATION', 'stopCondition': '资源退休、原峰值、完整进程范围和独立有界趋势分别有证据；不得将正增长直接判成泄漏或拟合通过容差。'},
    {'order': 2, 'deliverable': '当前候选版本的端到端性能与测量接线', 'cases': ['P89-02-C2', 'P90-02-C4', 'P91-02-C1', 'P91-02-C3', 'P92-01-C4'],
     'missingDevelopment': 'R17各入口/类别尾延迟资格；R18真实720p整帧、物理输入、CPU/GPU呈现关联及观察器方法闭环。根据当前测量修复实际瓶颈，保留逐Tick顺序和UI确认。',
     'state': 'INCOMPLETE', 'stopCondition': '当前构建按冻结规模和方法逐项得出结论；GPU暂缓部分单列，CPU片段或低分辨率结果不得代替整帧资格。'},
    {'order': 3, 'deliverable': '稳定候选版本的原案例与正式依赖收口', 'cases': ['P89-02-C1', 'P89-02-C2', 'P92-02-C1', 'P92-02-C2'],
     'missingDevelopment': '只重验源码变化真正影响的功能/负例/生命周期断言，拼合剩余原案例。R17/R18交付报告已完成各自范围；正式依赖仍须按R16→R17→R18通过。',
     'state': 'DEPENDENT_ON_QUALIFICATION', 'stopCondition': '零必测失败/忽略、适用性明确且原前置通过后才更新正式看板。'}]
focus['alreadyCompletedDoNotRepeat'].append('R17 P89-02-C4六能力/五层交付报告、开发指南和14个拒绝控制已核验；不重复文档收口来替代剩余功能/性能资格。')
queue['completedScopedWork'].append({'case': 'P89-02-C4', 'scope': 'DELIVERY_REPORT_ONLY', 'evidence': entry})
for row in queue['queue']:
    if row['id'] == 'original-case-closure':
        row['currentExecutedOriginalCriteria'] = 22
        row['currentDeliveryReport'] = entry
        row['firstAction'] = 'R17 C3 evidence audit and C4 delivery report are complete in scope. Remaining C1/C2 require stable-candidate functional applicability and numerical qualification. Refresh only affected assertions; no unchanged evidence-graph audit or wholesale functional rerun.'
    elif row['id'] == 'studio-frame-commit-association':
        row['firstAction'] = next_action
    elif row['id'] == 'r18-integrated-journey-and-qualification':
        row['deliverable'] = '已完成九次创作旅程与六场景60分钟功能长测；继续缺失的驻留、整帧、物理输入、观察器和当前源码资格，最后关闭整轮案例。'
closure = queue['deliveryClosure']
closure['date'] = '2026-10-17'
closure['whyUnchanged'][2] = 'R17 has22/24 original criteria recorded in distinct scopes, including C3 evidence audit and C4 delivery report. Historical functional evidence retains source-era applicability. C1/C2 and the formal R16 dependency remain.'
for row in closure['remainingAcceptance']:
    if row['round'] == 'R17':
        row['cases'] = ['P89-02-C1', 'P89-02-C2']
        row['missing'] = ['Stable-candidate functional/negative/lifecycle applicability and whole-round numerical qualification.', 'Formal R16 dependency and separate owner confirmation. C3/C4 reporting scopes are complete, not functional/performance readmission.']
triage = queue['currentDeliveryTriage']
triage['date'] = '2026-10-17'
triage['independentScopedCases']['R17'] = '22/24'
triage['independentScopedCases']['R18'] = '17/24'
triage['completedThisTurn'] = {'item': 'R17原交付报告案例P89-02-C4：六能力/五层、当前适用性、开发指南与14拒绝控制', 'evidence': entry}
triage['executionPolicy'] = ['内存方法与资格优先；不新增无关功能或无当前瓶颈依据的小优化。',
    '当前候选版本的端到端测量只在修复或缺口明确时执行；不得用历史27.5ms或局部计数宣称当前60Hz。',
    '复用已完成的九次旅程、六场景长测和交付报告，只重验受源码变化影响的原断言。',
    '第二音频输出与管理员GPU采集继续暂缓；真实192DPI当前不可用，保持单列。']
for row in triage['remainingSubstantiveWork']:
    if row['kind'] == 'FINAL_ACCEPTANCE':
        row['item'] = 'Close R16 original audio/integration/performance obligations, then R17 P89-02-C1/C2 and R18 seven remaining original criteria, preserving source applicability and formal dependency order.'
assert queue['externalConditions'] == original_external and focus['formalProgress']['accepted'] == 33
save(queue_path, queue)

doc_path = 'docs/rounds/ROUND-17-STUDIO-AI-DELIVERY.md'
doc = (ROOT / doc_path).read_text(encoding='utf-8')
old = '当前容量限制仍实际生效；分页/资产分离等修订目标尚不能视为已交付。原正式前置依赖与案例不变。'
assert old in doc
doc = doc.replace(old, '容量、分页及资产分离的实际支持范围见下列交付矩阵与版本化实施证据；不把规划目标或历史执行直接当作当前整轮交付。原正式前置依赖与案例不变。')
heading, rest = doc.split('\n\n', 1)
note = ('2026-10-17：原交付报告案例 **P89-02-C4** 已完成限定范围核验；R17原案例范围记录 **22/24**，剩余C1整轮功能适用性与C2工作量/性能资格。'
    '六类能力按内部、编译准入、guest、Studio、Player五层分别列出；1705个产品源码历史绑定中38个变化明确保留，191份历史失败记录不改写。'
    '14项损坏报告拒绝控制通过。正式仍为 **0/6**、总进度 **33/48**；R16依赖、完整性能与负责人确认未完成。'
    '\n\n见[交付矩阵](../testing/R17-CURRENT-DELIVERY-MATRIX.json)、[开发指南](../testing/R17-DEVELOPER-DELIVERY-GUIDE.json)及'
    f'[核验记录](../../{review_path.relative_to(ROOT).as_posix()})。')
save(doc_path, raw=(heading + '\n\n' + note + '\n\n' + rest).encode('utf-8'))
for path, digest in review['bindings'].items():
    assert sha(path) == digest, path
for path, digest in protected.items():
    assert sha(ROOT / path) == digest, path
for change in changes:
    assert sha(change['path']) == change['afterSha256']
assert read(ROOT / status_path)['currentFunctionalCaseSummary']['totalExecutedOriginalCases'] == 22
assert read(ROOT / queue_path)['deliveryFocus']['r17ExecutedOriginalCriteria'] == 22
write(out / 'registration.json', {'status': 'PASS', 'review': entry, 'changes': changes, 'protected': protected,
    'boundFiles': len(review['bindings']), 'unchangedOtherR17Cases': 23, 'r17ScopedCriteria': '22/24', 'formalProgress': '33/48',
    'registrar': {'path': str(Path(__file__).resolve()), 'sha256': sha(__file__)},
    'preservedPrewriteFailure': {'path': str(out.parent / 'registered-74z8kuyt/failure.json'),
        'sha256': sha(out.parent / 'registered-74z8kuyt/failure.json'),
        'executedSource': {'path': str(out.parent / 'registered-74z8kuyt/failed-register.py'), 'sha256': sha(out.parent / 'registered-74z8kuyt/failed-register.py')}},
    'baseline': {'path': str(out.parent / 'baseline-bxh8oybf/result.json'), 'sha256': sha(out.parent / 'baseline-bxh8oybf/result.json')},
    'qualification': 'NOT_RUN', 'formalAdmission': False})
print(json.dumps({'registration': str(out / 'registration.json'), 'r17ScopedCriteria': '22/24', 'formalProgress': '33/48', 'changedFiles': len(changes)}))
