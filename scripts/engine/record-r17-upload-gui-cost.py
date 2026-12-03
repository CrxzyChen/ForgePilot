"""Attach independently verified GUI measurements without changing original cases."""
import copy
import hashlib
import json
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r17-upload-gui-cost'
CACHE = {}
bindings = {}


def read(path):
    return json.loads(Path(path).read_text(encoding='utf8'))


def sha(path):
    path = Path(path).resolve()
    stat = path.stat()
    key = (str(path), stat.st_size, stat.st_mtime_ns)
    if key not in CACHE:
        with path.open('rb') as stream:
            CACHE[key] = hashlib.file_digest(stream, 'sha256').hexdigest()
    return CACHE[key]


def ref(path):
    path = Path(path).resolve()
    return {'path': path.relative_to(ROOT).as_posix(), 'sha256': sha(path)}


def write(path, value):
    Path(path).write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf8')


def verify(hashes):
    for path, digest in hashes.items():
        assert sha(path) == digest, path
        bindings[str(Path(path).resolve())] = digest


verification_path = Path(sys.argv[1]).resolve()
verification = read(verification_path)
assert verification['identity'] == 'r17-upload-gui-cost-verification/1'
assert verification['status'] == 'SCOPED_GUI_COLLECTION_VERIFIED'
assert verification['qualification'] == 'NOT_RUN' and verification['formalAdmission'] is False
assert verification['counts'] == {'sessions': 15, 'measuredActivations': 7500, 'warmActivations': 600, 'normalCloses': 15, 'idleWindows': 30, 'nominalIdleSeconds': 300}
verify(verification['hashes'])
for key in ['matrix', 'contract', 'verifier', 'hostVerification']:
    assert sha(verification[key]['path']) == verification[key]['sha256']
matrix = read(verification['matrix']['path'])
assert matrix['status'] == 'PASS' and not matrix['changedInputs']
verify(matrix['artifacts'])
assert len(verification['groups']) == 15
for group in verification['groups']:
    assert sha(group['result']['path']) == group['result']['sha256']
    assert sha(group['screenshot']['path']) == group['screenshot']['sha256']
    assert len(group['summaries']) == 5
    assert all(summary['domSettledMs']['n'] == 100 for summary in group['summaries'].values())

docs = [ROOT / 'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json', ROOT / 'docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json', ROOT / 'docs/ENGINE-FRAMEWORK-WORKFLOW.md']
status, assembly = map(read, docs[:2])
old_status, old_assembly = copy.deepcopy(status), copy.deepcopy(assembly)
parent_ref = status['currentPlayerUploadHostCost']['audit']
parent_path = ROOT / parent_ref['path']
assert sha(parent_path) == parent_ref['sha256']
parent = read(parent_path)
assert parent['identity'] == 'r17-upload-host-cost-audit/1'
assert parent['status'] == 'SCOPED_REAL_HOST_COST_COLLECTED_GUI_PENDING'
assert (ROOT / parent['verification']['path']).resolve() == Path(verification['hostVerification']['path']).resolve()
assert parent['verification']['sha256'] == verification['hostVerification']['sha256']
verify(parent['hashes'])
verify(parent['protected'])
assert 'currentPlayerUploadGuiCost' not in status
assert len(assembly['cases']) == 24 and all(case['mappingStatus'] == 'STATIC_MAPPING_NOT_RUN' for case in assembly['cases'])
out = Path(tempfile.mkdtemp(prefix='audit-', dir=BASE))
for path in docs:
    (out / ('before-' + path.name)).write_bytes(path.read_bytes())

limitations = verification['limitations'] + [
    'Five unchanged current SDK10 presets across three private full-application repetitions:15 sessions,7500 measured and600 warm button activations. Retain75 separate operation distributions, each with100 measured samples. Lateness, all raw replies and actual table reconciliation remain; no pooled samples or favorable repeats.',
    'DOM activation, DOM-settled observation, first animation-frame callback and second callback are separate renderer-clock endpoints. Main handler time excludes the subsequent synchronous journal append; GUI endpoints include it. Main/renderer clock origins are retained but no cross-clock pure transport or rendering subtraction is claimed.',
    'Each of30 fixed ten-second idle windows has no diagnostic IPC between its recorded sequence boundaries. This finite idle evidence is not zero ordinary rendering, zero CPU, or proof about all future behavior. Normal lifecycle/resource requests remain outside idle intervals.',
    'Held CPU process identities cover the selected live owned main/renderer/GPU/auxiliary and Player processes across the measured phase. Helpers and unrelated processes are excluded; transient unbound processes and full machine contention remain outside this attribution. Per-process CPU includes observer work and waits, not pure diagnostic CPU.',
    'GUI functional delivery and observed response/cost are scoped additions to the host collection. Complete frame CPU/GPU coverage, comprehensive observer perturbation, physical memory and performance/capacity qualification remain pending. R16 dependency, P65-02, R18 and second physical audio DEFERRED_NOT_RUN remain. No original case or formal33/48 status changes.'
]
audit = {'identity': 'r17-upload-gui-cost-audit/1', 'status': 'SCOPED_GUI_RESPONSE_AND_IDLE_COLLECTED', 'functionalCollection': 'PASS', 'diagnostic': 'MEASURED', 'performanceQualification': 'NOT_RUN', 'parent': ref(parent_path), 'verification': ref(verification_path), 'contract': verification['contract'], 'matrix': verification['matrix'], 'counts': verification['counts'], 'groups': verification['groups'], 'hashes': bindings, 'protected': parent['protected'], 'recorder': ref(__file__), 'limitations': limitations, 'qualification': 'NOT_RUN', 'formalAdmission': False}
audit['policy'] = ref(ROOT / 'docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json')
audit['originalCases'] = ['P88-02-C1', 'P88-02-C3', 'P88-02-C4']
audit['workloadCapacity'] = 'DECLARED_FIXTURES_AND_REPLY_BOUNDS_CHECKED_NOT_FULL_CAPACITY_QUALIFICATION'
audit['measurementEnvironment'] = ref(Path(verification['matrix']['path']).parent / 'preactor.json')
latency_observations = [observation for group in verification['groups'] for observation in group['latencyTargetObservation']['operations'].values()]
assert len(latency_observations) == 75
audit['performanceScope'] = {'sampledGuiResponse': 'MEASURED', 'separateOperationDistributions': 75, 'referenceTargetMs': 1000, 'exceedanceCounts': {key: sum(observation[key] for observation in latency_observations) for key in ['domSettledExceedanceCount', 'firstAnimationFrameExceedanceCount', 'secondAnimationFrameExceedanceCount']}, 'interpretation': 'Separate GUI endpoint comparisons to the existing hot semantic reference, not a pooled quantile, physical-input latency or complete performance qualification.'}
write(out / 'audit.json', audit)
entry = {'status': audit['status'], 'audit': ref(out / 'audit.json'), 'remaining': limitations, 'qualification': 'NOT_RUN', 'formalAdmission': False}
status['currentPlayerUploadGuiCost'] = entry
assembly['references']['playerUploadGuiCost'] = entry
note = '五预设的真实Workbench显式读取已独立核验：15隔离应用会话、7500测量及600热身按钮触发、15正常关闭；75组独立分布分别保留DOM更新和两次动画帧回调时点，并逐次核对原始回复、表格字节、汇总和Tick/设备/渲染尝试。30个固定10秒空闲窗口未发出诊断IPC。脚本DOM触发不是物理输入，动画帧回调不是实际呈现；进程CPU包括观察器工作，完整帧、全面扰动与性能容量资格仍待完成。正式33/48不变。'
assembly['remainingWork']['system-resource-cost-attribution'] += ' ' + note
for case in assembly['cases']:
    if case['id'] in ['P88-02-C1', 'P88-02-C3', 'P88-02-C4']:
        case['reconciliation'] += ' ' + note
status['next'] = '宿主与Workbench显式读取成本、有限空闲行为已形成局部证据；继续处理当前合同/类型真实失败，并按原P88/P89案例核对剩余归因、观察扰动及资格。整帧与输入可见要求按适用轮次分别推进，不因诊断控制与整帧采样不兼容就自动扩张实时诊断协议。不得把DOM回调当物理呈现、把进程CPU当单请求纯开销，或把有限空闲窗口当全部默认路径证明。保留R16依赖、第二真实音频暂缓、48任务192案例和正式33/48。'
write(docs[1], assembly)
status['currentOriginalCaseAssembly']['sha256'] = sha(docs[1])
write(docs[0], status)
heading, newline, rest = docs[2].read_text(encoding='utf8').partition('\n')
docs[2].write_text(heading + newline + '\n2026-10-14 R17真实界面观察成本：' + note + ' 见[真实界面成本诊断](../' + (out / 'audit.json').relative_to(ROOT).as_posix() + ')。\n' + rest, encoding='utf8')

actual, mapped = map(read, docs[:2])
actual.pop('currentPlayerUploadGuiCost')
for key in ['next', 'currentOriginalCaseAssembly']:
    actual[key] = old_status[key]
assert actual == old_status
mapped['references'].pop('playerUploadGuiCost')
assert mapped['remainingWork']['system-resource-cost-attribution'] == old_assembly['remainingWork']['system-resource-cost-attribution'] + ' ' + note
mapped['remainingWork'] = old_assembly['remainingWork']
for case, old in zip(mapped['cases'], old_assembly['cases'], strict=True):
    if case['id'] in ['P88-02-C1', 'P88-02-C3', 'P88-02-C4']:
        assert case['reconciliation'] == old['reconciliation'] + ' ' + note
        case['reconciliation'] = old['reconciliation']
assert mapped == old_assembly
verify(parent['protected'])
write(out / 'registration.json', {'audit': entry['audit'], 'docs': {str(path): sha(path) for path in docs}, 'protected': parent['protected'], 'formalAdmission': False})
print(json.dumps({'audit': entry['audit'], 'counts': audit['counts']}))
