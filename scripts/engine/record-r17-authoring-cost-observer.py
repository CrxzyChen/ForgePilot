"""Register scoped current Workbench evidence, preserving formal case statuses."""
import copy
import hashlib
import json
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r17-workbench-authoring-cost'
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))
write = lambda p, v: Path(p).write_text(json.dumps(v, ensure_ascii=False, indent=2) + '\n', encoding='utf8')


def sha(p):
    with Path(p).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def ref(p):
    return {'path': str(Path(p).resolve()), 'sha256': sha(p)}


verified_path = Path(sys.argv[1]).resolve()
verified = read(verified_path)
assert verified['status'] == 'SCOPED_BASELINE_AND_OBSERVER_PILOT_VERIFIED'
assert verified['counts']['freshSessions'] == 3
assert verified['counts']['forward'] == verified['counts']['undo'] == 72
assert verified['counts']['actions'] == 504 and verified['counts']['requiredSkips'] == 0
for field in ['matrix', 'baseline', 'verifier']:
    assert sha(verified[field]['path']) == verified[field]['sha256']
matrix = read(verified['matrix']['path'])
for p, h in matrix['bindings'].items():
    assert sha(p) == h, p
docs = [ROOT / 'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json', ROOT / 'docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json', ROOT / 'docs/ENGINE-FRAMEWORK-WORKFLOW.md']
status, assembly = map(read, docs[:2])
old_status, old_assembly = copy.deepcopy(status), copy.deepcopy(assembly)
parent_ref = status['currentContractPortabilityRepair']['audit']
assert sha(ROOT / parent_ref['path']) == parent_ref['sha256']
parent = read(ROOT / parent_ref['path'])
for p, h in parent['protected'].items():
    assert sha(p) == h
assert len(assembly['cases']) == 24 and all(c['mappingStatus'] == 'STATIC_MAPPING_NOT_RUN' for c in assembly['cases'])
assert 'currentWorkbenchAuthoringObserver' not in status
out = Path(tempfile.mkdtemp(prefix='audit-', dir=BASE))
for p in docs:
    (out / ('before-' + p.name)).write_bytes(p.read_bytes())
failed_path = BASE / 'observer-pilot-KFlu0h/result.json'
stopped_path = BASE / 'observer-pilot-ezU0lg/result.json'
failed, stopped = read(failed_path), read(stopped_path)
assert failed['status'] == 'FAIL' and len(failed['cells']) == 1
assert stopped['status'] == 'INTERRUPTED' and len(stopped['cells']) == 2
assert all(c['status'] == 'PASS' for c in stopped['cells'])
for pilot in [failed, stopped]:
    for c in pilot['cells']:
        assert sha(c['result']) == c['sha256']
        r = read(c['result'])
        assert not r['forcedCleanup'] and r['applicationExit'] == {'code': 0, 'signal': None}
    for s in pilot['sources'].values():
        assert sha(s['path']) == s['sha256']
limitations = [
    'Original unchanged current application journey:72source transactions in3presets, complete review/approval/audit, reopen, run/pause/stop, GUI Development build and24tick independent portable Player comparison. This is functional baseline coverage, not8warm/100measured qualification.',
    'Observer pilot:3fresh private full-app sessions,72forward proposals,72actual Edit-menu undos,504separate renderer action endpoints, complete raw IPC replies, exact source-map restoration and normal closes. Fixed-popup geometry has visible/clipped/escaped/unsupported-containing-block controls.',
    'First pilot preserved a geometry-observer false failure on a visible fixed popup. Second pilot was stopped only at a cell boundary after2normal closes because request-approval IPC capture was missing. Neither is promoted to success; final pilot includes that long pending request and every page/acknowledgement/file confirmation/approval/apply/undo receipt.',
    'DOM activation and two renderer animation callbacks do not establish physical input or compositor presentation. OS window occlusion and human reading/decision time are not measured. Source restoration does not establish solver or external-I/O rollback.',
    'Complete replies are losslessly compressed after handler timing and before IPC delivery. That observer work remains in renderer latency and is not subtracted. Full8warm/100measured/3repetition distributions and observer equivalence remain NOT_RUN. Watchdog/storage ceilings are diagnostic bounds, not product performance or capacity approval.',
    'Full-run blocker found by source inspection: Workbench appendConsole retains200lines and history.undo emits the same message. After enough undos, another completed command may leave identical DOM text. The24undo pilot does not validate that boundary. Before long collection, version the response-observation endpoint to bind the actual renderer delivery/command completion and visible result without clearing console/history or fabricating a DOM mutation. Also freeze per-slot grouping for the three original prefab path variants and bounded incremental evidence persistence; repeated whole-result rewrites are not a suitable full-matrix observer.',
    'Current app rebuild and exact SDK/schema/template parity cover the portable-contract change. Frozen native binaries are exercised; this is not a fresh native compilation or full native performance qualification. R16 formal dependency, second physical audio deferral, original24R17 mappings and formal33/48 stay unchanged.',
]
audit = {'identity': 'r17-workbench-authoring-observer-audit/1', 'status': 'SCOPED_CURRENT_FUNCTIONAL_BASELINE_AND_OBSERVER_PILOT_VERIFIED', 'parent': parent_ref, 'verification': ref(verified_path), 'prepared': ref(BASE / 'prepared-vtBdLq/prepared.json'), 'resourceParity': ref(BASE / 'prepared-vtBdLq/resource-parity.json'), 'profile': ref(ROOT / 'docs/testing/R17-WORKBENCH-AUTHORING-COST-v1.json'), 'observerContract': ref(ROOT / 'docs/testing/R17-WORKBENCH-AUTHORING-COST-OBSERVER-v1.json'), 'counts': verified['counts'], 'earlierAttempts': [ref(failed_path), ref(stopped_path)], 'stopRequest': ref(stopped_path.parent / 'stop-request.json'), 'protected': parent['protected'], 'limitations': limitations, 'recorder': ref(__file__), 'qualification': 'NOT_RUN', 'formalAdmission': False}
write(out / 'audit.json', audit)
entry = {'status': audit['status'], 'audit': ref(out / 'audit.json'), 'remaining': limitations, 'qualification': 'NOT_RUN', 'formalAdmission': False}
note = '当前隔离工作台原72次创作/审阅/批准/重开/预览/独立Player交付基线3/3通过；新计时工具经3个私有应用会话验证72次批准应用与72次真实菜单撤销，共504个动作端点，完整IPC返回与源文件恢复已独立核对。固定菜单几何误判与漏记审批请求的早期试验原样保留。此处仅确认功能基线与观察工具，8暖场/100测量/3重复及观察扰动资格仍未运行；正式33/48不变。'
status['currentWorkbenchAuthoringObserver'] = entry
assembly['references']['workbenchAuthoringObserver'] = entry
assembly['remainingWork']['functional-closure'] += ' ' + note
status['next'] = '先修正长测观察边界：控制台仅保留200行，同一撤销提示填满后DOM可能不再变化，24次撤销试验不能覆盖该边界；须版本化实际renderer交付/命令完成观察，不清空控制台或历史。再冻结3个原prefab路径变体的逐槽分组及增量证据持久化，推进8暖场/100测量/3重复矩阵并核查观察扰动。R16正式依赖、第二真实音频暂缓及整帧/内存资格仍未关闭。'
write(docs[1], assembly)
status['currentOriginalCaseAssembly']['sha256'] = sha(docs[1])
write(docs[0], status)
heading, newline, rest = docs[2].read_text(encoding='utf8').partition('\n')
docs[2].write_text(heading + newline + '\n2026-10-14 R17工作台计时准备：' + note + ' 见[局部审计](../' + (out / 'audit.json').relative_to(ROOT).as_posix() + ')。\n' + rest, encoding='utf8')
actual, mapped = map(read, docs[:2])
actual.pop('currentWorkbenchAuthoringObserver')
actual['next'] = old_status['next']
actual['currentOriginalCaseAssembly'] = old_status['currentOriginalCaseAssembly']
assert actual == old_status
mapped['references'].pop('workbenchAuthoringObserver')
assert mapped['remainingWork']['functional-closure'] == old_assembly['remainingWork']['functional-closure'] + ' ' + note
mapped['remainingWork'] = old_assembly['remainingWork']
assert mapped == old_assembly
for p, h in parent['protected'].items():
    assert sha(p) == h
write(out / 'registration.json', {'status': 'REGISTERED_WITH_ORIGINAL_CASES_UNCHANGED', 'audit': ref(out / 'audit.json'), 'documents': [ref(p) for p in docs], 'formalAdmission': False})
write(out / 'continuation.json', {'next': status['next'], 'fullCostMatrixStarted': False, 'pilot': verified['matrix'], 'remaining': limitations})
print(json.dumps({'audit': ref(out / 'audit.json'), 'counts': verified['counts']}))
