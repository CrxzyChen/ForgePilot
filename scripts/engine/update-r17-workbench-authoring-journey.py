import copy
import hashlib
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
read = lambda p: json.loads(Path(p).read_text(encoding='utf-8-sig'))
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
def write(p, value):
    Path(p).write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
receipt = (ROOT / sys.argv[1]).resolve()
r = read(receipt)
assert r['status'] == 'SCOPED_THREE_PRESET_WORKBENCH_JOURNEYS_RECORDED'
protected = {p: sha(ROOT / p) for p in ['lib/roadmap.ts', 'docs/design/ENGINE-FUNCTIONAL-PLAN.json', 'docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json', 'docs/design/R17-AUTHORING-CONTRACT-v1.json']}
sp = ROOT / 'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json'
ap = ROOT / 'docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json'
wp = ROOT / 'docs/ENGINE-FRAMEWORK-WORKFLOW.md'
for p in [sp, ap, wp]:
    backup = receipt.parent / (p.name + '.before')
    assert not backup.exists()
    backup.write_bytes(p.read_bytes())
s, a = read(sp), read(ap)
old_s, old_a = copy.deepcopy(s), copy.deepcopy(a)
relative = receipt.relative_to(ROOT).as_posix()
key = 'workbenchAuthoringJourney'
support = dict(receipt=relative, receiptSha256=sha(receipt), status='RECORDED', scope=r['scope'], caseSupport=['P88-01-C1', 'P88-02-C1', 'P89-01-C2'], currentWholeRecordedClosure=True, qualification='NOT_RUN', formalAdmission=False)
s['support'][key] = support
a['references'][key] = {k: support[k] for k in ['receipt', 'receiptSha256', 'scope']}
fields = ['presets', 'sourceTransactions', 'reviewedFiles', 'humanApprovals', 'successfulApplyAudits', 'projectReopens', 'guiBuilds', 'nativeReplayTicks', 'portableReplayTicks', 'failureRetention', 'buildMetadataFollowUp', 'scope', 'limitations']
current = dict(path=relative, sha256=sha(receipt), contract=r['contract'], **{k: r[k] for k in fields}, verifiedBindings=len(r['bindings']), corruptionControls=len(r['corruptionControls']), qualification='NOT_RUN', formalAdmission=False)
s['currentWorkbenchAuthoringJourney'] = current
a['latestWorkbenchAuthoringJourney'] = current
for c in s['cases']:
    if c['id'] in support['caseSupport']:
        c['support'].append(key)
for c in a['cases']:
    if c['id'] in support['caseSupport']:
        c['evidence'].append(key)
        c['reconciliation'] += ' 后续 workbenchAuthoringJourney 将原72项语义输入接入真实完整Workbench：生产preload提案，源代码管理卡片发起逐文件完整审阅并应用，每步与独立命令参考副本文件哈希一致且批准/应用各一条人类审计。三个预设各24项后关闭重开，确认内容和应用记录，再由运行菜单运行/暂停/停止、实际构建面板生成Development产物；源码目录临时不可用且无Node/Studio/AI环境下的独立Player24Tick与当前原生会话所选语义组件一致。测试布局二进制路径冲突、遗漏宿主时钟的两轮0/3失败均保留，测试准备修复后同一断言通过。该范围不等于逐域Inspector人工编辑、真实AI对话、完整求解器状态、图像质量或性能资格，原案例状态不提升。'
remaining = '三种预设原72项提案现已通过完整Workbench审阅/应用、项目重开、运行暂停停止、界面Development构建和脱离源码的24Tick独立Player重放。继续完成GPU上传/compute/shadow及后端阶段、完整动态资源归因和文件/字段/上传Tick关联、观察扰动、内存及性能资格；逐域Inspector人工编辑和真实AI对话未由此次自动化覆盖。第二物理音频继续暂缓，R16正式依赖及正式33/48不变。'
a['remainingWork']['system-resource-cost-attribution'] = remaining
for root, field in [(s, 'currentP8802CoverageAudit'), (a, 'latestP8802CoverageAudit')]:
    if field in root:
        root[field]['subsequentWorkbenchAuthoringJourneyEvidence'] = dict(receipt=relative, receiptSha256=sha(receipt), scope=r['scope'])
        for item in root[field]['requirements']:
            if item['id'] == 'system-resource-cost-attribution':
                item['evidence'].append(key)
                item['limitation'] = remaining
s['currentFailureLedger']['subsequentRegisteredEvidence'].append(dict(receipt=relative, receiptSha256=sha(receipt)))
s['next'] = remaining
s['next'] = '先修正实际开发入口构建报告的engineVersion：当前报告使用Electron版本44.1.1，仓库产品版本为0.4.0-preview.1；需核对普通开发/打包入口并冻结针对性失败基线。' + s['next']
a['remainingWork']['development-build-product-version'] = '实际文件入口的Development构建报告engineVersion为Electron 44.1.1，而仓库产品版本为0.4.0-preview.1。main.ts为项目初始化和构建使用app.getVersion()；需核对普通开发/打包入口并修正、验证产品版本元数据，本次旅程不验收该字段。'
# A rebuilt host-clock is separate from the reused Player/runtime and production JS.
affected = []
changed = {str((ROOT / p).resolve()): h for p, h in r['currentArtifacts'].items()}
for name, prior in s['support'].items():
    if name == key or not isinstance(prior, dict) or not prior.get('receipt'):
        continue
    record = read(ROOT / prior['receipt'])
    mismatch = []
    for field in ['hashes', 'bindings', 'sources', 'copied', 'currentArtifacts', 'productChanges']:
        values = record.get(field)
        if not isinstance(values, dict):
            continue
        for p, h in values.items():
            absolute = str((ROOT / p).resolve())
            if absolute in changed and isinstance(h, str) and h != changed[absolute]:
                mismatch.append(dict(path=p, recorded=h, current=changed[absolute]))
    if mismatch:
        prior['currentWholeRecordedClosure'] = False
        prior['workbenchAuthoringJourneyClockApplicability'] = dict(receipt=relative, changedBindings=mismatch, scope='Current rebuilt private clock identity differs; prior whole closures remain historical, not reaccepted by this GUI journey.')
        affected.append(name)
assert s['formalProgress'] == old_s['formalProgress'] and s['formalDependencies'] == old_s['formalDependencies']
for data, old in [(s, old_s), (a, old_a)]:
    assert len(data['cases']) == len(old['cases']) == 24
    for c, b in zip(data['cases'], old['cases']):
        for field in ['id', 'scenario', 'expected', 'formalStatus', 'formalAdmission']:
            assert c[field] == b[field]
write(ap, a)
s['currentOriginalCaseAssembly']['sha256'] = sha(ap)
write(sp, s)
entry = '2026-10-12 R17三预设Workbench创作旅程：原72项语义提案经过真实完整应用的源代码管理卡片、完整提案与逐文件确认、批准和应用，逐步文件哈希与参考命令路径一致且72条人类批准/应用审计唯一。三预设各24项完成后关闭重开、运行暂停停止、实际Development构建；脱离源码/Node/Studio/AI环境的独立Player各24Tick与当前原生会话所选语义组件一致。测试副本混合原生目录、遗漏宿主时钟两轮0/3失败保留，修正测试布局后同一actor通过；生产逻辑未改。见[Workbench创作旅程记录](../' + relative + ')。不覆盖逐域Inspector人工编辑、真实AI对话、完整求解器/图像/物理输入或性能资格；完整成本归因、内存、观察扰动仍待完成，第二音频输出暂缓，正式33/48不变。\n\n'
head, rest = wp.read_text(encoding='utf-8').split('\n\n', 1)
wp.write_text(head + '\n\n' + entry + rest, encoding='utf-8')
assert all(sha(ROOT / p) == h for p, h in protected.items())
write(receipt.parent / 'documentation-verification.json', dict(status='PASS', protected=protected, originalCases=24, formalProgress=s['formalProgress'], clockEpochAnnotated=affected, updated={p.relative_to(ROOT).as_posix(): sha(p) for p in [sp, ap, wp]}))
print(json.dumps(dict(status='PASS', originalCases=24, formalProgress=s['formalProgress'], clockEpochAnnotated=len(affected))))
