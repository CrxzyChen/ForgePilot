"""Register selected internal phases without advancing formal acceptance."""
import copy
import hashlib
import json
from pathlib import Path
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
def read(p):
    return json.loads((ROOT / p).read_text(encoding='utf-8'))
def sha(p):
    return hashlib.sha256((ROOT / p).read_bytes()).hexdigest()
def write(p, v):
    (ROOT / p).write_bytes((json.dumps(v, ensure_ascii=False, indent=2) + '\n').encode())

assert len(sys.argv) == 2
audit_path = Path(sys.argv[1]).resolve()
audit = read(audit_path)
assert audit['status'] == 'PASS_SELECTED_PHASE_IMPLEMENTATION'
assert audit['cases'] == 7 and audit['originalSixCasesUnchanged']
assert audit['observedCommands'] == audit['defaultCommands'] == 144 and audit['validatedSnapshots'] == 150
assert len(audit['controls']) == 6 and all(c['status'] == 'REJECTED' for c in audit['controls'])
assert all(sha(p) == h for p, h in (audit['hashes'] | audit['protected']).items())
port = {'path': audit_path.relative_to(ROOT).as_posix(), 'sha256': sha(audit_path),
        'contract': 'docs/design/R17-WORKSPACE-COMMAND-PHASES-v1.json', 'status': audit['status'],
        'cases': 7, 'originalSixCasesUnchanged': True, 'observedCommands': 144, 'defaultCommands': 144,
        'validatedSnapshots': 150, 'negativeControls': 6, 'verifiedBindings': len(audit['hashes']),
        'limits': audit['limits'], 'qualification': 'NOT_RUN', 'formalAdmission': False}
docs = [Path('docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json'),
        Path('docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json'), Path('docs/ENGINE-FRAMEWORK-WORKFLOW.md')]
old_status, old_assembly = map(read, docs[:2])
assert 'currentWorkspaceCommandPhases' not in old_status and 'workspaceCommandPhases' not in old_assembly['references']
status, assembly = copy.deepcopy(old_status), copy.deepcopy(old_assembly)
note = ('普通source注册表事务阶段观察已实现：显式单次调用、默认关闭、AsyncLocalStorage隔离、晚到任务释放记录器引用、128条上限且溢出继续原动作；'
        '覆盖真实锁等待、事务恢复/冲突检查、源码应用、日志持久化和结果快照，保留原返回与异常。缺模块基线0/6，原六项断言不变，新增晚到任务检查后7/7。'
        '三个预设各24修改/24撤销，观察与默认各144命令，全部源码一致并逐步撤销恢复；150记录快照区间审核及6错误证据反例通过。'
        '原锁、崩溃恢复、10历史冲突、原子替换、类型、oxlint和4项实际架构守卫通过。'
        '这些是包含嵌套与观察成本的墙钟区间，不能相加或解释为纯磁盘/CPU；旧2150.537ms样本仍无内部记录，不能回填原因。'
        '观察开销对照、排队/加载/审阅及其他命令阶段、冷构建、GUI/打包人工和内存资格仍未完成，正式33/48不变。')
status['currentWorkspaceCommandPhases'] = port
status['next'] = ('已完成所选source编辑/撤销的实际事务阶段记录与功能一致性验证，见currentWorkspaceCommandPhases；'
                  '下一步以独立预先冻结的观察开销对照和带阶段的代表性采样评估当前执行，保留原2150.537ms慢样本未归因状态，不重跑选择性替换旧样本。'
                  '排队/加载/审阅和其他命令阶段、冷构建、GUI/打包人工仍按原案例继续；R16内存标定/完整GPU帧及正式依赖、R18资格和第二物理音频暂缓保持。')
assembly['references']['workspaceCommandPhases'] = port
assembly['latestWorkspaceCommandPhases'] = port
assembly['remainingWork']['internal-phase-attribution'] += ' ' + note
selected = ['P87-02-C3', 'P88-02-C4', 'P89-02-C2']
for case in assembly['cases']:
    if case['id'] in selected:
        case['evidence'].append('workspaceCommandPhases')
        case['reconciliation'] += ' ' + note
out = Path(tempfile.mkdtemp(prefix='registration-', dir=ROOT / 'artifacts/engine-functional/r17-workspace-command-phases'))
before = {p.as_posix(): sha(p) for p in docs}
for p in docs:
    (out / ('before-' + p.name)).write_bytes((ROOT / p).read_bytes())
write(docs[1], assembly)
status['currentOriginalCaseAssembly']['sha256'] = sha(docs[1])
write(docs[0], status)
workflow = (ROOT / docs[2]).read_text(encoding='utf-8')
heading, newline, rest = workflow.partition('\n')
entry = ('2026-10-12 R17事务阶段记录：' + note + ' 见[阶段证据审核](../' + port['path'] +
         ')。入口：`node scripts/engine/check-r17-workspace-command-phases.mjs`；离线审核：`python -X utf8 scripts/engine/audit-r17-workspace-command-phases.py`。')
(ROOT / docs[2]).write_bytes((heading + newline + '\n' + entry + '\n' + rest).encode())
current, mapped = map(read, docs[:2])
assert current.pop('currentWorkspaceCommandPhases') == port
assert current['currentOriginalCaseAssembly']['sha256'] == sha(docs[1])
current['currentOriginalCaseAssembly'] = old_status['currentOriginalCaseAssembly']
current['next'] = old_status['next']
assert current == old_status
assert mapped['references'].pop('workspaceCommandPhases') == port
assert mapped.pop('latestWorkspaceCommandPhases') == port
assert mapped['remainingWork']['internal-phase-attribution'] == old_assembly['remainingWork']['internal-phase-attribution'] + ' ' + note
mapped['remainingWork']['internal-phase-attribution'] = old_assembly['remainingWork']['internal-phase-attribution']
for case, old in zip(mapped['cases'], old_assembly['cases'], strict=True):
    if case['id'] in selected:
        assert case['evidence'].pop() == 'workspaceCommandPhases'
        assert case['reconciliation'] == old['reconciliation'] + ' ' + note
        case['reconciliation'] = old['reconciliation']
assert mapped == old_assembly
assert (ROOT / docs[2]).read_text(encoding='utf-8').replace('\n' + entry + '\n', '', 1) == workflow
assert all(sha(p) == h for p, h in audit['protected'].items())
record = {'identity': 'r17-workspace-command-phases-registration/1', 'status': 'PASS_SCOPED_REGISTRATION',
          'audit': port, 'script': {'path': str(Path(__file__).resolve()), 'sha256': sha(Path(__file__).resolve())},
          'before': before, 'after': {p.as_posix(): sha(p) for p in docs}, 'protected': audit['protected'],
          'qualification': 'NOT_RUN', 'formalAdmission': False}
write(out / 'record.json', record)
print(json.dumps({'path': str(out / 'record.json'), 'sha256': sha(out / 'record.json'), 'status': record['status']}))
