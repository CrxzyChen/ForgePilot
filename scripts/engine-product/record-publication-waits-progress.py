"""Bind publication-wait measurements and every bounded-queue trial, including failures."""
import datetime
import hashlib
import json
import pathlib
import shutil
import tempfile

root = pathlib.Path.cwd()
base = root / 'artifacts/engine-product/N08'
read = lambda p: json.loads(pathlib.Path(p).read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
contracts = [root / ('docs/development/contracts/' + name + '.json') for name in ['N08-PUBLICATION-WAITS', 'N08-PUBLICATION-GPU', 'N08-BOUNDED-DRAW-QUEUE']]
snapshots = []
for p in contracts:
    c = read(p)
    snapshots.extend(c['sources'])
    snapshots.extend(c.get('failedSetupSources', []))
rejected = base / 'bounded-draw-rejected-_6olk4wc/snapshot.json'
snapshots.append(read(rejected))
old_analysis = base / 'analyze-input-publication-waits-before-source-independent.py'
snapshots.append(dict(path=str(root/'scripts/engine-product/analyze-input-publication-waits.py'), snapshot=str(old_analysis), sha256=sha(old_analysis)))
hashes = {}
substitutions = []


def bind(p, expected=None):
    p = pathlib.Path(p).resolve()
    actual = sha(p)
    if expected is not None and actual != expected:
        row = next((r for r in snapshots if pathlib.Path(r['path']).resolve() == p and r['sha256'] == expected and 'snapshot' in r), None)
        assert row, (str(p), actual, expected)
        substitutions.append(dict(source=str(p), snapshot=row['snapshot'], sha256=expected))
        p = pathlib.Path(row['snapshot'])
        actual = sha(p)
    assert expected is None or actual == expected
    hashes[str(p)] = actual
    return p


def bound_json(p):
    result = read(bind(p))
    for field in ['hashes', 'artifactHashes', 'sourceHashes', 'projectHashes']:
        for source, h in result.get(field, {}).items():
            bind(source, h)
    return result


gates = []
for task, run, count in [
    ('input-stage-refresh', 'eW6HzB', 1), ('input-stage-refresh', 'jrJeAy', 1),
    ('draw-backpressure', 'LSt5oZ', 3), ('bounded-draw-queue', 'HkpVV1', 4),
    ('bounded-draw-window', 'eEPCwN', 2),
    ('input-diagnostics-off', 'NsoZS0', 1), ('input-diagnostics-off', 'rqO81w', 1), ('input-diagnostics-off', 'a0V7AL', 1),
    ('draw-backpressure', 'neR1sY', 3),
]:
    p = root / f'artifacts/engine-functional/N08/{task}/run-{run}/result.json'
    g = bound_json(p)
    assert g['status'] == 'PASS' and len(g['cases']) == count and all(c['status'] == 'PASS' for c in g['cases'])
    assert not g['failures'] and not g['skips'] and not g['changedInputs']
    gates.append(dict(path=str(p), cases=g['cases'], failures=g['failures'], skips=g['skips']))
    for artifact in g.get('artifactHashes', {}):
        if pathlib.Path(artifact).name == 'prepared.json':
            bound_json(artifact)

# Resolve the actual current-baseline restoration check from its completed receipt.
log = (base/'bounded-draw-restored-current-window.log').read_text(encoding='utf8')
assert log.startswith('PASS render-worker-picture-window: 2/2 ')
current_gate = pathlib.Path(log.strip().split('; ')[-1]) / 'result.json'
g = bound_json(current_gate)
assert g['status'] == 'PASS' and len(g['cases']) == 2 and all(c['status'] == 'PASS' for c in g['cases'])
assert not g['failures'] and not g['skips'] and not g['changedInputs']
gates.append(dict(path=str(current_gate), cases=g['cases'], failures=[], skips=[]))

diagnostics = []
for name, rel in [('boundaries', '1ExaaM/capture-d9xxAu'), ('gpu', 'YnxvvZ/capture-5cnsDG')]:
    p = base / ('input-capture-page-prepared-' + rel) / 'result.json'
    raw = read(bind(p))
    assert raw['status'] == 'PASS' and len(raw['inputs']) == 120 and raw['retirement'] == dict(checked=13, alive=[])
    a = bound_json(p.parent/'input-publication-waits-analysis.json')
    assert a['status'] == 'FULL120_DISJOINT_INTERVALS_VALIDATED'
    assert len(a['negativeControls']) + len(a['originalNegativeControls']) == 37
    for source in a['hashes']:
        if source.endswith('analysis.json'):
            bound_json(source)
    entry = dict(name=name, raw=str(p), analysis=a, inputP95=raw['inputSummary']['p95UpperBoundMs'], budget=raw['inputSummary']['budget'])
    if name == 'gpu':
        gpu = bound_json(p.parent/'input-publication-gpu-analysis.json')
        assert len(gpu['negativeControls']) == 11 and gpu['queryRetirement'] == dict(created=2205, deleted=2205, live=0)
        assert gpu['sameFrameSum']['samples'] == 735
        entry['gpuAnalysis'] = gpu
    diagnostics.append(entry)

trials = []
for role, rel in [('candidate', 'DpGX0Y/capture-AvzuN0'), ('control', 'P6xsvv/capture-fQRWyY'), ('repeat', 'DpGX0Y/capture-WKBxSb')]:
    p = base / ('input-capture-page-prepared-' + rel) / 'result.json'
    raw = read(bind(p))
    a = bound_json(p.parent/'input-latency-analysis.json')
    assert a['status'] == 'COLLECTION_VALIDATED' and len(a['negativeControls']) == 5 and a['upperBoundMs']['samples'] == 120
    assert raw['optionalStageReports'] == 'NOT_ENABLED' and raw['retirement'] == dict(checked=13, alive=[])
    trials.append(dict(role=role, raw=str(p), analysis=a, p95=a['upperBoundMs']['p95'], budget=a['budget']))
improvements = [trials[1]['p95']-trials[i]['p95'] for i in [0, 2]]
assert not all(value >= 5 for value in improvements)
restored = read(contracts[-1])['source']
assert sha(restored['path']) == restored['sha256']

failure_path = root / 'artifacts/engine-functional/N08/draw-fence-idle-gpu/run-57YNWn/result.json'
failure = bound_json(failure_path)
assert failure['status'] == 'FAIL' and len(failure['cases']) == 2 and len(failure['failures']) == 1 and not failure['skips']
logs = []
for prefix in ['publication-waits-', 'publication-gpu-', 'bounded-draw-']:
    for p in base.glob(prefix+'*.log'):
        # A redirected stdout log changes when this process prints its receipt.
        if p.name.startswith('publication-waits-record'):
            continue
        bind(p)
        logs.append(str(p))
bind(base/'bounded-draw-historical-reference.diff')
for p in contracts:
    c = read(bind(p))
    for row in c['sources'] + c.get('failedSetupSources', []):
        bind(row['path'], row['sha256'])
for name in ['input-publication-waits.mjs', 'input-publication-gpu.mjs', 'analyze-input-publication-waits.py', 'analyze-input-publication-gpu.py', 'check-bounded-draw-queue.mjs', 'check-bounded-draw-window.mjs', 'prepare-bounded-draw-control.mjs']:
    bind(root/'scripts/engine-product'/name)
bind(rejected)
bind(pathlib.Path(__file__))
record = dict(identity='n08-publication-waits-progress/1', status='WAITS_MEASURED_BOUNDED_QUEUE_REJECTED', qualification='NOT_RUN',
    createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(), gates=gates, diagnostics=diagnostics, trials=trials, improvementMs=improvements,
    rejectedOptimization=dict(retained=False, source=restored['path'], restoredSha256=restored['sha256'], candidateSnapshot=read(rejected)['snapshot']),
    failures=[dict(path=str(failure_path), cases=failure['cases'], failures=failure['failures'], skips=[], scope='Original historical reference comparison differs at frame0/2; it freezes the old renderer from N08-DRAW-BACKPRESSURE. Kept as an unresolved historical comparison, not erased by passing current-baseline regression.'),
        dict(scope='Setup/analysis failures retained', details='First boundary analysis missing-draw KeyError and missing projected host/startup files; first GPU adapter build newline escaping failure. Corrected complete runs retained independently.')],
    checks=dict(candidateTypesExit=0, candidateLintExit=0, originalAndRestoredUnitCases=6, candidateUnitCases=4, candidateWindowCases=2, restoredCurrentWindowCases=2), logs=logs,
    findings=[
        'Two full120input diagnostic cohorts: commit-to-publication P95=53.3ms and42ms; original41ms was a prior cohort, not a fixed constant.',
        'Without GPU query instrumentation, commit-to-start P95=43.1ms. Before start is predominantly old-candidate occupancy and observed main-fence completion occupancy (their separate P95=17.9ms and26.4ms, not additive). Ready-to-draw P95=4.2ms and draw-to-publication P95=4.2ms.',
        'For the22/120fresh-animation input candidates, observed animation completion waits also contribute; actual fence readiness is bracketed by pending/ready observations, not directly timed GPU execution.',
        '735 aligned complete-frame GPU samples: prepare-shadow P95=1.344512ms, main1.885184ms, overlay/composite0.416768ms; same-frame sum P95=2.971648ms. All2205queries retired. Animation preparation before draw-ready is excluded; command intervals can include idle.',
        'Two-frame FIFO experiment reached exactly2main frames, kept at most1animation candidate and passed full picture/input/idle/device/cleanup checks. Uninstrumented P95 candidate121.2045/control127.2163/repeat137.2095ms fails both-runs>=5ms retention. Restored exact prior source; no production performance gain claimed.',
        'Synchronized RAF-only visible publication, preserved drawing buffer, disabled desynchronized context and all workload/authority/budgets are unchanged. Current-baseline actualGameScene picture/input/idle/device/release checks pass; no separate human observation this turn.',
    ], next=[
        'Input100ms remains exceeded in all three uninstrumented runs. Do not increase in-flight main frames on these results.',
        'Before changing scheduling again, measure Chromium/GPU submission-to-fence readiness and old-candidate preparation dependencies; main-fence observation includes command queue, driver/compositor and callback scheduling. Current sections cannot identify their individual shares.',
        'Keep current synchronized no-flicker path. Full-frame16.7ms, sustained/DPI/profile qualification and existing listening/heap deferrals remain open.',
    ], sourceSubstitutions=substitutions, hashes=hashes)
out = pathlib.Path(tempfile.mkdtemp(prefix='publication-waits-progress-', dir=base)) / 'result.json'
out.write_text(json.dumps(record, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
plan_path = root/'docs/development/ENGINE-PLAN.json'
plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
shutil.copyfile(plan_path, out.parent/'ENGINE-PLAN.before.json')
task['evidence'].append(out.relative_to(root).as_posix())
completed = '完成两组各120输入的提交到发布细分，P95分别53.3/42ms（前轮41ms并非恒定）。无GPU查询组提交到候选开始P95=43.1ms，主要为旧候选占用及主画面完成通知等待；两者独立P95=17.9/26.4ms，不可相加。就绪到绘制4.2ms、绘制到发布4.2ms。独立735帧三段GPU逐帧合计P95=2.971648ms，2205查询全部释放，不含此前动画准备。两帧在途方案通过4单元与2实际窗口用例，但普通候选121.2045/原版127.2163/复测137.2095ms无稳定收益，已精确撤回；恢复后3单元及当前基线Game/Scene两项通过。保留历史旧参考PNG不一致（1/2失败）与构建/分析失败，不抹除失败；生产路径、同步RAF和无闪烁设置未改变，输入预算仍失败。'
if completed not in task['implementation']['completed']:
    task['implementation']['completed'].append(completed)
task['implementation']['remaining'][0] = '继续解决输入100ms和完整帧16.7ms预算，保持同步RAF/保留缓冲/禁用直接呈现的当前无闪烁路径。本轮定位到旧候选占用与主画面完成通知等待；三段可见GPU工作合计仅约3ms P95但不含动画准备，尚不能把驱动/命令队列/合成器/回调等待各自定量。两帧在途候选无稳定收益已撤回，不重复增加在途帧。下一步先获得提交到fence完成及旧候选依赖的更底层因果证据再改调度；历史旧参考像素比较差异仍保留。持续负载、DPI、其他剖面和资源/项目切换/实际恢复仍待验收。'
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
print(json.dumps(dict(result=str(out), gates=len(gates), cases=sum(len(g['cases']) for g in gates), bindings=len(hashes), status=record['status'])))
