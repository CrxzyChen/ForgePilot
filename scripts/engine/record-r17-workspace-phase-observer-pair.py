"""Register the frozen observer-use comparison, preserving formal dependencies."""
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
assert audit['status'] in ['PASS_SELECTED_OBSERVER_PAIR', 'FUNCTIONAL_COMPLETE_TIMING_EXCEEDS']
assert [audit[k] for k in ['independentParents', 'forward', 'undo', 'queries', 'completeReturns', 'measuredEditGroups', 'measuredQueryGroups', 'restoredBatches']] == [18, 15552, 15552, 15552, 46656, 288, 144, 666]
assert len(audit['controls']) == 21 and all(c['status'] == 'REJECTED' for c in audit['controls'])
for p, h in (audit['hashes'] | audit['protected']).items():
    assert sha(ROOT / p) == h, p
groups = [g for c in audit['cells'] for g in c['groups']]
ranges = [{'kind': kind, 'p95MinMs': min(g['p95'] for g in groups if g['kind'] == kind),
           'p95MaxMs': max(g['p95'] for g in groups if g['kind'] == kind),
           'maxMs': max(g['max'] for g in groups if g['kind'] == kind),
           'samplesAbove1000Ms': sum(g['exceedances'] for g in groups if g['kind'] == kind)} for kind in ['query', 'forward', 'undo']]
pair_summary = [{'kind': kind, 'pairs': len([p for p in audit['pairResults'] if p['kind'] == kind]),
                 'p95DeltaMinMs': min(p['p95DeltaMs'] for p in audit['pairResults'] if p['kind'] == kind),
                 'p95DeltaMaxMs': max(p['p95DeltaMs'] for p in audit['pairResults'] if p['kind'] == kind),
                 'p95RatioMin': min(p['p95Ratio'] for p in audit['pairResults'] if p['kind'] == kind),
                 'p95RatioMax': max(p['p95Ratio'] for p in audit['pairResults'] if p['kind'] == kind)} for kind in ['query', 'forward', 'undo']]
assert len(audit['pairResults']) == 216
slow = []
for cell in read(audit['matrix']['path'])['cells']:
    raw = Path(cell['raw']) / 'samples.json'
    for index, sample in enumerate(read(raw)['samples']):
        if sample['phase'] == 'measured' and sample['ms'] > 1000:
            slow.append({'preset': cell['preset'], 'repetition': cell['repetition'], 'mode': cell['mode'],
                         **{k: sample[k] for k in ['kind', 'slot', 'cycle', 'ordinal', 'command', 'ms']},
                         'source': {'path': raw.relative_to(ROOT).as_posix(), 'sha256': sha(raw), 'pointer': f'/samples/{index}'}})
repair_path = ROOT / 'artifacts/engine-functional/r17-workspace-phase-observer-pair/audit-repair-7utr9ung/record.json'
repair = read(repair_path)
assert sha(ROOT / repair['beforeAuditor']['path']) == repair['beforeAuditor']['sha256']
assert sha(ROOT / repair['afterAuditor']['path']) == repair['afterAuditor']['sha256']
assert len(audit['processInstances']) == 18 and audit['distinctPids'] == 17 and audit['pidReuseCount'] == 1
port = {'auditRepair': {'path': repair_path.relative_to(ROOT).as_posix(), 'sha256': sha(repair_path)},
        'processInstances': 18, 'distinctPids': 17, 'pidReuseCount': 1,
        'largestObservedRequests': audit['largestObserved'], 'path': audit_path.relative_to(ROOT).as_posix(), 'sha256': sha(audit_path), 'profile': 'docs/testing/R17-WORKSPACE-PHASE-OBSERVER-PAIR-v1.json',
        'status': audit['status'], 'independentParents': 18, 'forward': 15552, 'undo': 15552, 'queries': 15552,
        'completeReturns': 46656, 'measuredEditGroups': 288, 'measuredQueryGroups': 144, 'restoredBatches': 666,
        'perSlotPerRunMeasured': 100, 'negativeControls': 21, 'verifiedBindings': len(audit['hashes']),
        'timingRanges': ranges, 'pairCount': len(audit['pairResults']), 'descriptivePairedRanges': pair_summary, 'phaseGroups': len(audit['phaseGroups']), 'exceedingGroups': audit['exceedingGroups'], 'samplesAbove1000Ms': slow, 'scope': audit['scope'], 'sourceWitnessScope': audit['sourceWitnessScope'],
        'limits': audit['limits'], 'qualification': 'NOT_RUN', 'formalAdmission': False}
docs = [ROOT / 'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json',
        ROOT / 'docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json', ROOT / 'docs/ENGINE-FRAMEWORK-WORKFLOW.md']
old_status, old_assembly = map(read, docs[:2])
assert 'currentWorkspacePhaseObserverPair' not in old_status and 'workspacePhaseObserverPair' not in old_assembly['references']
status, assembly = copy.deepcopy(old_status), copy.deepcopy(old_assembly)
note = ('source事务阶段观察开启/关闭对照完成：三个预设、三轮、18独立进程，第二轮反转顺序；每槽8预热+100测量。'
        '15552修改/15552撤销/15552读取、46656完整返回、666批恢复通过独立源码oracle与记录审核，21错误证据反例被拒绝。'
        '288编辑/撤销分组和144读取分组逐轮报告，216成对分位差值及实际阶段分布保留；开启外层计时包含记录器构造、调用和快照。'
        '差值是本机本次完整诊断使用对照，包含环境波动、证据写入扰动，不能称为纯观察器CPU成本、无开销、统计等价或普遍上界。'
        '审核器原先错误要求PID全局不重复，首次审核因此失败；已保留失败及修正快照，按实际Popen/wait启动退出序列验证18进程实例，17不同PID含1次退出后复用，不冒称记录了OS出生时间。'
        '旧2150.537ms样本仍未归因；本次慢请求只按实际on阶段记录描述，不倒推旧原因。'
        '新的超标分组数量=' + str(len(audit['exceedingGroups'])) + '，超过1000ms样本=' + str(len(slow)) + '；均原样保留，不选优重跑。'
        '排队/加载/AI审阅等未覆盖阶段、冷构建、GUI/打包人工、内存和完整性能资格仍单列，正式33/48不变。')
status['currentWorkspacePhaseObserverPair'] = port
status['next'] = ('已完成source事务阶段观察的18进程开/关对照，见currentWorkspacePhaseObserverPair；原始逐槽尾部及新阶段档案保留，不重复无变化矩阵。'
                  '继续排队/模块启动/源码检查/审阅返回与冷构建的原案例缺口；如本次有实际阶段慢请求，按原记录追踪，旧2150.537ms未记录阶段仍不回填原因。'
                  'R16独立内存标定/完整GPU帧和正式依赖、R18资格、第二物理音频暂缓保持。')
assembly['references']['workspacePhaseObserverPair'] = port
assembly['latestWorkspacePhaseObserverPair'] = port
assembly['remainingWork']['observer-qualification'] += ' ' + note
selected = ['P87-02-C3', 'P88-02-C4', 'P89-02-C2']
for case in assembly['cases']:
    if case['id'] in selected:
        case['evidence'].append('workspacePhaseObserverPair')
        case['reconciliation'] += ' ' + note
out = Path(tempfile.mkdtemp(prefix='registration-', dir=ROOT / 'artifacts/engine-functional/r17-workspace-phase-observer-pair'))
before = {str(p.relative_to(ROOT)): sha(p) for p in docs}
for p in docs:
    (out / ('before-' + p.name)).write_bytes(p.read_bytes())
write(docs[1], assembly)
status['currentOriginalCaseAssembly']['sha256'] = sha(docs[1])
write(docs[0], status)
workflow = docs[2].read_text(encoding='utf-8')
heading, newline, rest = workflow.partition('\n')
entry = ('2026-10-12 R17事务阶段观察开销对照：' + note + ' 所有轮次分组P95描述范围(ms)：' + json.dumps(ranges, ensure_ascii=False, separators=(',', ':')) +
         '。见[观察开启/关闭对照审核](../' + port['path'] + ')。正式33/48和原案例状态保持。')
docs[2].write_bytes((heading + newline + '\n' + entry + '\n' + rest).encode('utf-8'))
current, mapped = map(read, docs[:2])
assert current.pop('currentWorkspacePhaseObserverPair') == port
assert current['currentOriginalCaseAssembly']['sha256'] == sha(docs[1])
current['currentOriginalCaseAssembly'] = old_status['currentOriginalCaseAssembly']
current['next'] = old_status['next']
assert current == old_status
assert mapped['references'].pop('workspacePhaseObserverPair') == port
assert mapped.pop('latestWorkspacePhaseObserverPair') == port
assert mapped['remainingWork']['observer-qualification'] == old_assembly['remainingWork']['observer-qualification'] + ' ' + note
mapped['remainingWork']['observer-qualification'] = old_assembly['remainingWork']['observer-qualification']
for c, old in zip(mapped['cases'], old_assembly['cases'], strict=True):
    if c['id'] in selected:
        assert c['evidence'].pop() == 'workspacePhaseObserverPair'
        assert c['reconciliation'] == old['reconciliation'] + ' ' + note
        c['reconciliation'] = old['reconciliation']
assert mapped == old_assembly
assert docs[2].read_text(encoding='utf-8').replace('\n' + entry + '\n', '', 1) == workflow
for p, h in audit['protected'].items():
    assert sha(ROOT / p) == h, p
record = {'identity': 'r17-workspace-phase-observer-pair-registration/1', 'status': 'PASS_SCOPED_REGISTRATION',
          'audit': port, 'script': {'path': str(Path(__file__).resolve()), 'sha256': sha(__file__)},
          'before': before, 'after': {str(p.relative_to(ROOT)): sha(p) for p in docs}, 'protected': audit['protected'],
          'qualification': 'NOT_RUN', 'formalAdmission': False}
write(out / 'record.json', record)
print(json.dumps({'path': str(out / 'record.json'), 'sha256': sha(out / 'record.json'), 'status': record['status'], 'timingRanges': ranges}, ensure_ascii=False))
