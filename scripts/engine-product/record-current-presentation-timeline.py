"""Bind the current presentation diagnostic and retain its failed warmup."""
import hashlib
import json
import pathlib
import tempfile

root = pathlib.Path.cwd()
read = lambda p: json.loads(pathlib.Path(p).read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
key = lambda p: str(pathlib.Path(p).resolve()).lower()
hashes = {}
adapter = root / 'scripts/engine-product/current-presentation-timeline.mjs'
snapshots = list((root / 'artifacts/engine-product/N08').glob('current-presentation-timeline-*.mjs'))
archived = {(key(adapter), sha(p)): p for p in snapshots}


def include(p):
    hashes[str(p)] = sha(p)


def bind(mapping):
    for p, h in mapping.items():
        target = p if sha(p) == h else archived.get((key(p), h))
        assert target and sha(target) == h, p
        include(target)


previous = 'artifacts/engine-product/N08/numeric-lane-identity-progress-8m306cmu/result.json'
bind(read(previous)['hashes'])
include(previous)
gate_path = 'artifacts/engine-functional/N08/early-candidate-timeline/run-sy6i8y/result.json'
failed_path = 'artifacts/engine-functional/N08/early-candidate-timeline/run-K5Jdjz/result.json'
for path, status in [(gate_path, 'PASS'), (failed_path, 'FAIL')]:
    g = read(path)
    assert g['status'] == status and len(g['cases']) == 1 and g['cases'][0]['status'] == status
    assert g['skips'] == g['changedInputs'] == []
    assert len(g['failures']) == (1 if status == 'FAIL' else 0)
    bind(g['hashes'])
    bind(g['artifactHashes'])
    include(path)
base = root / 'artifacts/engine-product/N08/studio-engine-profile-prepared-XKnvku/capture-5KAAIW'
analysis_path = base / 'early-candidate-analysis.json'
analysis = read(analysis_path)
bind(analysis['bindings'])
include(analysis_path)
assert analysis['status'] == 'ANALYZED' and analysis['rows'] == 5341
assert analysis['candidates'] == 162 and analysis['completed'] == 161 and len(analysis['unfinished']) == 1
assert analysis['submittedInPreparation'] == 161 and analysis['firstPollReady'] == 0
assert len(analysis['negativeControls']) == 7
assert len(analysis['draws']) == 901 and len(analysis['frameCpu']) == 647
assert analysis['preparationCallbacks'] == 1107 and analysis['schedulerWork']['cancelTask'] == 197
raw = read(base / 'result.json')
assert raw['status'] == 'PASS' and raw['warmup']['tick'] >= 600 and raw['warmup']['drained']
assert raw['profileRuntime']['status'] == 'running' and not raw['profileRuntime'].get('hostScheduleOverload')
assert raw['exit'] == dict(code=0, signal=None) and raw['retirement'] == dict(checked=13, alive=[])
for folder, commits in [(base, 1591), (base.parent / 'capture-3SWrTn', 156)]:
    ledger = read(folder / 'ledger.json')['report']
    assert ledger['status'] == ledger['completionClock']['status'] == 'COMPLETE'
    assert ledger['omitted'] == ledger['completionClock']['omitted'] == 0
    assert len(ledger['commits']) == len(ledger['completionClock']['commits']) == commits
failed_raw = read(base.parent / 'capture-3SWrTn/result.json')
assert failed_raw['status'] == 'FAIL' and failed_raw['cleanupExit'] == dict(code=0, signal=None)
assert not failed_raw.get('forcedCleanup')
for p in snapshots:
    include(p)
for name in ['prepare', 'prepare-final', 'capture', 'capture-final', 'capture-state', 'lint', 'lint-final', 'lint-state', 'analysis']:
    p = root / ('artifacts/engine-product/N08/current-presentation-timeline-' + name + '.log')
    include(p)
    if name in ['lint-final', 'lint-state']:
        assert not p.read_text(encoding='utf8').strip()
include(adapter)
include(__file__)
include('docs/development/contracts/N08-CURRENT-PRESENTATION-TIMELINE.json')
metrics = {k: v for k, v in analysis.items() if k not in ['bindings', 'fences', 'draws', 'preparations', 'frameCpu', 'unfinished']}
metrics['unfinishedCandidates'] = len(analysis['unfinished'])
metrics['validationInPreparation'] = sum(f['polls'][-1]['phase'] == 'preparation' for f in analysis['fences'])
metrics['validationInRaf'] = sum(f['polls'][-1]['phase'] == 'raf' for f in analysis['fences'])
assert metrics['validationInPreparation'] == 34 and metrics['validationInRaf'] == 127
record = dict(identity='n08-current-presentation-timeline-progress/1', status='CURRENT_PRESENTATION_TIMELINE_MEASURED', qualification='NOT_RUN',
              previous=previous, gate=gate_path, analysis=str(analysis_path), metrics=metrics, warmup=raw['warmup'],
              measurement=raw['measurement'], retirement=raw['retirement'],
              failedWarmup=dict(gate=failed_path, commits=156, reason='Collector observed paused before600ticks; it did not capture the authoritative overload reason. Cause remains unknown. A later collector captures runtime.read_state before asserting warmup state.', exit=failed_raw['cleanupExit']),
              next='Measure actual GPU command duration for the controller batch separately from fence-poll scheduling before changing polling or validation. Current CPU per completed picture also remains above16.7ms; do not count pending draws as successful new pictures or skip actual numeric readback validation.',
              limitations=['15second instrumented timeline, not complete frame/GPU/OS/input qualification.161complete and1unfinished GPU candidates remain separate.',
                           '901RAF callbacks/647complete pictures belong to the bounded trace.938observer attempts/674successful callbacks include operations after tracing ended; do not conflate these windows.',
                           'The first generated-builder quoting error, adapter replacement assertion, lint errors and failed156tick warmup remain bound with their source versions. Latest warmup630ticks/1591totalcommits stayed running and13processes retired.',
                           'No product change or performance acceptance promotion in this diagnostic. Existing failures, listening deferral and elevated-terminal/device requirements remain.'], hashes=hashes)
plan_path = root / 'docs/development/ENGINE-PLAN.json'
plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
assert not any('current-presentation-timeline-progress-' in p for p in task['evidence'])
out = pathlib.Path(tempfile.mkdtemp(prefix='current-presentation-timeline-progress-', dir=root / 'artifacts/engine-product/N08')) / 'result.json'
out.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('当前构建预热630Tick后采集15秒呈现阶段：5341事件、161完整/1未完成GPU候选，全部完整候选提前提交但首次检查均未完成；127项在RAF验证、34项在准备回调验证。提交至验证P95=37.4ms、验证CPU P95=4.5ms、每完成画面累计CPU P95=19.9ms。原7损坏轨迹检查通过，1591提交账本零遗漏、13进程正常退出；保留首轮156Tick提前暂停且原因未采集的失败，以及诊断适配器错误。未据此认定GPU耗时或完整帧资格。')
task['implementation']['remaining'][0] = '当前阶段轨迹表明GPU候选等待与CPU准备均需继续定位。下一步单独测控制器批次实际GPU命令时间，区分设备工作和检查调度，再降低准备/验证/发布成本；保持实际数值校验和全部60Hz/16.7ms/100ms预算，完成所有负载/DPI/三次重复、真实呈现、输入与持续档案。'
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(result=str(out), boundFiles=len(hashes), completed=161, unfinished=1), ensure_ascii=True))
