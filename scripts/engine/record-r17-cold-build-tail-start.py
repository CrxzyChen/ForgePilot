"""Register the first independently audited cell and a still-running matrix."""
import copy
import hashlib
import json
from pathlib import Path
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]

def read(p): return json.loads((ROOT / p).read_text(encoding='utf-8'))
def sha(p):
    with (ROOT / p).open('rb') as f: return hashlib.file_digest(f, 'sha256').hexdigest()
def write(p, value): (ROOT / p).write_bytes((json.dumps(value, ensure_ascii=False, indent=2) + '\n').encode())

assert len(sys.argv) == 4
audit_path, matrix_path = [Path(p).resolve() for p in sys.argv[1:3]]
session_id = int(sys.argv[3])
audit, matrix = read(audit_path), read(matrix_path)
assert audit['status'] == 'PASS_ONE_FIXED_COLD_BUILD_CELL'
assert audit['completeReplies'] == audit['expandedArchiveContentsVerified'] == audit['ownedClonesRemoved'] == 108
assert len(audit['controls']) == 5 and all(c['status'] == 'REJECTED' for c in audit['controls'])
assert matrix['status'] == 'RUNNING' and len(matrix['cells']) >= 2
assert matrix['cells'][0]['gate'] == audit['gate'] and matrix['cells'][0]['status'] == 'PASS'
assert any(c['status'] == 'RUNNING' for c in matrix['cells'])
assert matrix['qualification'] == audit['qualification'] == 'NOT_RUN'
for p, h in matrix['bindings'].items(): assert sha(p) == h, p
for p, h in audit['protected'].items(): assert sha(p) == h, p

out = Path(tempfile.mkdtemp(prefix='registration-', dir=ROOT / 'artifacts/engine-functional/r17-cold-build-tail'))
snapshot = out / 'matrix-at-registration.json'
write(snapshot, matrix)
port = {
    'status': 'IN_PROGRESS_FIRST_CELL_INDEPENDENTLY_AUDITED',
    'profile': 'docs/testing/R17-COLD-BUILD-TAIL-v1.json',
    'firstCellAudit': {'path': audit_path.relative_to(ROOT).as_posix(), 'sha256': sha(audit_path)},
    'matrix': {'path': matrix_path.relative_to(ROOT).as_posix(), 'mutable': True},
    'registrationSnapshot': {'path': snapshot.relative_to(ROOT).as_posix(), 'sha256': sha(snapshot)},
    'plannedCells': 72, 'plannedFreshBuilds': 7776, 'independentlyAuditedCellsAtRegistration': 1,
    'groups': audit['groups'], 'qualification': 'NOT_RUN', 'formalAdmission': False,
    'limits': 'First cell only; matrix RUNNING is a saved observation, not proof of current liveness. Continue the existing runner, never replace a slow or failed cell. Fresh MCP processes and source-only clones do not establish cold OS caches. Module/queue, memory, GUI and whole-round qualification remain separate.'
}
docs = [Path('docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json'), Path('docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json'), Path('docs/ENGINE-FRAMEWORK-WORKFLOW.md')]
status, assembly = map(read, docs[:2]); old_status, old_assembly = copy.deepcopy(status), copy.deepcopy(assembly)
assert 'currentColdBuildTail' not in status
before = {str(p): sha(p) for p in docs}
for p in docs: (out / ('before-' + p.name)).write_bytes((ROOT / p).read_bytes())
note = ('冷构建采样合同已在执行前冻结：三轮×source/packaged两入口×三预设×开发/发布×观察开关，共72单元、7776次独立MCP进程构建；每单元8环境预热和100正式样本分列，不重用进程。'
        '首个source/2d/development/off单元108次构建、完整响应、正常退出、源文件不变及归档内容独立核对通过，正式启动到返回P95约7.75秒、最大约8.16秒，原60秒期限超出0次。'
        '剩余矩阵已启动；currentColdBuildTail保存首单元审核和运行记录入口，登记快照不代表后续完成或当前存活。保留每次ZIP及完整证据，去重仅按内容哈希；成功核验并退出后仅移除所属临时克隆。'
        '本次冷定义不含清空OS缓存，阶段为包含嵌套的实际callTool区间，不冒称模块加载/传输归因；完整矩阵、内存及正式资格尚未完成，33/48不变。')
status['currentColdBuildTail'] = port
status['next'] = ('继续currentColdBuildTail已有矩阵并核对实际进程和日志，不能因工具等待结束重开采样。逐原始单元审核完整响应/ZIP/阶段/退出并汇总三轮与观察开关；所有超期或失败保留。采样期间不修改绑定源码、二进制、fixture或actor。保留R16依赖/内存/GPU缺口、R18及第二物理音频暂缓。')
assembly['references']['coldBuildTail'] = port; assembly['latestColdBuildTail'] = port
assembly['remainingWork']['cold-build-replay-timing'] += ' ' + note
selected = ['P88-02-C4', 'P89-02-C2']
for case in assembly['cases']:
    if case['id'] in selected: case['evidence'].append('coldBuildTail'); case['reconciliation'] += ' ' + note
write(docs[1], assembly); status['currentOriginalCaseAssembly']['sha256'] = sha(docs[1]); write(docs[0], status)
workflow = (ROOT / docs[2]).read_text(encoding='utf-8'); heading, newline, rest = workflow.partition('\n')
entry = '2026-10-12 R17冷构建采样启动：' + note + ' 见[首单元独立审核](../' + port['firstCellAudit']['path'] + ')。'
(ROOT / docs[2]).write_bytes((heading + newline + '\n' + entry + '\n' + rest).encode())

current, mapped = map(read, docs[:2]); assert current.pop('currentColdBuildTail') == port
assert current['currentOriginalCaseAssembly']['sha256'] == sha(docs[1])
current['currentOriginalCaseAssembly'] = old_status['currentOriginalCaseAssembly']; current['next'] = old_status['next']; assert current == old_status
assert mapped['references'].pop('coldBuildTail') == port and mapped.pop('latestColdBuildTail') == port
assert mapped['remainingWork']['cold-build-replay-timing'] == old_assembly['remainingWork']['cold-build-replay-timing'] + ' ' + note
mapped['remainingWork']['cold-build-replay-timing'] = old_assembly['remainingWork']['cold-build-replay-timing']
for case, old in zip(mapped['cases'], old_assembly['cases'], strict=True):
    if case['id'] in selected:
        assert case['evidence'].pop() == 'coldBuildTail' and case['reconciliation'] == old['reconciliation'] + ' ' + note
        case['reconciliation'] = old['reconciliation']
assert mapped == old_assembly
assert (ROOT / docs[2]).read_text(encoding='utf-8').replace('\n' + entry + '\n', '', 1) == workflow
assert all(sha(p) == h for p, h in audit['protected'].items())
write(out / 'record.json', {'identity': 'r17-cold-build-tail-start-registration/1', 'port': port,
      'before': before, 'after': {str(p): sha(p) for p in docs}, 'protected': audit['protected'],
      'runnerExecSession': session_id, 'runnerHandleScope': 'Resume this existing exec handle; check actual process/log progress, not saved RUNNING alone.',
      'scriptSha256': sha(Path(__file__).resolve()), 'qualification': 'NOT_RUN', 'formalAdmission': False})
print(json.dumps({'path': str(out / 'record.json'), 'sha256': sha(out / 'record.json'), 'status': port['status']}))
