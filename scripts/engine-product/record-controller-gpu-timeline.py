"""Append measured GPU intervals; preserve failed resume windows and all source revisions."""
import hashlib
import json
import pathlib
import tempfile

root = pathlib.Path.cwd()
read = lambda p: json.loads(pathlib.Path(p).read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
hashes = {}
observer = root / 'scripts/engine-product/controller-gpu-timeline-observer.ts'
first = root / 'artifacts/engine-product/N08/controller-gpu-timeline-observer-first.ts'
archived = {(str(observer).lower(), sha(first)): first}


def include(p):
    hashes[str(p)] = sha(p)


def bind(mapping):
    for p, h in mapping.items():
        target = p if sha(p) == h else archived.get((str(pathlib.Path(p).resolve()).lower(), h))
        assert target and sha(target) == h, p
        include(target)


previous = 'artifacts/engine-product/N08/current-presentation-timeline-progress-ja7f4dbg/result.json'
bind(read(previous)['hashes'])
include(previous)
gates = [
    ('controller-gpu-timeline-observer/run-isb2EF', 'PASS', 3),
    ('controller-gpu-timeline-observer/run-kSZBhs', 'PASS', 3),
    ('early-candidate-timeline/run-Tyd273', 'FAIL', 1),
    ('early-candidate-timeline/run-zwdJK6', 'FAIL', 1),
    ('controller-gpu-continuous-timeline/run-kybb6s', 'PASS', 1),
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
base = root / 'artifacts/engine-product/N08/studio-engine-profile-prepared-WArona'
capture = base / 'capture-xhPk4L'
for name in ['early-candidate-analysis.json', 'controller-gpu-analysis.json']:
    analysis = read(capture / name)
    bind(analysis['bindings'])
    include(capture / name)
assert analysis['status'] == 'MEASURED_NOT_QUALIFIED'
assert analysis['measured'] == 167 and analysis['pending'] == analysis['measuredWithoutCompletedFence'] == []
assert analysis['queries']['created'] == analysis['queries']['deleted'] == 167 and analysis['queries']['live'] == 0
assert len(analysis['negativeControls']) == 10 and analysis['completedPictureCpuMs']['count'] == 670
raw = read(capture / 'result.json')
assert raw['warmup'] == dict(tick=600, status='running', continuous=True, drained=False)
assert raw['profileRuntime']['status'] == 'running' and not raw['profileRuntime'].get('hostScheduleOverload')
assert raw['retirement'] == dict(checked=13, alive=[]) and raw['exit'] == dict(code=0, signal=None)
for folder, count in [('capture-xhPk4L', 1549), ('capture-3oRx0c', 637), ('capture-aP7ckU', 630)]:
    ledger = read(base / folder / 'ledger.json')['report']
    assert ledger['status'] == ledger['completionClock']['status'] == 'COMPLETE'
    assert ledger['omitted'] == ledger['completionClock']['omitted'] == 0
    assert len(ledger['commits']) == len(ledger['completionClock']['commits']) == count
    if folder != 'capture-xhPk4L':
        failed = read(base / folder / 'result.json')
        assert failed['status'] == 'FAIL' and failed['cleanupExit'] == dict(code=0, signal=None)
        assert not failed.get('forcedCleanup')
failed = read(base / 'capture-aP7ckU/result.json')
assert failed['failedRuntime']['hostScheduleOverload']['initialDebtNs'] == 103098057
for p in (root / 'artifacts/engine-product/N08').glob('controller-gpu-*.log'):
    include(p)
include(first)
include(__file__)
for name in ['CONTROLLER-GPU-TIMELINE', 'CONTROLLER-GPU-CONTINUOUS-WINDOW']:
    include('docs/development/contracts/N08-' + name + '.json')
assert not (root / 'artifacts/engine-product/N08/controller-gpu-complete-lint.log').read_text(encoding='utf8').strip()
record = dict(identity='n08-controller-gpu-timeline-progress/1', status='GPU_INTERVAL_MEASURED', qualification='NOT_RUN',
              previous=previous, gates=gates, analysis=str(capture / 'controller-gpu-analysis.json'),
              metrics={k: v for k, v in analysis.items() if k not in ['bindings', 'pairs']},
              warmup=raw['warmup'], measurement=raw['measurement'], retirement=raw['retirement'],
              failedWindows=[dict(capture='capture-3oRx0c', commits=637, reason='Audio-running wait failed; no authoritative cause was captured.'),
                             dict(capture='capture-aP7ckU', commits=630, reason='First committed tick after warm resume paused at103098057ns host schedule debt; runtime failure is null and audio stops. One7.667712ms GPU query is not a distribution or proof of overload cause.')],
              next='Investigate and fix ordinary warm-resume response work without relaxing100ms overload or changing authoritative tick/input semantics; continue reducing measured GPU and completed-picture CPU costs before full qualification.',
              limitations=['Continuous15second diagnostic, not resume-control acceptance or performance qualification. Preserve both failed pause/resume windows.',
                           'GPU interval includes deformation plus first gather and GPU scheduling gaps. Readback, numeric validation, scene drawing and OS presents are outside it.',
                           'The first completed CPU picture is left-censored and retained separately;670remaining pictures define CPU statistics.',
                           'Observer mock tests cover lifecycle, bounds and failure handling only. Actual window measured167complete GPU queries;7CPU and10GPU corrupt-trace controls pass.',
                           'Original lint errors and source snapshot retained; final relevant lint/type checks pass. No product source was changed. Listening and elevated-terminal/device deferrals remain.'], hashes=hashes)
plan_path = root / 'docs/development/ENGINE-PLAN.json'
plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
assert not any('controller-gpu-timeline-progress-' in p for p in task['evidence'])
out = pathlib.Path(tempfile.mkdtemp(prefix='controller-gpu-timeline-progress-', dir=root / 'artifacts/engine-product/N08')) / 'result.json'
out.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('连续预热600Tick后完成15秒GPU计时诊断：167项控制器变形/首次汇集全部单块，GPU时间P50=6.756352ms、P95=15.721472ms；配对提交至验证P95=38.2ms、验证CPU P95=5.1ms。首个CPU画面保留为左截断，剩余670画面累计CPU P95=20.4ms。1549提交零遗漏、167查询全部释放、13进程正常退出；观察器3项、原7项轨迹损坏和新增10项GPU损坏检查通过。保留两次恢复后失败，其中一次明确103.098057ms欠账暂停；连续窗口不替代恢复验收，不认定完整帧或GPU资格。')
task['implementation']['remaining'][0] = '已分离GPU批次时间与主机检查延迟；GPU P95=15.72ms、完成画面累计CPU P95=20.4ms仍需优化。先定位修复普通恢复后的响应工作与103.1ms欠账失败，保持100ms保护、实际数值校验和全部60Hz/16.7ms/100ms预算，再完成所有负载/DPI/三次重复、真实呈现、输入与持续档案。'
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(result=str(out), boundFiles=len(hashes)), ensure_ascii=True))
