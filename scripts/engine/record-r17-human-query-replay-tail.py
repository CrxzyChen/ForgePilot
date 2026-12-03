"""Register selected human timing evidence without promoting original case status."""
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

audit_path = Path(sys.argv[1]).resolve()
assert len(sys.argv) == 2
audit = read(audit_path)
assert audit['status'] == 'PASS_SELECTED_HUMAN_QUERY_REPLAY_TAIL'
assert (audit['independentParents'], audit['completeReturns'], audit['independentReplays'], audit['checkedTicks'], audit['measuredGroups']) == (9, 2925, 972, 23328, 27)
assert len(audit['controls']) == 10 and all(c['status'] == 'REJECTED' for c in audit['controls']) and not audit['exceedingGroups']
for p, h in (audit['hashes'] | audit['protected']).items():
    assert sha(ROOT / p) == h, p
groups = [g for c in audit['cells'] for g in c['groups']]
ranges = [{'command': command, 'p95MinMs': min(g['p95'] for g in groups if g['command'] == command),
           'p95MaxMs': max(g['p95'] for g in groups if g['command'] == command),
           'maxMs': max(g['max'] for g in groups if g['command'] == command)}
          for command in ('runtime.sdk.describe', 'component.types', 'runtime.run_replay')]
port = {'path': audit_path.relative_to(ROOT).as_posix(), 'sha256': sha(audit_path), 'profile': 'docs/testing/R17-HUMAN-QUERY-REPLAY-TAIL-v1.json',
        'status': audit['status'], 'independentParents': 9, 'completeReturns': 2925, 'independentReplays': 972,
        'checkedTicks': 23328, 'measuredGroups': 27, 'measuredRequests': 2700, 'negativeControls': 10,
        'verifiedBindings': len(audit['hashes']), 'timingRanges': ranges, 'scope': audit['entryScope'],
        'limits': audit['limits'], 'qualification': 'NOT_RUN', 'formalAdmission': False}
documents = [ROOT / 'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json',
             ROOT / 'docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json', ROOT / 'docs/ENGINE-FRAMEWORK-WORKFLOW.md']
old_status, old_assembly = map(read, documents[:2])
assert 'currentHumanQueryReplayTail' not in old_status and 'humanQueryReplayTail' not in old_assembly['references']
status, assembly = copy.deepcopy(old_status), copy.deepcopy(old_assembly)
note = ('补齐source人工共享注册表查询/回放采样：三预设×三轮独立Node进程，各8预热+100测量，27组P95均在原1000ms内；'
        '2925完整WorkspaceCommandResult、972独立回放、23328原Tick哈希和10个错误证据反例已独立核对。'
        '计时含executeAsync到完整工作区结果返回，不含之后序列化/证据保存；不同于MCP传输端点，不做跨时期因果相减。'
        'GUI/打包人工入口、编辑/审阅/撤销事务、冷构建、内部阶段、观察扰动和内存资格仍待完成；不提升原案例正式状态。')
status['currentHumanQueryReplayTail'] = port
status['next'] = ('所选人工source查询/回放尾部采样已完成，见currentHumanQueryReplayTail，复用27组和所有原始返回，不重复无变化矩阵。'
                  '继续人工编辑/审阅/撤销与GUI、冷构建分类、内部阶段和实际未覆盖观察路径；沿原案例而非继续堆叠无关诊断。'
                  'R16内存独立标定/完整GPU帧、正式依赖、R18资格及第二物理音频暂缓保持。')
assembly['references']['humanQueryReplayTail'] = port
assembly['latestHumanQueryReplayTail'] = port
assembly['remainingWork']['human-and-query-timing'] = note
for case in assembly['cases']:
    if case['id'] in ('P89-01-C4', 'P89-02-C2'):
        case['evidence'].append('humanQueryReplayTail')
        case['reconciliation'] += ' ' + note
out = Path(tempfile.mkdtemp(prefix='registration-', dir=ROOT / 'artifacts/engine-functional/r17-human-query-replay-tail'))
before = {str(p.relative_to(ROOT)): sha(p) for p in documents}
for p in documents:
    (out / ('before-' + p.name)).write_bytes(p.read_bytes())
write(documents[1], assembly)
assert status['currentOriginalCaseAssembly']['path'] == 'docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json'
status['currentOriginalCaseAssembly']['sha256'] = sha(documents[1])
write(documents[0], status)
workflow = documents[2].read_text(encoding='utf-8')
heading, newline, rest = workflow.partition('\n')
entry = ('2026-10-12 R17人工共享入口查询/回放尾部采样：' + note +
         ' 各类别P95范围(ms)：' + json.dumps(ranges, ensure_ascii=False, separators=(',', ':')) +
         '。见[人工查询回放采样审核](../' + port['path'] + ')。正式33/48不变。')
documents[2].write_bytes((heading + newline + '\n' + entry + '\n' + rest).encode('utf-8'))
# Verify only authorized evidence ports and text were changed; original case states remain byte-equivalent as values.
after_status, after_assembly = map(read, documents[:2])
assert after_status.pop('currentHumanQueryReplayTail') == port
assert after_status['currentOriginalCaseAssembly']['sha256'] == sha(documents[1])
after_status['currentOriginalCaseAssembly'] = old_status['currentOriginalCaseAssembly']
after_status['next'] = old_status['next']
assert after_status == old_status
assert after_assembly['references'].pop('humanQueryReplayTail') == port
assert after_assembly.pop('latestHumanQueryReplayTail') == port
after_assembly['remainingWork']['human-and-query-timing'] = old_assembly['remainingWork']['human-and-query-timing']
for case, old in zip(after_assembly['cases'], old_assembly['cases'], strict=True):
    if case['id'] in ('P89-01-C4', 'P89-02-C2'):
        assert case['evidence'].pop() == 'humanQueryReplayTail'
        assert case['reconciliation'] == old['reconciliation'] + ' ' + note
        case['reconciliation'] = old['reconciliation']
assert after_assembly == old_assembly
assert documents[2].read_text(encoding='utf-8').replace('\n' + entry + '\n', '', 1) == workflow
for p, h in audit['protected'].items():
    assert sha(ROOT / p) == h, p
record = {'identity': 'r17-human-query-replay-tail-registration/1', 'status': 'PASS_SCOPED_REGISTRATION',
          'audit': port, 'script': {'path': str(Path(__file__).resolve()), 'sha256': sha(__file__)},
          'before': before, 'after': {str(p.relative_to(ROOT)): sha(p) for p in documents},
          'assemblyReferenceRefresh': {'before': old_status['currentOriginalCaseAssembly'], 'after': status['currentOriginalCaseAssembly'],
                                       'scope': 'Mutable static mapping reference only; no executed acceptance inferred.'},
          'protected': audit['protected'], 'qualification': 'NOT_RUN', 'formalAdmission': False}
write(out / 'record.json', record)
print(json.dumps({'path': str(out / 'record.json'), 'sha256': sha(out / 'record.json'), 'status': record['status'], 'timingRanges': ranges}, ensure_ascii=False))
