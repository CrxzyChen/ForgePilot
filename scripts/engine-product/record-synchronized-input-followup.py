"""Record the owner's visual acceptance and preserve unsuccessful latency experiments."""
import datetime, hashlib, json, pathlib, re, shutil, tempfile

root = pathlib.Path.cwd()
base = root / 'artifacts/engine-product/N08'
read = lambda p: json.loads(pathlib.Path(p).read_text(encoding='utf8'))
def sha(p):
    with open(p, 'rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()
hashes = {}
def bind(p):
    p = pathlib.Path(p).resolve()
    hashes[str(p)] = sha(p)
    return p

owner = bind(base / 'shell-manual-preview-3331a545/owner-observation.json')
assert read(owner)['status'] == 'OWNER_CONFIRMED_NO_FLICKER'
assert read(owner)['context']['desynchronized'] is False
prior = bind(base / 'shell-synchronized-progress-x9zf1haz/result.json')
for path in ['studio/electron/main.ts', 'studio/electron/renderer/webgl3d-renderer.ts',
             'studio/electron/renderer/workbench-runtime-store.ts']:
    bind(path)
restored = [
    ('studio/electron/renderer/webgl3d-renderer.ts', base / 'offscreen-preparation-before-5cqxhe_x/webgl3d-renderer.ts'),
    ('studio/electron/renderer/workbench-runtime-store.ts', base / 'presentation-task-before-1j0ooyll/workbench-runtime-store.ts'),
]
for current, before in restored:
    assert sha(current) == sha(before)
    bind(before)

windows = []
for label, path in [
    ('current-synchronized-baseline', 'input-capture-page-prepared-caIu4v/capture-7pXS5y'),
    ('rejected-offscreen-preparation', 'input-capture-page-prepared-ZCfPbm/capture-V8SXWh'),
    ('rejected-store-task', 'input-capture-page-prepared-ulpeXC/capture-FhISCB'),
    ('rejected-frame-subscription-observer', 'input-frame-subscription-prepared-kusMke/capture-oCM2b0'),
]:
    raw_path = bind(base / path / 'result.json')
    analysis_path = bind(base / path / 'input-latency-analysis.json')
    raw, analysis = read(raw_path), read(analysis_path)
    assert raw['status'] == 'PASS' and analysis['status'] == 'COLLECTION_VALIDATED'
    assert analysis['budget'] == 'FAIL' and analysis['upperBoundMs']['samples'] == 120
    assert raw['webglContext']['desynchronized'] is False
    assert raw['retirement'] == {'checked': 13, 'alive': []}
    assert raw['finalRuntime']['status'] == 'paused' and 'hostScheduleOverload' not in raw['finalRuntime']
    assert len(analysis['negativeControls']) == 5
    for p, h in analysis['hashes'].items():
        assert sha(p) == h, p
        bind(p)
    windows.append(dict(label=label, raw=str(raw_path), analysis=str(analysis_path),
                        upperBoundMs=analysis['upperBoundMs'], commandMs=analysis['commandMs'],
                        observerMs=analysis['acceptedObserverMs'], commits=analysis['commits'],
                        warmup=analysis['warmup'], retirement=raw['retirement'], budget='FAIL'))

decisions = []
for path, source_key in [('offscreen-preparation-rejected-dr4v31hl/result.json', 'experimentalSource'),
                         ('presentation-task-rejected-k1v03127/result.json', 'candidateSource')]:
    p = bind(base / path); decision = read(p)
    bind(decision[source_key]); decisions.append(str(p))

gates = []
for name in ['offscreen-preparation-stability-retry.log', 'offscreen-preparation-viewport.log',
             'offscreen-preparation-scheduler.log', 'offscreen-preparation-input.log',
             'presentation-task-clock.log', 'presentation-task-priority.log', 'presentation-task-input.log',
             'input-frame-subscription-capture.log', 'input-frame-subscription-capture-retry.log']:
    log = bind(base / name)
    matches = re.findall(r'D:\\game-creator\\artifacts\\engine-functional\\[^\r\n;]+\\run-[A-Za-z0-9]+', log.read_text(encoding='utf8'))
    assert len(matches) == 1, name
    p = bind(pathlib.Path(matches[0]) / 'result.json'); gate = read(p)
    assert not gate['skips'] and not gate['changedInputs']
    failed = [c for c in gate['cases'] if c['status'] != 'PASS']
    assert len(failed) == len(gate['failures'])
    assert (gate['status'] == 'PASS') == (not failed)
    gates.append(dict(path=str(p), status=gate['status'], cases=[{'id': c['id'], 'status': c['status']} for c in gate['cases']],
                      failures=len(failed), skips=0))

failed_raw = bind(base / 'input-frame-subscription-prepared-kusMke/capture-4XkcXM/result.json')
assert read(failed_raw)['status'] == 'FAIL'
assert read(failed_raw)['cleanupExit'] == {'code': 0, 'signal': None}
bind(base / 'input-frame-subscription-adapter-KG0vSr/collector-before-retirement-fix.mjs')
for pattern in ['offscreen-preparation-*.log', 'presentation-task-*.log', 'input-frame-subscription-*.log']:
    for p in base.glob(pattern):
        bind(p)
for p in ['N08-OFFSCREEN-PREPARATION.json', 'N08-STORE-PRESENTATION-TASK.json', 'N08-INPUT-FRAME-SUBSCRIPTION.json']:
    bind(root / 'docs/development/contracts' / p)
for p in ['check-offscreen-preparation.mjs', 'check-store-presentation-task.mjs',
          'prepare-input-frame-subscription.mjs', 'capture-input-frame-subscription.mjs']:
    bind(root / 'scripts/engine-product' / p)
bind(__file__)

out = pathlib.Path(tempfile.mkdtemp(prefix='synchronized-input-followup-', dir=base))
record = dict(identity='n08-synchronized-input-followup/1',
    status='OWNER_FLICKER_CONFIRMATION_RECORDED_INPUT_BUDGET_UNRESOLVED',
    createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(), previous=str(prior),
    ownerObservation=str(owner), ownerSymptomAcceptance='CONFIRMED_NO_FLICKER_IN_OBSERVED_WINDOW',
    causeStatus='DESYNCHRONIZED_PATH_SUSPECTED_REVERSION_ACCEPTED_NOT_UNIVERSAL_DESKTOP_AB_PROOF',
    production='Synchronized WebGL and prior coalescing restored byte-for-byte; no rejected candidate adopted.',
    windows=windows, decisions=decisions, gates=gates, failedObserverCollection=str(failed_raw),
    findings=[
        'Owner observed no flicker in the persistent synchronized ordinary preview. Previous shell continuity and viewport evidence remain applicable to the restored renderer.',
        'Offscreen preparation retained default-buffer pixels and passed PNG, input and device lifecycle checks but P95 increased from130.8992ms to138.6814ms; reverted.',
        'Removing the store RAF passed burst and boundary checks but increased first20-input content installs from123 to212; P95=138.5774ms; reverted.',
        'Independent presentation-event image observation completed120inputs but P95=165.9248ms and observerP95=45.0214ms; no replacement of capturePage baseline.',
        'First frame-subscription collector queried an already closed inspector during final report; all120samples preserved as failed collection, cleanup exited normally, then corrected ordering rerun.',
    ],
    limitations=['Input100msbudget remainsFAIL; allN08-02acceptanceNOT_RUN.',
                 'Measured mixedDPI1semantic-input to composedPNG upper bounds include all observation time, not physical keyboard or scanout.',
                 'Audio listening deferred by owner; administrator heap terminal still unavailable.'],
    hashes=hashes)
result = out / 'result.json'; result.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
plan_path = root / 'docs/development/ENGINE-PLAN.json'
shutil.copyfile(plan_path, out / 'ENGINE-PLAN.before.json')
plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
task['evidence'].append(result.relative_to(root).as_posix())
task['implementation']['completed'].append('用户在持续打开的正常合成测试窗口确认“没有闪烁”，已记录该窗口观察验收。恢复正常合成后的普通 mixed/DPI1 120输入 P95=130.8992ms，仍超100ms；离屏提前绘制和store任务通知候选分别为138.6814/138.5774ms，功能验证通过但无尾延迟收益，均已按冻结源码撤回。独立呈现帧订阅观察为165.9248ms，未替换原观测口径；首轮收尾报告错误及正常清理、修正后完整复测均保留。')
task['implementation']['remaining'][0] = '继续降低实际准备/绘制成本并改善已提交输入与候选帧的衔接，保留已确认无闪烁的正常合成。当前生产源码回到正常合成基线，普通 mixed/DPI1 的120输入完整合成截图 P95=130.8992ms，100ms预算FAIL。离屏准备、取消store RAF等待及呈现帧订阅均未改善尾延迟，不重用为已通过方案；不得扣除观测耗时或以采集PASS代替资格。完整帧、跨档位/DPI资格及既有设备暂缓继续保留。'
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(result=str(result), boundFiles=len(hashes), gates=len(gates), windows=len(windows))))
