"""Register scoped source delivery without promoting original acceptance."""
import copy
import hashlib
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]


def read(p): return json.loads((ROOT / p).read_text(encoding='utf-8'))
def sha(p):
    with (ROOT / p).open('rb') as f: return hashlib.file_digest(f, 'sha256').hexdigest()
def write(p, v): (ROOT / p).write_bytes((json.dumps(v, ensure_ascii=False, indent=2) + '\n').encode())
def ref(p): return {'path': str(p).replace('\\', '/'), 'sha256': sha(p)}


audit_path = 'artifacts/engine-functional/r17-native-scene-source-delivery/audit-364dyn1k/record.json'
assert sha(audit_path) == '9bcaa378e387a111c151337713d8d4efdad90ad6e6c39c553d936b7e261280f0'
audit = read(audit_path)
assert len(audit['zipInspection']) == 12 and len(audit['metadataOnlyCompatibility']) == 3
assert audit['qualification'] == 'NOT_RUN' and audit['formalAdmission'] is False
for p, h in audit['hashes'].items(): assert sha(p) == h, p
for p, h in audit['protected'].items(): assert sha(p) == h, p
docs = [Path('docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json'), Path('docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json'), Path('docs/ENGINE-FRAMEWORK-WORKFLOW.md')]
status, assembly = map(read, docs[:2])
old_status, old_assembly = copy.deepcopy(status), copy.deepcopy(assembly)
assert 'currentNativeSceneSourceDelivery' not in status
port = {
    'status': audit['status'], 'contract': 'docs/design/R17-NATIVE-SCENE-SOURCE-DELIVERY-v1.json', 'audit': ref(audit_path),
    'cases': {'delivery': '7/7', 'diagnosticPreparation': '3/3', 'isolatedBudget': '2/2', 'buildPhases': '4/4 with12 inspected ZIPs', 'dependencyGuard': '4/4', 'player': '355 passed;119 existing ignores unaccepted;6 new cases', 'historicalExactPackage': '0/3 FAIL retained;separate metadata-only oracle3/3'},
    'limits': audit['limits'], 'qualification': 'NOT_RUN', 'formalAdmission': False,
}
note = ('原始来源索引已接入普通编译包和诊断worker，Player严格准入、显式来源地址查询、场景替换及存档恢复共享不可变索引并绑定来源修订。'
        '交付7/7、诊断准备3/3、隔离预算边界2/2、构建阶段4/4，独立逐成员核对12个ZIP和6组默认/观测包一致性；Player355通过、119项原有忽略仍未验收，6个新增用例通过，原468项身份及状态保持。'
        '旧包精确一致性0/3失败及断言保留，独立比较证明3个历史包仅增加runtime.native.source_index；首个预算采样器0/2失败亦保留。'
        '来源地址不是GPU上传事件或字段/Tick归因，GUI定位和安装后宿主交付尚未接通；64MiB边界含隔离合成算术，不能当作完整有效项目容量资格。'
        '历史冷构建测量仍属于先前修订；既有合同类型/schema失败及R16/R18条件不变，正式33/48不变。')
out = Path(tempfile.mkdtemp(prefix='registration-', dir=ROOT / 'artifacts/engine-functional/r17-native-scene-source-delivery'))
before = {str(p): sha(p) for p in docs}
for p in docs: (out / ('before-' + p.name)).write_bytes((ROOT / p).read_bytes())
status['currentNativeSceneSourceDelivery'] = port
status['next'] = '继续冻结并实现实际GPU上传事件的语义对象/字段/源文件及Tick归因，接通当前源哈希校验与宿主定位。source-index编译包、诊断准备、Player准入及生命周期已有独立证据；保留既有合同失败、历史性能修订范围及R16/R18未完成条件。'
assembly['references']['nativeSceneSourceDelivery'] = port
assembly['remainingWork']['system-resource-cost-attribution'] += ' ' + note
for case in assembly['cases']:
    if case['id'] == 'P88-02-C1':
        case['evidence'].append('nativeSceneSourceDelivery'); case['reconciliation'] += ' ' + note
write(docs[1], assembly)
status['currentOriginalCaseAssembly']['sha256'] = sha(docs[1]); write(docs[0], status)
workflow = (ROOT / docs[2]).read_text(encoding='utf-8')
heading, newline, rest = workflow.partition('\n')
entry = '2026-10-13 R17来源索引交付：' + note + ' 见[独立核对](../' + audit_path + ')。'
(ROOT / docs[2]).write_bytes((heading + newline + '\n' + entry + '\n' + rest).encode())
current, mapped = map(read, docs[:2])
assert current.pop('currentNativeSceneSourceDelivery') == port
assert current['currentOriginalCaseAssembly']['sha256'] == sha(docs[1])
for field in ['currentOriginalCaseAssembly', 'next']: current[field] = old_status[field]
assert current == old_status
assert mapped['references'].pop('nativeSceneSourceDelivery') == port
mapped['remainingWork']['system-resource-cost-attribution'] = old_assembly['remainingWork']['system-resource-cost-attribution']
for case, old in zip(mapped['cases'], old_assembly['cases'], strict=True):
    if case['id'] == 'P88-02-C1':
        assert case['evidence'].pop() == 'nativeSceneSourceDelivery'
        assert case['reconciliation'] == old['reconciliation'] + ' ' + note
        case['reconciliation'] = old['reconciliation']
assert mapped == old_assembly
assert (ROOT / docs[2]).read_text(encoding='utf-8').replace('\n' + entry + '\n', '', 1) == workflow
for p, h in audit['protected'].items(): assert sha(p) == h, p
write(out / 'record.json', {'identity': 'r17-native-scene-source-delivery-registration/1', 'audit': port['audit'], 'before': before, 'after': {str(p): sha(p) for p in docs}, 'protected': audit['protected'], 'scriptSha256': sha(Path(__file__).resolve()), 'qualification': 'NOT_RUN', 'formalAdmission': False})
print(json.dumps({'registration': ref((out / 'record.json').relative_to(ROOT)), 'status': port['status']}))
