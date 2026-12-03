"""Record actual queue-bounded draw evidence and keep incomplete qualifications explicit."""
import datetime
import hashlib
import json
import pathlib
import re
import shutil
import sys
import tempfile

root = pathlib.Path.cwd()
base = root / 'artifacts/engine-product/N08'
read = lambda p: json.loads(pathlib.Path(p).read_text(encoding='utf8'))
hashes = {}


def sha(p):
    with open(p, 'rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def bind(p):
    p = pathlib.Path(p).resolve()
    hashes[str(p)] = sha(p)
    return p


previous = bind(base / 'synchronized-cost-experiments-iqwruv2r/result.json')
owner = bind(base / 'shell-manual-preview-3331a545/owner-observation.json')
assert read(owner)['status'] == 'OWNER_CONFIRMED_NO_FLICKER'
decisions = [bind(base / p) for p in [
    'pending-input-preparation-candidate-69l9ow6x/result.json',
    'draw-backpressure-adopted-jgna4jiv/result.json',
    'draw-backpressure-input-rejected-08owl_eq/result.json',
]]
final_raw = pathlib.Path(sys.argv[1]).resolve()
windows = []
for label, raw_path in [
    ('previous-standard-baseline', base / 'input-capture-page-prepared-caIu4v/capture-7pXS5y/result.json'),
    ('full120-trace-baseline', base / 'input-capture-page-prepared-caIu4v/capture-SYey5K/result.json'),
    ('not-adopted-pending-input', base / 'input-capture-page-prepared-77nKX0/capture-9xG4iF/result.json'),
    ('draw-fence-full120-trace', base / 'input-capture-page-prepared-ijupS1/capture-rveEwb/result.json'),
    ('draw-fence-standard', base / 'input-capture-page-prepared-ijupS1/capture-VHRx4s/result.json'),
    ('rejected-combination', base / 'input-capture-page-prepared-wXONtL/capture-6d8ZEy/result.json'),
    ('current-idle-safe-draw-fence', final_raw),
]:
    raw_path = bind(raw_path)
    analysis_path = bind(raw_path.parent / 'input-latency-analysis.json')
    raw, analysis = read(raw_path), read(analysis_path)
    assert raw['status'] == 'PASS' and analysis['status'] == 'COLLECTION_VALIDATED'
    assert analysis['upperBoundMs']['samples'] == 120 and len(analysis['negativeControls']) == 5
    assert raw['retirement'] == {'checked': 13, 'alive': []}
    assert raw['webglContext']['desynchronized'] is False
    assert raw['finalRuntime']['status'] == 'paused' and 'hostScheduleOverload' not in raw['finalRuntime']
    for p, expected in analysis['hashes'].items():
        assert sha(p) == expected, p
        bind(p)
    trace = raw['presentationInputTrace']
    assert trace['overflow'] == 0
    row = dict(label=label, raw=str(raw_path), analysis=str(analysis_path),
        upperBoundMs=analysis['upperBoundMs'], observerMs=analysis['acceptedObserverMs'],
        causal=analysis['causal'], warmup=analysis['warmup'], commits=analysis['commits'],
        budget=analysis['budget'], mainDrawWaits=sum(r[0] == 15 for r in trace['rows']),
        inputPreparationSkips=sum(r[0] == 14 for r in trace['rows']), traceRows=len(trace['rows']))
    stage_path = raw_path.parent / 'input-tail-stage-analysis.json'
    if stage_path.exists():
        stage = read(bind(stage_path))
        assert stage['status'] == 'ALL120_STAGES_VALIDATED' and len(stage['negativeControls']) == 3
        for p, expected in stage['hashes'].items():
            assert sha(p) == expected, p
            bind(p)
        row['stages'] = stage['stages']
    windows.append(row)

gates = []
for name in [
    'input-tail-trace.log', 'pending-input-preparation-unit.log', 'pending-input-preparation-gpu.log',
    'pending-input-preparation-input.log', 'draw-backpressure-unit.log', 'draw-backpressure-unit-fixed.log',
    'draw-backpressure-gpu.log', 'draw-backpressure-gpu-retry.log', 'draw-backpressure-input.log',
    'draw-backpressure-input-standard.log', 'draw-backpressure-input-unit.log',
    'draw-backpressure-input-gpu.log', 'draw-backpressure-input-pending-gpu.log',
    'draw-backpressure-input-combined.log', 'draw-fence-idle-unit-retry.log',
    'draw-fence-idle-gpu.log', 'draw-fence-idle-original-pool.log', 'draw-fence-idle-input.log',
]:
    log = bind(base / name)
    matches = re.findall(r'D:\\game-creator\\artifacts\\engine-functional\\[^\r\n;]+\\run-[A-Za-z0-9]+', log.read_text(encoding='utf8'))
    assert len(matches) == 1, name
    path = bind(pathlib.Path(matches[0]) / 'result.json'); gate = read(path)
    assert not gate['skips'] and not gate['changedInputs']
    failed = [c for c in gate['cases'] if c['status'] != 'PASS']
    assert len(failed) == len(gate['failures'])
    assert (gate['status'] == 'PASS') == (not failed)
    for p, expected in gate['artifactHashes'].items():
        assert sha(p) == expected, p
        bind(p)
    gates.append(dict(path=str(path), scope=gate['scope'], status=gate['status'],
        cases=gate['cases'], failures=len(failed), skips=0))

contracts = ['N08-INPUT-TAIL-TRACE.json', 'N08-PENDING-INPUT-PREPARATION.json',
    'N08-DRAW-BACKPRESSURE.json', 'N08-DRAW-BACKPRESSURE-CONTINUATION.json',
    'N08-DRAW-BACKPRESSURE-INPUT.json', 'N08-DRAW-FENCE-IDLE.json']
for name in contracts:
    bind(root / 'docs/development/contracts' / name)
for folder in ['pending-input-preparation-before-ygnr6zc5', 'pending-input-preparation-candidate-69l9ow6x',
    'draw-backpressure-before-9tlaygz5', 'draw-backpressure-continuation-before-24ub3193',
    'draw-backpressure-adopted-jgna4jiv', 'draw-backpressure-input-rejected-08owl_eq',
    'draw-fence-idle-before-2z1_s2li']:
    for p in (base / folder).rglob('*'):
        if p.is_file():
            bind(p)
for pattern in ['input-tail-*.log', 'pending-input-preparation-*.log', 'draw-backpressure-*.log', 'draw-fence-idle-*.log']:
    for p in base.glob(pattern):
        bind(p)
for name in ['capture-input-tail-trace.mjs', 'analyze-input-tail-trace.py',
    'check-pending-input-preparation.mjs', 'check-pending-input-preparation-gpu.mjs',
    'check-draw-backpressure.mjs', 'check-draw-backpressure-gpu.mjs',
    'check-draw-fence-idle.mjs', 'check-draw-fence-idle-gpu.mjs',
    'prepare-pending-input-timeline.mjs', 'prepare-draw-backpressure-timeline.mjs',
    'prepare-draw-backpressure-input-timeline.mjs']:
    bind(root / 'scripts/engine-product' / name)
bind(__file__)

# The speculative input-acceptance hint is not part of selected production.
for row in read(root / 'docs/development/contracts/N08-PENDING-INPUT-PREPARATION.json')['sources']:
    if pathlib.Path(row['path']).name != 'EngineViewport.tsx':
        assert sha(row['path']) == row['sha256'], row['path']
        bind(row['path'])
assert 'inputPending' not in (root / 'studio/electron/renderer/EngineViewport.tsx').read_text(encoding='utf8')
out = pathlib.Path(tempfile.mkdtemp(prefix='draw-backpressure-progress-', dir=base))
sources = []
for name in ['webgl3d-renderer.ts', 'EngineViewport.tsx', 'controller-gpu-candidate.ts']:
    path = bind(root / 'studio/electron/renderer' / name)
    snapshot = out / name; shutil.copyfile(path, snapshot); bind(snapshot)
    sources.append(dict(path=str(path), snapshot=str(snapshot), sha256=sha(path)))
report = dict(identity='n08-draw-backpressure-progress/1', status='MAIN_DRAW_BACKPRESSURE_IMPLEMENTED_QUALIFICATION_INCOMPLETE',
    createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(), previous=str(previous),
    ownerObservation=str(owner), productionSources=sources, decisions=[str(p) for p in decisions],
    windows=windows, gates=gates,
    findings=[
        'Full120-input trace has8548rows and validates store-to-frameP95=0.3ms,frame-to-drawP95=52.9ms; first20 tracing was insufficient for the complete tail cohort.',
        'Input-acceptance preparation hint skipped78speculative starts and reduced observed old draws220to191; end-to-end143.7032to139.9517ms was insufficient stable evidence. Hint restored before main-frame experiment.',
        'One main-draw completion fence bounds queued GPU work. Actual forced GPU waits preserve prior whole composed pixels, input dispatch, Scene picking, default Game pointer handling, resize/device and zero-owned-resource retirement.',
        'Initial main-fence pending result was incorrectly labelled ready; original pending-input assertion failed. Preserved failure, fixed pending signalling and preparation continuation without weakening assertion.',
        'Main-fence-only full trace P95=121.7565ms and standard trace P95=107.8867ms versus143.7032/130.8992ms respective baselines. Partial improvement, not100ms acceptance or universal GPU-cause proof.',
        'Combining input hint with main fence returned142.3546ms; rejected and restored main-fence-only sources.',
        'Idle cleanup uses explicit pending-only timeout for already-submitted main draw. Default animation submission deadline is unchanged; completed-after5200ms realGPU resume, still-pending timeout, identity and backward-clock controls pass.',
        'Original async-pool10checks compare3145728normal and6291456multi-chunk GPU fields, preserve complete validation and report zero blocking waits and zero owned resources after close.',
    ],
    limitations=['N08-02acceptance remainsNOT_RUN; current input budget is recorded per window, not inferred from functional PASS.',
                 'All observer costs included; no physical keyboard/photon or whole-device scanout claim. Full-frame/cross-profile/DPI and memory qualifications remain incomplete.',
                 'Owner no-flicker observation retained; audio listening deferred and administrator heap terminal still unavailable.'],
    hashes=hashes)
result = out / 'result.json'; result.write_text(json.dumps(report, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
plan_path = root / 'docs/development/ENGINE-PLAN.json'; plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
assert not any('draw-backpressure-progress-' in p for p in task['evidence']), 'Already recorded'
shutil.copyfile(plan_path, out / 'ENGINE-PLAN.before.json')
task['evidence'].append(result.relative_to(root).as_posix())
final = windows[-1]
task['implementation']['completed'].append('补齐120输入完整分段诊断，并在普通Studio入口限制主画面GPU提交队列：每视口最多一个非阻塞完成栅栏，保留完整旧画面后再准备最新帧。修复pending标记、准备续接及静止超过5秒后已完成栅栏的误超时；原动画严格超时不变。真实GPU像素/输入/设备/回收和原异步池10项检查通过；主栅栏两轮P95=121.7565/107.8867ms，分别低于同口径143.7032/130.8992ms基线。输入待提交预准备抑制及组合方案已撤回，首次pending断言失败和测试适配器错误保留。当前静止恢复修复后的120输入P95='+str(round(final['upperBoundMs']['p95'],4))+'ms，预算'+final['budget']+'，未推进N08-02验收。')
task['implementation']['remaining'][0] = '继续在已集成主画面队列限制的普通入口降低输入尾延迟并完成完整资格。当前静止恢复安全版本120输入P95='+str(round(final['upperBoundMs']['p95'],4))+'ms，100ms预算'+final['budget']+'；具体原始样本和全部历史失败见draw-backpressure-progress证据。保持正常合成、完整快照、非阻塞GPU校验与生命周期，不重新启用无收益的输入预准备抑制；不得扣除观测耗时。整帧、跨档位/DPI及内存/设备暂缓继续保留。'
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
print(json.dumps(dict(result=str(result), files=len(hashes), gates=len(gates), windows=len(windows), finalP95Ms=final['upperBoundMs']['p95'], budget=final['budget'])))
