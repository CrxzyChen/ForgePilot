"""Repair missing original-case references without promoting historical evidence."""
import copy
import hashlib
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]
def read(p): return json.loads((ROOT / p).read_text(encoding='utf-8'))
def sha(p):
    with (ROOT / p).open('rb') as source: return hashlib.file_digest(source, 'sha256').hexdigest()
def write(p, value): (ROOT / p).write_bytes((json.dumps(value, ensure_ascii=False, indent=2) + '\n').encode())

docs = [Path('docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json'), Path('docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json'), Path('docs/ENGINE-FRAMEWORK-WORKFLOW.md')]
status, assembly = map(read, docs[:2]); old_status, old_assembly = copy.deepcopy(status), copy.deepcopy(assembly)
mapping = {
    'controllerGpuDiagnostics': 'currentNativeControllerGpuDiagnostics',
    'playerDiagnosticCommandsV7': 'currentPlayerControllerGpuDelivery',
    'playerFrameTargets': 'currentPlayerFrameTargetAccounting',
    'playerDiagnosticCommandsV8': 'currentPlayerDiagnosticCommandsV8',
}
assert all(k not in assembly['references'] for k in mapping)
assert 'currentDiagnosticCaseReconciliation' not in status
bindings = {str(Path(__file__).resolve()): sha(Path(__file__).resolve())}; receipts = {}; records = {}
for alias, name in mapping.items():
    port = status[name]; path = port.get('path', port.get('receipt')); expected = port.get('sha256', port.get('receiptSha256'))
    assert path and expected and sha(path) == expected
    record = read(path); assert record['qualification'] == 'NOT_RUN' and record['formalAdmission'] is False
    receipts[alias] = {'path': path, 'sha256': expected, 'status': record['status']}
    records[alias] = record; bindings[path] = expected

# These exact native implementation files still match the newest delivery receipt.
# Earlier renderer snapshots and MCP transport revisions are not silently promoted.
latest = records['playerDiagnosticCommandsV8']['bindings']
selected = ['controller_gpu_diagnostics.rs', 'native_controller_gpu.rs', 'native_sprite_instances.rs', 'renderer_diagnostics.rs', 'renderer_frame_targets.rs']
for name in selected:
    path = ROOT / 'crates/player/src' / name
    assert sha(path) == latest[str(path)], path
    bindings[str(path)] = sha(path)
mcp = ROOT / 'studio/server/engine-mcp-server.ts'
mcp_applicability = {'path': str(mcp), 'recorded': latest[str(mcp)], 'current': sha(mcp),
    'scope': 'RECEIPT_MAPPING_ONLY_NOT_CURRENT_TRANSPORT_REQUALIFICATION'}
bindings[str(mcp)] = sha(mcp)
protected = read('artifacts/engine-functional/r17-cold-build-tail/audit-fd4jq0jz/record.json')['protected']
assert all(sha(p) == h for p, h in protected.items())

base = ROOT / 'artifacts/engine-functional/r17-diagnostic-case-reconciliation'; base.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='record-', dir=base))
before = {str(p): sha(p) for p in docs}
for p in docs: (out / ('before-' + p.name)).write_bytes((ROOT / p).read_bytes())
note = ('补齐原案例此前漏挂的四份已登记证据：control/6的两段控制器GPU计算与session/7人工/MCP/工作台交付，以及control/7 resources/3的帧目标逻辑载荷与session/8交付。'
        '本次仅核对四份不可变回执及五个当前原生实现文件绑定；原回执的失败、修订时代和限制保留，不冒称重执行全部旅程。MCP传输源码已另有后续构建观察修改，旧旅程不据此自动提升为当前完整资格。'
        '上传成本及逐资源文件/字段/上传Tick、其他未观察动画/后端阶段、观察扰动和内存/整轮资格仍未完成；当前资源snapshot的观察Tick不是上传Tick，精灵累计上传计数不是逐事件归因。')
remaining = ('已交付主/阴影GPU通道、控制器morph-skin及validate-pack两段计算、精灵累计上传计数和帧目标逻辑载荷；分别见playerGpuDiagnostics、controllerGpuDiagnostics、playerDiagnosticCommandsV7、playerFrameTargets及playerDiagnosticCommandsV8，保持各回执实际修订与范围。'
             '继续实现上传成本及动态资源的文件/字段/实际上传Tick归因，并覆盖其他未观察的动画/后端阶段；累计计数或观察帧不能代替上传事件。观察扰动、内存、完整性能和逐域Inspector真实人工/AI旅程仍单列。第二物理音频暂缓，原案例正式状态不变。')
record = {'identity': 'r17-diagnostic-case-reconciliation/1', 'status': 'MISSING_REFERENCES_RECONCILED_NO_NEW_CASE_ACCEPTANCE',
    'case': 'P88-02-C1', 'receipts': receipts, 'currentNativeFilesMatched': selected,
    'mcpSourceApplicability': mcp_applicability, 'hashes': bindings, 'protected': protected,
    'nextImplementationEntry': {'files': ['crates/player/src/native_sprite_instances.rs', 'crates/player/src/renderer_diagnostics.rs'],
        'finding': 'Actual sprite write_buffer/create_buffer_init operations currently produce cumulative output_uploads/output_bytes only. Resource reports carry an observation/source Tick and aggregate dynamic groups; they explicitly exclude upload Tick attribution.',
        'status': 'SOURCE_INSPECTION_ONLY_NO_RUNTIME_BASELINE',
        'constraints': 'Freeze a versioned semantic attribution contract and execute a failure baseline before implementation. Preserve private slot ownership; no public pointers/array-index handles. Current cold-matrix source epoch must remain unchanged.'},
    'scope': note, 'qualification': 'NOT_RUN', 'formalAdmission': False}
write(out / 'record.json', record)
port = {'path': (out / 'record.json').relative_to(ROOT).as_posix(), 'sha256': sha(out / 'record.json'),
        'status': record['status'], 'case': record['case'], 'qualification': 'NOT_RUN', 'formalAdmission': False}
for alias, name in mapping.items(): assembly['references'][alias] = copy.deepcopy(status[name])
case = next(c for c in assembly['cases'] if c['id'] == 'P88-02-C1')
case['evidence'].extend(mapping); case['reconciliation'] += ' ' + note
assembly['remainingWork']['system-resource-cost-attribution'] = remaining
write(docs[1], assembly)
status['currentDiagnosticCaseReconciliation'] = port
status['currentOriginalCaseAssembly']['sha256'] = sha(docs[1]); write(docs[0], status)
workflow = (ROOT / docs[2]).read_text(encoding='utf-8'); heading, newline, rest = workflow.partition('\n')
entry = '2026-10-12 R17原案例诊断证据补链：' + note + ' 见[范围核对](../' + port['path'] + ')。'
(ROOT / docs[2]).write_bytes((heading + newline + '\n' + entry + '\n' + rest).encode())

current, mapped = map(read, docs[:2]); assert current.pop('currentDiagnosticCaseReconciliation') == port
assert current['currentOriginalCaseAssembly']['sha256'] == sha(docs[1])
current['currentOriginalCaseAssembly'] = old_status['currentOriginalCaseAssembly']; assert current == old_status
for alias, name in mapping.items(): assert mapped['references'].pop(alias) == old_status[name]
case = next(c for c in mapped['cases'] if c['id'] == 'P88-02-C1')
old = next(c for c in old_assembly['cases'] if c['id'] == case['id'])
assert case['evidence'] == old['evidence'] + list(mapping) and case['reconciliation'] == old['reconciliation'] + ' ' + note
case['evidence'] = old['evidence']; case['reconciliation'] = old['reconciliation']
assert mapped['remainingWork']['system-resource-cost-attribution'] == remaining
mapped['remainingWork']['system-resource-cost-attribution'] = old_assembly['remainingWork']['system-resource-cost-attribution']
assert mapped == old_assembly
assert (ROOT / docs[2]).read_text(encoding='utf-8').replace('\n' + entry + '\n', '', 1) == workflow
assert all(sha(p) == h for p, h in protected.items())
write(out / 'registration.json', {'identity': 'r17-diagnostic-case-reconciliation-registration/1', 'record': port,
      'before': before, 'after': {str(p): sha(p) for p in docs}, 'protected': protected,
      'qualification': 'NOT_RUN', 'formalAdmission': False})
print(json.dumps({'path': str(out / 'record.json'), 'sha256': sha(out / 'record.json'), 'receipts': len(receipts),
                  'currentNativeFileMatches': len(selected), 'status': record['status']}))
