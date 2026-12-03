"""Register independently verified host measurements without formal admission."""
import copy
import hashlib
import json
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r17-upload-host-cost'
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


contract_path = ROOT / 'docs/testing/R17-UPLOAD-HOST-COST-v1.json'
contract = read(contract_path)
parent_path = ROOT / contract['parent']
parent = read(parent_path)
assert sha(parent_path) == '902f5d53aa9cbd06ff17102c93f2ba80a537e6f713787a7104fe53f731316d14'
verify(parent['hashes'])
verify(parent['protected'])
verification_path = Path(sys.argv[1]).resolve()
verification = read(verification_path)
assert verification['identity'] == 'r17-upload-host-cost-verification/1'
assert verification['status'] == 'SCOPED_COLLECTION_VERIFIED'
assert verification['qualification'] == 'NOT_RUN' and verification['formalAdmission'] is False
assert verification['counts'] == {'expectedCells': 45, 'verifiedCells': 45, 'measuredRequests': 22500, 'warmRequests': 1800, 'normalCloses': 45}
verify(verification['hashes'])
for key in ['matrix', 'contract', 'verifier']:
    assert sha(verification[key]['path']) == verification[key]['sha256']
assert Path(verification['contract']['path']).resolve() == contract_path
matrix = read(verification['matrix']['path'])
assert matrix['status'] == 'PASS' and not matrix['changedInputs']
matrix_path = Path(verification['matrix']['path']).resolve()
review = verification['artifactIndexReview']
assert review['status'] == 'EXACT_PRE_FINAL_SELF_SNAPSHOT_RECONSTRUCTED'
assert review['finalManifest'] == verification['matrix']
assert sha(matrix_path) == '4a48945a229465cdd167f3ff87a0881dd9cb86f20dfe4515268a399d106dbd93'
entries = {Path(path).resolve(): digest for path, digest in matrix['artifacts'].items()}
assert len(entries) == len(matrix['artifacts']) == review['indexedFiles']
assert set(entries) == {path.resolve() for path in matrix_path.parent.rglob('*') if path.is_file()}
assert review['verifiedOtherFiles'] == len(entries) - 1
assert Path(review['originalSelfEntry']['path']).resolve() == matrix_path
assert entries[matrix_path] == review['originalSelfEntry']['sha256'] == 'a967bac43fe7deb9d946b06a725d576311c15881ffb6341358e6bc465071cafb'
assert sha(review['reconstructedSnapshot']['path']) == review['reconstructedSnapshot']['sha256'] == entries[matrix_path]
prior = {**matrix, 'status': 'RUNNING'}
del prior['changedInputs'], prior['artifacts']
assert read(review['reconstructedSnapshot']['path']) == prior
verify({str(path): digest for path, digest in entries.items() if path != matrix_path})
assert len(verification['groups']) == 45
for group in verification['groups']:
    assert sha(group['result']['path']) == group['result']['sha256']
    assert all(summary['latencyMs']['n'] == 100 for summary in group['summary'].values())

docs = [ROOT / 'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json', ROOT / 'docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json', ROOT / 'docs/ENGINE-FRAMEWORK-WORKFLOW.md']
status, assembly = map(read, docs[:2])
old_status, old_assembly = copy.deepcopy(status), copy.deepcopy(assembly)
assert 'currentPlayerUploadHostCost' not in status
assert len(assembly['cases']) == 24
assert all(case['mappingStatus'] == 'STATIC_MAPPING_NOT_RUN' for case in assembly['cases'])
out = Path(tempfile.mkdtemp(prefix='audit-', dir=BASE))
for path in docs:
    (out / ('before-' + path.name)).write_bytes(path.read_bytes())

limitations = [
    'Original manifest contains a stale self digest caused by Windows path separators. Its exact pre-final snapshot was reconstructed and hash-verified, every other indexed file verified, and the final manifest bound externally. Original samples and the failed verification attempt remain unchanged.',
    'Five unchanged current SDK10 fixtures across human service, source MCP and private packaged MCP, three repetitions each:45 independent sessions,22500 measured and1800 warm upload reads. Every operation has100 samples per entry/preset/repetition. Keep each distribution, original lateness and event/drop counts; do not pool categories or discard late calls.',
    'Call-to-return timing includes each actual service path. MCP also includes synchronous raw transcript persistence. Human service is not a GUI click-to-render endpoint. Measurements are repeated explicit calls at requested100ms pacing, one outstanding, not observed user interaction frequency or automatic panel polling.',
    'Held process handles bind PID and creation identity for the owned actor, service/server, packaged launcher and Player. CPU differences bracket the whole measured wait/read phase, with individual query brackets retained. Observer helpers and unrelated processes are excluded. Per-process CPU is not individual request causal CPU, whole-machine load, GPU time or physical memory.',
    'Semantic resource readiness and fixed warm request count do not establish scheduling steady state. Native services omit the earlier native-window-input-trace instrumentation; do not subtract earlier native paired timings as pure transport overhead. Source Tick endpoints are not complete authoritative commit traces or full-state equivalence.',
    'Current private application source/native hashes, tool identities, raw wire/journal, exact normal close witnesses and96DPI1280x720 window checks are retained. The native package hash was captured while live; the normally deleted scratch package itself was not archived and must not be described as reopenable retained bytes.',
    'Actual GUI timing/idle behavior, complete frame CPU/GPU timing, comprehensive observer perturbation, memory and performance/capacity qualification remain pending. No new numeric overhead tolerance or formal case acceptance is inferred. R16 dependency, P65-02 and R18 remain; second physical audio stays DEFERRED_NOT_RUN. Formal33/48,48tasks192cases and original24R17 static mappings remain unchanged.'
]
audit = {'identity': 'r17-upload-host-cost-audit/1', 'status': 'SCOPED_REAL_HOST_COST_COLLECTED_GUI_PENDING', 'functionalCollection': 'PASS', 'performanceQualification': 'NOT_RUN', 'diagnostic': 'MEASURED', 'parent': ref(parent_path), 'contract': ref(contract_path), 'verification': ref(verification_path), 'matrix': verification['matrix'], 'counts': verification['counts'], 'groups': verification['groups'], 'panelTriggerReview': verification['panelTriggerReview'], 'hashes': bindings, 'protected': parent['protected'], 'recorder': ref(__file__), 'limitations': limitations, 'qualification': 'NOT_RUN', 'formalAdmission': False}
audit['artifactIndexReview'] = review
audit['policy'] = ref(ROOT / 'docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json')
audit['originalCases'] = ['P88-02-C1', 'P88-02-C3', 'P88-02-C4']
audit['workloadCapacity'] = 'DECLARED_FIXTURES_AND_REPLY_BOUNDS_CHECKED_NOT_FULL_CAPACITY_QUALIFICATION'
audit['measurementEnvironment'] = ref(Path(verification['matrix']['path']).parent / 'preactor.json')
latency_observations = [observation for group in verification['groups'] for observation in group['latencyTargetObservation']['operations'].values()]
assert len(latency_observations) == 225
audit['performanceScope'] = {'sampledWarmReadLatency': 'MEASURED', 'separateOperationDistributions': 225, 'originalTargetMs': 1000, 'distributionsAboveOriginalP95Target': sum(not observation['p95WithinOriginalTarget'] for observation in latency_observations), 'requestsAboveOriginalTarget': sum(observation['exceedanceCount'] for observation in latency_observations), 'interpretation': 'Counts across separately retained distributions, not a pooled quantile or full performance/capacity qualification.'}
write(out / 'audit.json', audit)
entry = {'status': audit['status'], 'audit': ref(out / 'audit.json'), 'remaining': limitations, 'qualification': 'NOT_RUN', 'formalAdmission': False}
status['currentPlayerUploadHostCost'] = entry
assembly['references']['playerUploadHostCost'] = entry
note = '五预设的人工服务、源码MCP、隔离应用MCP真实入口成本已完成独立核验：45会话、22500测量及1800热身读取、45正常关闭，各入口/预设/轮次/类别保留100样本分布与迟到记录。按PID和创建身份持有句柄测量整段进程CPU，不能归为单请求纯开销；MCP计时含同步原始回执保存，GUI按钮响应仍待实测。普通服务未启用旧原生窗口轨迹，不能跨观察边界直接相减。正式33/48不变。'
assembly['remainingWork']['system-resource-cost-attribution'] += ' ' + note
for case in assembly['cases']:
    if case['id'] in ['P88-02-C1', 'P88-02-C3', 'P88-02-C4']:
        case['reconciliation'] += ' ' + note
status['next'] = '继续实际Workbench显式读取的响应与空闲行为测量，并推进完整帧、观察扰动和性能容量资格；保留本轮各真实入口独立分布，不能以普通服务计时代替GUI或跨不同轨迹配置做纯开销相减。R16依赖、第二真实音频暂缓、48任务192案例和正式33/48保持。'
write(docs[1], assembly)
status['currentOriginalCaseAssembly']['sha256'] = sha(docs[1])
write(docs[0], status)
heading, newline, rest = docs[2].read_text(encoding='utf8').partition('\n')
docs[2].write_text(heading + newline + '\n2026-10-14 R17真实宿主观察成本：' + note + ' 见[真实宿主成本诊断](../' + (out / 'audit.json').relative_to(ROOT).as_posix() + ')。\n' + rest, encoding='utf8')

actual, mapped = map(read, docs[:2])
actual.pop('currentPlayerUploadHostCost')
for key in ['next', 'currentOriginalCaseAssembly']:
    actual[key] = old_status[key]
assert actual == old_status
mapped['references'].pop('playerUploadHostCost')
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
