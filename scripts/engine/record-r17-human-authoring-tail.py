"""Register measured human authoring slots, preserving formal dependencies."""
import copy
import hashlib
import json
from pathlib import Path
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
def read(p):
    return json.loads(Path(p).read_text(encoding='utf-8'))
def sha(p):
    with Path(p).open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()
def write(p, v):
    Path(p).write_bytes((json.dumps(v, ensure_ascii=False, indent=2) + '\n').encode('utf-8'))

assert len(sys.argv) == 2
audit_path = Path(sys.argv[1]).resolve()
audit = read(audit_path)
assert audit['status'] == 'PASS_SELECTED_PER_SLOT_HUMAN_AUTHORING_TAIL'
assert [audit[k] for k in ['independentParents', 'forward', 'undo', 'queries', 'completeReturns', 'measuredEditGroups', 'measuredQueryGroups', 'restoredBatches']] == [9, 7776, 7776, 7776, 23328, 144, 72, 333]
assert len(audit['controls']) == 12 and all(c['status'] == 'REJECTED' for c in audit['controls']) and not audit['exceedingGroups']
for p, h in (audit['hashes'] | audit['protected']).items():
    assert sha(ROOT / p) == h, p
groups = [g for c in audit['cells'] for g in c['groups']]
ranges = [{'kind': kind, 'p95MinMs': min(g['p95'] for g in groups if g['kind'] == kind),
           'p95MaxMs': max(g['p95'] for g in groups if g['kind'] == kind),
           'maxMs': max(g['max'] for g in groups if g['kind'] == kind),
           'samplesAbove1000Ms': sum(g['exceedances'] for g in groups if g['kind'] == kind)} for kind in ['query', 'forward', 'undo']]
slow = []
for cell in read(audit['matrix']['path'])['cells']:
    raw = Path(cell['raw']) / 'samples.json'
    for index, sample in enumerate(read(raw)['samples']):
        if sample['phase'] == 'measured' and sample['ms'] > 1000:
            slow.append({'preset': cell['preset'], 'repetition': cell['repetition'],
                         **{k: sample[k] for k in ['kind', 'slot', 'cycle', 'ordinal', 'command', 'ms']},
                         'source': {'path': raw.relative_to(ROOT).as_posix(), 'sha256': sha(raw), 'pointer': f'/samples/{index}'}})
port = {'path': audit_path.relative_to(ROOT).as_posix(), 'sha256': sha(audit_path), 'profile': 'docs/testing/R17-HUMAN-AUTHORING-TAIL-v1.json',
        'status': audit['status'], 'independentParents': 9, 'forward': 7776, 'undo': 7776, 'queries': 7776,
        'completeReturns': 23328, 'measuredEditGroups': 144, 'measuredQueryGroups': 72, 'restoredBatches': 333,
        'perSlotPerRunMeasured': 100, 'negativeControls': 12, 'verifiedBindings': len(audit['hashes']),
        'timingRanges': ranges, 'samplesAbove1000Ms': slow, 'scope': audit['scope'], 'sourceWitnessScope': audit['sourceWitnessScope'],
        'limits': audit['limits'], 'qualification': 'NOT_RUN', 'formalAdmission': False}
docs = [ROOT / 'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json',
        ROOT / 'docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json', ROOT / 'docs/ENGINE-FRAMEWORK-WORKFLOW.md']
old_status, old_assembly = map(read, docs[:2])
assert 'currentHumanAuthoringTail' not in old_status and 'humanAuthoringTail' not in old_assembly['references']
status, assembly = copy.deepcopy(old_status), copy.deepcopy(old_assembly)
note = ('source人工共享注册表编辑/撤销补齐逐固定槽尾部采样：3预设×3独立进程轮次，八槽分别8预热+100测量，'
        '144编辑/撤销分组和72源码读取分组P95全部在原1000ms内；7776修改/7776撤销/7776读取、23328完整返回及333批实际恢复记录已核对，12错误证据反例被拒绝。'
        '独立oracle检查完整scene仅合并目标组件字段、导航精确内容、prefab精确根对象复制；运行脚本每次撤销后核对OS读取全源哈希，离线证据单独记录修改前后与批末恢复，不能冒称每次撤销另有独立OS快照。'
        '首轮mixed的UI槽ordinal92撤销有1次2150.537ms，完整保留；P95达标不等于全部请求小于1秒，不重跑选优，内部原因尚未归因。'
        '本次扩大到每槽100，原100混合操作MCP档案不重标为逐槽资格。计时含普通executeAsync完整结果，保存/序列化在计时后但可扰动后续请求；GUI/打包人工/物理输入、AI审阅、冷构建、内部阶段、观察扰动和内存资格仍单列。')
status['currentHumanAuthoringTail'] = port
status['next'] = ('source人工共享入口的查询/回放及逐槽编辑/撤销尾部档案已完成，分别见currentHumanQueryReplayTail/currentHumanAuthoringTail；复用所有原始样本，不重复无变化矩阵。'
                  '继续原案例要求的内部阶段，优先补足history.undo实际阶段及2150.537ms慢样本定位，不能从外层时间断定I/O或GC。冷构建与尚缺GUI/打包人工及观察对照仍单列，已有MCP混合操作档案不能冒充逐域100样本。'
                  'R16独立内存标定/完整GPU帧和正式依赖、R18资格、第二物理音频暂缓保持。')
assembly['references']['humanAuthoringTail'] = port
assembly['latestHumanAuthoringTail'] = port
assembly['remainingWork']['human-and-query-timing'] += ' ' + note
selected = ['P88-01-C1', 'P88-01-C3', 'P89-01-C4', 'P89-02-C2']
for case in assembly['cases']:
    if case['id'] in selected:
        case['evidence'].append('humanAuthoringTail')
        case['reconciliation'] += ' ' + note
out = Path(tempfile.mkdtemp(prefix='registration-', dir=ROOT / 'artifacts/engine-functional/r17-human-authoring-tail'))
before = {str(p.relative_to(ROOT)): sha(p) for p in docs}
for p in docs:
    (out / ('before-' + p.name)).write_bytes(p.read_bytes())
write(docs[1], assembly)
status['currentOriginalCaseAssembly']['sha256'] = sha(docs[1])
write(docs[0], status)
workflow = docs[2].read_text(encoding='utf-8')
heading, newline, rest = workflow.partition('\n')
entry = ('2026-10-12 R17人工逐槽编辑/撤销采样：' + note + ' 类别P95范围(ms)：' + json.dumps(ranges, ensure_ascii=False, separators=(',', ':')) +
         '。见[人工逐槽编辑审核](../' + port['path'] + ')。正式33/48和原案例状态保持。')
docs[2].write_bytes((heading + newline + '\n' + entry + '\n' + rest).encode('utf-8'))
current, mapped = map(read, docs[:2])
assert current.pop('currentHumanAuthoringTail') == port
assert current['currentOriginalCaseAssembly']['sha256'] == sha(docs[1])
current['currentOriginalCaseAssembly'] = old_status['currentOriginalCaseAssembly']
current['next'] = old_status['next']
assert current == old_status
assert mapped['references'].pop('humanAuthoringTail') == port
assert mapped.pop('latestHumanAuthoringTail') == port
assert mapped['remainingWork']['human-and-query-timing'] == old_assembly['remainingWork']['human-and-query-timing'] + ' ' + note
mapped['remainingWork']['human-and-query-timing'] = old_assembly['remainingWork']['human-and-query-timing']
for c, old in zip(mapped['cases'], old_assembly['cases'], strict=True):
    if c['id'] in selected:
        assert c['evidence'].pop() == 'humanAuthoringTail'
        assert c['reconciliation'] == old['reconciliation'] + ' ' + note
        c['reconciliation'] = old['reconciliation']
assert mapped == old_assembly
assert docs[2].read_text(encoding='utf-8').replace('\n' + entry + '\n', '', 1) == workflow
for p, h in audit['protected'].items():
    assert sha(ROOT / p) == h, p
record = {'identity': 'r17-human-authoring-tail-registration/1', 'status': 'PASS_SCOPED_REGISTRATION',
          'audit': port, 'script': {'path': str(Path(__file__).resolve()), 'sha256': sha(__file__)},
          'before': before, 'after': {str(p.relative_to(ROOT)): sha(p) for p in docs}, 'protected': audit['protected'],
          'qualification': 'NOT_RUN', 'formalAdmission': False}
write(out / 'record.json', record)
print(json.dumps({'path': str(out / 'record.json'), 'sha256': sha(out / 'record.json'), 'status': record['status'], 'timingRanges': ranges}, ensure_ascii=False))
