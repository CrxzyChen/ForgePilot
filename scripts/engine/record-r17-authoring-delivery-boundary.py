"""Register the verified long-history observer boundary without formal admission."""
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
assert verified['status'] == 'SCOPED_RENDERER_DELIVERY_BOUNDARY_VERIFIED'
assert verified['coverage']['cells'] == 3
assert verified['coverage']['forward'] == verified['coverage']['verifiedUndos'] == 648
assert verified['coverage']['unchangedConsoleUndos'] == 48 and verified['coverage']['requiredSkips'] == 0
for field in ['matrix', 'contract', 'verifier']:
    assert sha(verified[field]['path']) == verified[field]['sha256']
current = read(verified['matrix']['path'])
for p, h in current['bindings'].items():
    assert sha(p) == h, p
profile_path = ROOT / 'docs/testing/R17-WORKBENCH-AUTHORING-COST-v2.json'
profile = read(profile_path)
baseline_ref = profile['observerFailureBaseline']
assert sha(baseline_ref['path']) == baseline_ref['sha256']
baseline_verified = read(baseline_ref['path'])
assert baseline_verified['status'] == 'ORIGINAL_OBSERVER_AMBIGUITY_CONFIRMED'
assert baseline_verified['coverage']['forward'] == 216 and baseline_verified['coverage']['verifiedUndos'] == 201
for field in ['matrix', 'contract', 'verifier']:
    assert sha(baseline_verified[field]['path']) == baseline_verified[field]['sha256']
baseline = read(baseline_verified['matrix']['path'])
failed_path = BASE / 'observer-boundary-current-LsPPeb/result.json'
failed = read(failed_path)
assert failed['status'] == 'FAIL' and len(failed['cells']) == 1
failed_row = read(failed['cells'][0]['result'])
assert sha(failed['cells'][0]['result']) == failed['cells'][0]['sha256']
assert len(failed_row['transactions']) == 24 and len(failed_row['undos']) == 1
assert failed_row['deliveryAtFailure']['sequence'] == 2
assert failed_row['failureSource'] == failed_row['failedUndoExpectedBefore']
assert failed_row['actions'][-1]['timing']['resultGeometry']['rect']['width'] == 0
assert failed_row['applicationExit'] == {'code': 0, 'signal': None} and not failed_row['forcedCleanup']
historical_changes = []
allowed = (ROOT / 'scripts/engine/r17-authoring-renderer-timing-v2.mjs').resolve()
for label, matrix in [('v1-boundary-baseline', baseline), ('early-v2-range-failure', failed)]:
    for p, h in matrix['bindings'].items():
        if sha(p) != h:
            assert Path(p).resolve() == allowed, p
            source = matrix['sources'][p]
            assert sha(source['path']) == source['sha256'] == h
            historical_changes.append({'attempt': label, 'source': p, 'historicalSha256': h, 'currentSha256': sha(p), 'snapshot': source['path']})
    for p, source in matrix['sources'].items():
        assert sha(source['path']) == source['sha256'] == matrix['bindings'][p]
assert len(historical_changes) == 2
retention = []
for cell in current['cells']:
    folder = Path(cell['result']).parent
    local = folder / 'project/.aigame/local'
    history = read(local / 'workspace-history.json')
    changes = [read(p) for p in (local / 'changes').glob('*.json')]
    receipts = [read(p) for p in (local / 'transaction-receipts').glob('*.json')]
    assert len(changes) == len(receipts) == 216
    assert history['cursor'] == 0 and len(history['entries']) == 24
    assert {c['id'] for c in changes} == {r['identity']['ownerId'] for r in receipts}
    assert all(c['status'] == 'applied' for c in changes)
    retention.append({'preset': cell['preset'], 'proposals': 216, 'durableTransactionReceipts': 216, 'ordinaryRedoBranchEntries': 24, 'cursor': 0, 'history': ref(local / 'workspace-history.json')})
docs = [ROOT / 'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json', ROOT / 'docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json', ROOT / 'docs/ENGINE-FRAMEWORK-WORKFLOW.md']
status, assembly = map(read, docs[:2])
old_status, old_assembly = copy.deepcopy(status), copy.deepcopy(assembly)
parent_ref = status['currentWorkbenchAuthoringObserver']['audit']
assert sha(parent_ref['path']) == parent_ref['sha256']
parent = read(parent_ref['path'])
for p, h in parent['protected'].items():
    assert sha(p) == h
assert len(assembly['cases']) == 24 and all(c['mappingStatus'] == 'STATIC_MAPPING_NOT_RUN' for c in assembly['cases'])
assert 'currentWorkbenchAuthoringDeliveryBoundary' not in status
out = Path(tempfile.mkdtemp(prefix='delivery-boundary-audit-', dir=BASE))
for p in docs:
    (out / ('before-' + p.name)).write_bytes(p.read_bytes())
limitations = [
    'The unchanged v1 observer timed out on actual undo201: the command succeeded and source matched its expected before-map, but the200identical console lines did not change.216proposals and201actual undo replies are retained. This is an observer failure baseline, not a product failure or a passing complete journey.',
    'Private additional session preload observes the original history.undo invoke promise and returns it unchanged. Sandbox/context isolation, real production preload/bridge, menu actions and handler remain. Raw main/renderer complete replies, unique sequence, receive timestamp and source restoration match independently.',
    'An early v2 attempt preserved a real second undo with a stale zero-width DOM Range because the receipt preceded React commit. The repaired observer waits for the expected normal retained console contents before anchoring the visible result. No geometry condition was weakened and no synthetic DOM mutation was added.',
    'Three fresh private sessions each passed216complete GUI proposals and216actual menu undos;48total final undos completed with unchanged visible text. Every completed action, review page/acknowledgement, file confirmation, approval/apply and receipt was checked. These are9batches of the original3cycles per preset, not8warm/100measured/3repetition qualification.',
    'The observer does not clear console/proposals/history. Each project retains216proposals and216durable transaction receipts. The product normally truncates the redo branch on a new edit, so final ordinary history contains24entries at cursor0; this is not216retained redo entries. Full-profile final partial batch will naturally retain8redo entries and864durable receipts.',
    'Receipt/visible content/two renderer callbacks are separate endpoints; unchanged text is not a new DOM mutation or compositor frame. Instrumentation overhead remains, including copies, compression, journals and final bookkeeping; none is subtracted. Observer equivalence and physical input remain pending.',
    'The full v2 profile, driver and verifier are implemented and syntax/lint checked only. Nine-session8warm/100measured/3repetition collection is NOT_RUN until explicitly started with this verified prerequisite. Exact prefab path/cycle strata are retained separately;100points applies to each fixed semantic slot/kind, not each exact variant path.',
    'All original24R17 mappings,48tasks/192cases, formal33/48, R16 dependency, deferred second physical audio and full native frame/memory qualification remain unchanged. No application installation, publication or user-client replacement.',
]
full_tools = [ROOT / 'scripts/engine/measure-r17-workbench-authoring-cost.mjs', ROOT / 'scripts/engine/verify-r17-workbench-authoring-cost.py']
audit = {'identity': 'r17-authoring-delivery-boundary-audit/2', 'status': 'SCOPED_LONG_HISTORY_DELIVERY_OBSERVER_VERIFIED', 'parent': parent_ref, 'verification': ref(verified_path), 'originalObserverFailureBaseline': baseline_ref, 'earlyV2RangeFailure': ref(failed_path), 'historicalSourceChanges': historical_changes, 'retention': retention, 'coverage': verified['coverage'], 'fullProfile': ref(profile_path), 'fullToolsPreparedNotRun': [ref(p) for p in full_tools], 'protected': parent['protected'], 'limitations': limitations, 'recorder': ref(__file__), 'qualification': 'NOT_RUN', 'formalAdmission': False}
write(out / 'audit.json', audit)
entry = {'status': audit['status'], 'audit': ref(out / 'audit.json'), 'remaining': limitations, 'qualification': 'NOT_RUN', 'formalAdmission': False}
note = '工作台长历史观察边界已修正并独立核验：旧观察器在第201次实际成功撤销后因200行相同提示不再变化而超时；新观察器绑定原始renderer返回与普通控制台内容，三种预设共648次完整批准应用、648次菜单撤销通过，其中48次文本不变。保留早期DOM Range时序失败；实际提案/事务回执全部保留，撤销分支按产品原规则截断。完整8暖场/100测量/3重复矩阵尚未运行，正式33/48不变。'
status['currentWorkbenchAuthoringDeliveryBoundary'] = entry
assembly['references']['workbenchAuthoringDeliveryBoundary'] = entry
assembly['remainingWork']['functional-closure'] += ' ' + note
status['next'] = '使用已独立验证的renderer交付观察器及增量记录，执行完整v2工作台逐槽位矩阵：3预设×3重复，每槽8暖场+100测量，保留真实历史增长与全部慢样本。按preset/repetition/slot/kind单列分布、主IPC及观察成本，随后核查观察扰动和原案例缺口。R16正式依赖及第二真实音频仍暂缓，完整整帧/内存资格仍未关闭。'
write(docs[1], assembly)
status['currentOriginalCaseAssembly']['sha256'] = sha(docs[1])
write(docs[0], status)
heading, newline, rest = docs[2].read_text(encoding='utf8').partition('\n')
docs[2].write_text(heading + newline + '\n2026-10-14 R17长历史观察：' + note + ' 见[边界审计](../' + (out / 'audit.json').relative_to(ROOT).as_posix() + ')。\n' + rest, encoding='utf8')
actual, mapped = map(read, docs[:2])
actual.pop('currentWorkbenchAuthoringDeliveryBoundary')
actual['next'] = old_status['next']
actual['currentOriginalCaseAssembly'] = old_status['currentOriginalCaseAssembly']
assert actual == old_status
mapped['references'].pop('workbenchAuthoringDeliveryBoundary')
assert mapped['remainingWork']['functional-closure'] == old_assembly['remainingWork']['functional-closure'] + ' ' + note
mapped['remainingWork'] = old_assembly['remainingWork']
assert mapped == old_assembly
for p, h in parent['protected'].items():
    assert sha(p) == h
write(out / 'registration.json', {'status': 'REGISTERED_WITH_ORIGINAL_CASES_UNCHANGED', 'audit': ref(out / 'audit.json'), 'documents': [ref(p) for p in docs], 'formalAdmission': False})
write(out / 'continuation.json', {'next': status['next'], 'fullCostMatrixStarted': False, 'verifiedPrerequisite': ref(verified_path), 'command': ['node', str(full_tools[0]), str(verified_path)], 'remaining': limitations})
print(json.dumps({'audit': ref(out / 'audit.json'), 'coverage': verified['coverage']}))
