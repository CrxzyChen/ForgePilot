"""Register a completely verified GUI cost matrix without formal qualification."""
import copy
import hashlib
import json
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r17-workbench-authoring-cost'


def read(p):
    return json.loads(Path(p).read_text(encoding='utf8'))


def sha(p):
    with Path(p).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def ref(p):
    return {'path': str(Path(p).resolve()), 'sha256': sha(p)}


def checked(reference):
    assert sha(reference['path']) == reference['sha256'], reference['path']
    return read(reference['path'])


def write(p, value):
    Path(p).write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf8')


attempt_path, revision_path = map(lambda p: Path(p).resolve(), sys.argv[1:3])
attempt = read(attempt_path)
assert attempt['status'] == 'SCOPED_FULL_COLLECTION_VERIFIED'
assert attempt['exitCode'] == 0 and attempt['inputsUnchanged'] and not attempt.get('reportError')
verified = checked(attempt['verification'])
assert verified['status'] == 'SCOPED_FULL_COLLECTION_VERIFIED'
assert verified['qualification'] == 'NOT_RUN' and verified['formalAdmission'] is False
coverage = verified['coverage']
assert coverage['cells'] == 9 and coverage['forward'] == coverage['verifiedUndos'] == 7776
assert coverage['actions'] == 54432 and coverage['measuredGroups'] == 504
assert coverage['requiredSkips'] == 0 and verified['sourceOracleTransitions'] == 7776
matrix = checked(verified['matrix'])
assert matrix['status'] == 'COLLECTED_FULL_MATRIX_REQUIRES_REVIEW' and not matrix['changedInputs']
for p, h in matrix['bindings'].items():
    assert sha(p) == h, p
for field in ['profile', 'contract', 'verifier', 'sourceOracle']:
    assert sha(verified[field]['path']) == verified[field]['sha256']
before = read(attempt_path.parent / 'before.json')
assert before['matrix'] == verified['matrix']
assert before['sources'][0] == verified['verifier'] and before['sources'][1] == verified['sourceOracle']
for source in before['sources']:
    assert sha(source['path']) == source['sha256']
    assert sha(attempt_path.parent / Path(source['path']).name) == source['sha256']
revision = read(revision_path)
assert revision['status'] == 'SOURCE_ORACLE_REVISION_PREPARED_AND_CHECKED'
assert Path(revision['runningMatrix']).resolve() == Path(verified['matrix']['path']).resolve()
for source in revision['sources']:
    assert sha(source['path']) == source['sha256'] and not source['boundToRunningMatrix']
oracle_check = checked(revision['check'])
assert oracle_check['status'] == 'SCOPED_SOURCE_ORACLE_CHECKED'
assert len(oracle_check['cases']) == 72 and len(oracle_check['rejectedControls']) == 8
assert oracle_check['sources'][1] == verified['sourceOracle']
docs = [ROOT / 'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json', ROOT / 'docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json', ROOT / 'docs/ENGINE-FRAMEWORK-WORKFLOW.md']
status, assembly = map(read, docs[:2])
assert status['currentOriginalCaseAssembly']['sha256'] == sha(docs[1])
parent_ref = status['currentWorkbenchAuthoringDeliveryBoundary']['audit']
parent = checked(parent_ref)
for p, h in parent['protected'].items():
    assert sha(p) == h, p
assert len(assembly['cases']) == 24 and all(c['mappingStatus'] == 'STATIC_MAPPING_NOT_RUN' for c in assembly['cases'])
assert 'currentWorkbenchAuthoringCost' not in status
historical = read(revision_path.parent / 'before.json')
for source in parent['fullToolsPreparedNotRun']:
    if sha(source['path']) != source['sha256']:
        old = next(v for v in historical if Path(v['path']).resolve() == Path(source['path']).resolve())
        assert old['sha256'] == source['sha256'] == sha(old['snapshot'])
measured = [d for d in verified['distributions'] if d['phase'] == 'measured']
assert len(measured) == 504
assert all(all(m['n'] == 100 for m in d['metrics'].values()) for d in measured)
findings = verified['aboveReferenceP95']
out = Path(tempfile.mkdtemp(prefix='cost-audit-', dir=BASE))
for p in docs:
    (out / ('before-' + p.name)).write_bytes(p.read_bytes())
limitations = [
    'Nine fresh private application sessions cover three presets and three repetitions. Each fixed slot/kind has8warm and100measured observations:7776forward changes,7776ordinary undos and54432actions.504measured groups remain separate; exact cycle/path variants have34/33/33measured points, not100each.',
    'Every action and complete IPC reply is retained. Full review pages, acknowledgements, complete file sides, approval/apply and actual undo deliveries were checked. An independent semantic oracle reconstructs the entire intended scene, navigation or prefab edit and rejects unrelated source changes; it does not invoke the product implementation.',
    'All proposals and durable transaction receipts remain. Ordinary new edits after undo truncate the redo branch, leaving8entries at cursor0after each final partial batch. Source restoration does not establish solver or external-I/O rollback.',
    'Renderer delivery, visible-content readiness and two animation callbacks are distinct endpoints. Scripted DOM activation is not physical input or compositor presentation. Human reading and decision time remain outside this collection.',
    'Main handler and observer payload wall spans remain separate. Pending approval spans include the review workflow. Serialization, compression and journal overhead remain in observed response time; final journal bookkeeping is not isolated or subtracted. No observer-equivalence or pure CPU/transport cost claim.',
    'All measured distributions and slow samples remain against the unchanged1000msreference. A complete, verified collection does not by itself establish performance qualification, including when all observed P95values are within the reference.',
    'The independent verifier was strengthened after collection started; its prior bytes and source-oracle tests are retained. No bound collection or application inputs changed. The source-oracle tests cover72historical real transitions and8corruption controls; the full report separately checks all7776current transitions.',
    'Physical input/compositor, comprehensive observation perturbation, complete native frame and memory qualification, remaining GUI build/phase coverage, R16 formal dependency and deferred second physical audio remain. Original24R17mappings,48tasks192cases and formal33/48 stay unchanged.',
]
audit = {'identity': 'r17-workbench-authoring-cost-audit/2', 'status': 'SCOPED_FULL_WORKBENCH_COST_COLLECTED', 'parent': parent_ref, 'verificationAttempt': ref(attempt_path), 'verification': attempt['verification'], 'verifierRevision': ref(revision_path), 'sourceOracleCheck': revision['check'], 'coverage': coverage, 'aboveReferenceP95': findings, 'protected': parent['protected'], 'limitations': limitations, 'recorder': ref(__file__), 'qualification': 'NOT_RUN', 'formalAdmission': False}
write(out / 'audit.json', audit)
entry = {'status': audit['status'], 'audit': ref(out / 'audit.json'), 'remaining': limitations, 'qualification': 'NOT_RUN', 'formalAdmission': False}
note = f'工作台完整成本采样已独立核验：3预设×3重复，共7776次修改、7776次撤销、54432个动作；504个测量组各100点，暖场与路径变体分列，9个会话正常关闭。完整审阅内容和源文件语义另由独立oracle核对；超过原1000ms参考值的P95端点分布有{len(findings)}项，全部慢样本保留。仅登记采集与核验结果，观察扰动、物理输入/呈现、整帧/内存及原案例正式资格仍未关闭；正式33/48不变。'
new_status, new_assembly = copy.deepcopy(status), copy.deepcopy(assembly)
new_status['currentWorkbenchAuthoringCost'] = entry
new_assembly['references']['workbenchAuthoringCost'] = entry
new_assembly['remainingWork']['human-and-query-timing'] += ' ' + note
new_status['next'] = '核查完整工作台矩阵的慢样本和观察扰动，按已冻结原预算处理实际缺陷；继续补齐真实GUI构建/内部阶段及完整帧/内存资格。不得将带观察器的局部耗时直接提升为原案例通过。R16正式依赖及第二真实音频仍按原指令暂缓。'
assert new_assembly['cases'] == assembly['cases']
write(docs[1], new_assembly)
new_status['currentOriginalCaseAssembly']['sha256'] = sha(docs[1])
write(docs[0], new_status)
heading, newline, rest = docs[2].read_text(encoding='utf8').partition('\n')
docs[2].write_text(heading + newline + '\n2026-10-14 R17工作台完整成本采样：' + note + ' 见[采样审计](../' + (out / 'audit.json').relative_to(ROOT).as_posix() + ')。\n' + rest, encoding='utf8')
assert read(docs[1])['cases'] == assembly['cases']
for p, h in parent['protected'].items():
    assert sha(p) == h, p
write(out / 'registration.json', {'status': 'REGISTERED_WITH_ORIGINAL_CASES_UNCHANGED', 'audit': ref(out / 'audit.json'), 'documents': [ref(p) for p in docs], 'formalAdmission': False})
print(json.dumps({'audit': ref(out / 'audit.json'), 'coverage': coverage, 'aboveReferenceP95': len(findings)}))
