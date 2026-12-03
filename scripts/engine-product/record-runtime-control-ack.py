"""Bind the ordinary scalar control delivery and retain prior full-response failures."""
import hashlib
import json
import pathlib
import tempfile

root = pathlib.Path.cwd()
read = lambda p: json.loads(pathlib.Path(p).read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
key = lambda p: str(pathlib.Path(p).resolve()).lower()
hashes = {}
before_path = 'artifacts/engine-product/N08/runtime-control-ack-before-wdthemmr/result.json'
before = read(before_path)
archived = {}
for row in before['sources']:
    assert sha(row['snapshot']) == row['sha256']
    archived[(key(row['source']), row['sha256'])] = row['snapshot']
for source, snapshots in [
    ('scripts/engine-product/analyze-controller-gpu-timeline.mjs', ['analyze-controller-gpu-continuous-first.mjs']),
    ('scripts/engine-product/capture-runtime-control-ack.mjs', ['capture-runtime-control-ack-first.mjs']),
    ('scripts/engine-product/measure-resume-response-cost.mjs', ['measure-resume-response-cost-first.mjs', 'measure-resume-response-cost-second.mjs', 'measure-resume-response-cost-third.mjs']),
]:
    for name in snapshots:
        p = root / 'artifacts/engine-product/N08' / name
        archived[(key(source), sha(p))] = p


def include(p):
    hashes[str(p)] = sha(p)


def bind(mapping):
    for p, h in mapping.items():
        target = p if sha(p) == h else archived.get((key(p), h))
        assert target and sha(target) == h, p
        include(target)


previous = 'artifacts/engine-product/N08/controller-gpu-timeline-progress-wenwhfel/result.json'
bind(read(previous)['hashes'])
include(previous)
include(before_path)
for p in archived.values():
    include(p)
gates = [
    ('resume-response-cost/run-qSIUav', 'FAIL', 1),
    ('resume-response-cost/run-P5awkq', 'PASS', 1),
    ('runtime-control-ack/run-4iMtZO', 'PASS', 4),
    ('workspace-query-copy/run-LAaXrk', 'PASS', 3),
    ('runtime-control-window/run-TIHDeM', 'PASS', 1),
]
for suffix, status, count in gates:
    path = root / ('artifacts/engine-functional/N08/' + suffix + '/result.json')
    g = read(path)
    assert g['status'] == status and len(g['cases']) == count
    assert all(c['status'] == status for c in g['cases'])
    assert g['skips'] == g['changedInputs'] == []
    assert len(g['failures']) == (1 if status == 'FAIL' else 0)
    bind(g['hashes'])
    bind(g['artifactHashes'])
    include(path)
phase_path = 'artifacts/engine-product/N08/resume-response-cost-BQLzNH/phases.json'
phases = read(phase_path)
assert len(phases) == 12 and all(r['after']['status'] == 'running' and r['after']['overload'] is None for r in phases)
phase_metrics = {name: [p['end'] - p['start'] for r in phases for p in r['phases'] if p['phase'] == name]
                 for name in ['native-execute', 'snapshot', 'runtime-clone']}
assert all(len(values) == 12 for values in phase_metrics.values())
capture = root / 'artifacts/engine-product/N08/studio-engine-profile-prepared-MxxK0d/capture-y7ccS3'
for name in ['early-candidate-analysis.json', 'controller-gpu-analysis.json']:
    analysis = read(capture / name)
    bind(analysis['bindings'])
    include(capture / name)
assert analysis['status'] == 'MEASURED_NOT_QUALIFIED' and analysis['measured'] == 166
assert analysis['pending'] == analysis['measuredWithoutCompletedFence'] == []
assert analysis['queries']['created'] == analysis['queries']['deleted'] == 166 and analysis['queries']['live'] == 0
assert analysis['leftCensoredCpuPicture'] is None and analysis['completedPictureCpuMs']['count'] == 667
assert len(analysis['negativeControls']) == 10
raw = read(capture / 'result.json')
assert raw['status'] == 'PASS' and raw['warmup'] == dict(tick=610, drained=True)
assert raw['beforeFinalPause'] == dict(tick=1527, status='running')
assert raw['profileRuntime']['status'] == 'paused' and not raw['profileRuntime'].get('hostScheduleOverload')
assert [(a['command'], a['entry']) for a in raw['controlActions']] == [
    ('runtime.resume', 'toolbar'), ('runtime.pause', 'toolbar'), ('runtime.resume', 'toolbar'), ('runtime.pause', 'menu')]
assert raw['retirement'] == dict(checked=13, alive=[]) and raw['exit'] == dict(code=0, signal=None)
assert raw['audioClosed']['liveCursors'] == 0 and raw['audioClosed']['starts'] == raw['audioClosed']['stops']
ledger = read(capture / 'ledger.json')['report']
assert ledger['status'] == ledger['completionClock']['status'] == 'COMPLETE'
assert ledger['omitted'] == ledger['completionClock']['omitted'] == 0
assert len(ledger['commits']) == len(ledger['completionClock']['commits']) == 1530
for p in (root / 'artifacts/engine-product/N08').glob('runtime-control-ack-*.log'):
    include(p)
for name in ['resume-response-cost.log', 'resume-response-cost-state.log', 'resume-response-cost-final.log', 'runtime-control-bridge-first.ts', 'runtime-control-preload-first.ts']:
    include(root / 'artifacts/engine-product/N08' / name)
for name in ['typecheck-final', 'lint-final', 'adapter-lint']:
    assert not (root / ('artifacts/engine-product/N08/runtime-control-ack-' + name + '.log')).read_text(encoding='utf8').strip()
old_prepared_path = 'artifacts/engine-product/N08/studio-engine-profile-prepared-fqan6j/prepared.json'
old_prepared = read(old_prepared_path)
assert sha(old_prepared['runtime']['path']) == old_prepared['runtime']['sha256']
include(old_prepared_path)
include(old_prepared['runtime']['path'])
include('artifacts/engine-product/N08/workspace-query-copy-BcRyT0/before.mjs')
for name in ['RESUME-RESPONSE-COST', 'RUNTIME-CONTROL-ACK', 'RUNTIME-CONTROL-WINDOW']:
    include('docs/development/contracts/N08-' + name + '.json')
include('scripts/engine-product/measure-resume-response-cost.mjs')
include('scripts/engine-product/capture-runtime-control-ack.mjs')
include(__file__)
record = dict(identity='n08-runtime-control-ack-progress/1', status='ORDINARY_CONTROL_ACK_IMPLEMENTED_AND_VERIFIED', qualification='NOT_RUN',
              previous=previous, before=before_path, gates=gates, phaseDiagnostic=dict(path=phase_path, milliseconds=phase_metrics, overloads=0),
              implementation='Project-bound scalar pause/resume IPC used by actual toolbar/menu; original native admission, scheduler and publication retained. Full workspace queries remain detached and unchanged.',
              analysis=str(capture / 'controller-gpu-analysis.json'), metrics={k: v for k, v in analysis.items() if k not in ['bindings', 'pairs']},
              controls=raw['controlActions'], warmup=raw['warmup'], beforeFinalPause=raw['beforeFinalPause'], measurement=raw['measurement'], retirement=raw['retirement'],
              failuresRetained=['Earlier ordinary full execute/read_state windows, including103098057ns first post-resume debt, remain failures. This change removes response work from UI controls; it does not qualify full diagnostic APIs.',
                                'First phase probe did not initialize its artifact before a warmup failure; missing phases.json masked the primary error. Second probe retained Unsupported live command for runtime.start; corrected only to existing runtime.run, without changing product admission.',
                                'Initial type/lint errors and sources retained. Original query-copy test selected its old native binary, which rejected advance_controller before the gate. Re-ran the unchanged3assertion cases with current prepared runtime via bound adapter; no compatibility fallback.'],
              limitations=['One15second instrumented ordinary UI journey, not sustained60Hz, full frame, OS presents, physical input latency or memory qualification.',
                           'Raw pause.roundTripMs=262.0232ms labels a full paused-state read after actual menu pause, not pause latency. It is excluded from control/input metrics. Future collector field renamed pausedStateReadRoundTripMs; original raw/source retained.',
                           'GPU batch P95=11.098112ms and complete-picture accumulated CPU P95=20.2ms are this window only; comparison against previous15.72ms GPU window is not an established speedup from control delivery.',
                           '166GPU queries retire,1530commits have no omissions,13owned processes exit normally. Screenshot inspected. Actual hearing remains deferred and administrator terminal has not been supplied.'],
              next='Continue measured renderer CPU/GPU work and full qualification without weakening numeric validation or16.7ms/100ms budgets; retain full-query overhead as a separate explicit diagnostic cost.', hashes=hashes)
plan_path = root / 'docs/development/ENGINE-PLAN.json'
plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
assert not any('runtime-control-ack-progress-' in p for p in task['evidence'])
out = pathlib.Path(tempfile.mkdtemp(prefix='runtime-control-ack-progress-', dir=root / 'artifacts/engine-product/N08')) / 'result.json'
out.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('普通暂停/继续接入项目绑定的标量回执IPC，避免时钟启动后的完整工作区快照与大型运行状态复制。真实混合场景12次恢复/暂停为0次快照和0次大型克隆；4项边界/生命周期、原3项完整查询所有权断言通过。实际Electron工具栏和菜单验证610Tick预热后暂停/恢复15秒，结束前仍运行且无欠账；1530提交零遗漏、166GPU查询释放、13进程正常退出。该窗口GPU批次P95=11.098112ms、667完成画面累计CPU P95=20.2ms，未提升性能资格。保留旧完整响应失败、过期测试二进制拒绝及初始诊断/类型错误；原pause.roundTripMs实际为暂停后完整状态读取，未作控制延迟证据。')
task['implementation']['remaining'][0] = '普通暂停/继续已去除完整快照响应并通过真实工具栏/菜单旅程；旧完整workspace.execute/read_state的同步观察成本仍需明确隔离和处理，不能据此宣称所有欠账已解决。继续降低已测渲染CPU/GPU成本（当前完成画面累计CPU P95=20.2ms），保持实际数值校验和全部60Hz/16.7ms/100ms预算，再完成所有负载/DPI/三次重复、真实呈现、输入与持续档案。'
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(result=str(out), boundFiles=len(hashes)), ensure_ascii=True))
