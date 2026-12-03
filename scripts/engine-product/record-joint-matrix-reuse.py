"""Bind both rejected shader variants, numerical failures and ordinary input evidence."""
import datetime
import hashlib
import json
import pathlib
import re
import shutil
import tempfile

root = pathlib.Path.cwd()
base = root / 'artifacts/engine-product/N08'
read = lambda p: json.loads(pathlib.Path(p).read_text(encoding='utf8'))
hashes = {}
substitutions = []


def sha(p):
    with open(p, 'rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def bind(p):
    p = pathlib.Path(p).resolve()
    hashes[str(p)] = sha(p)
    return p


contract = read(bind(root / 'docs/development/contracts/N08-JOINT-MATRIX-REUSE-LAST-LANE.json'))
previous = bind(root / contract['baseline'])
first = bind(contract['firstVariant']['path'])
assert sha(first) == contract['firstVariant']['sha256']
restoration = read(bind(base/'joint-matrix-last-rejected-ocm_2wbd/result.json'))
last = bind(restoration['snapshot'])
assert sha(last) == restoration['candidateSha256']
original = bind(contract['sources'][0]['snapshot'])
production = bind(contract['sources'][0]['path'])
assert sha(original) == sha(production) == contract['sources'][0]['sha256']
archives = {sha(p): p for p in [first, last, original]}


def verify_map(mapping):
    for p, expected in mapping.items():
        if sha(p) == expected:
            bind(p)
        else:
            # Only the intentionally reverted production shader may differ.
            assert pathlib.Path(p).resolve() == production and expected in archives, (p, expected)
            snapshot = archives[expected]
            row = dict(source=p, expectedSha256=expected, snapshot=str(snapshot))
            if row not in substitutions:
                substitutions.append(row)
            bind(snapshot)


gates = []
for logname, expected in [
    ('joint-matrix-reuse-unit', 'FAIL'),
    ('joint-matrix-reuse-tolerance', 'PASS'),
    ('joint-matrix-reuse-async-pool', 'PASS'),
    ('joint-matrix-reuse-window', 'PASS'),
    ('joint-matrix-reuse-input', 'PASS'),
    ('joint-matrix-last-tolerance-fixed', 'PASS'),
    ('joint-matrix-last-async-pool', 'PASS'),
    ('joint-matrix-last-window', 'PASS'),
    ('joint-matrix-last-input', 'PASS'),
    ('joint-matrix-last-tail', 'PASS'),
    ('joint-matrix-restored-tail', 'PASS'),
]:
    log = bind(base/(logname+'.log'))
    matches = re.findall(r'D:\\game-creator\\artifacts\\engine-functional\\[^\r\n;]+\\run-[A-Za-z0-9]+', log.read_text(encoding='utf8'))
    assert len(matches) == 1, (logname, matches)
    path = bind(pathlib.Path(matches[0])/'result.json')
    gate = read(path)
    assert gate['status'] == expected and not gate['skips'] and not gate['changedInputs']
    assert all(c['status'] == expected for c in gate['cases'])
    assert bool(gate['failures']) == (expected == 'FAIL')
    verify_map(gate['hashes'])
    verify_map(gate['artifactHashes'])
    gates.append(dict(log=logname, path=str(path), status=expected, scope=gate['scope'], cases=gate['cases'], failures=gate['failures']))

for i in [1, 5]:
    detail = gates[i]['cases'][0]['details']
    assert detail['comparisons'] == 90 and detail['fields'] == 552960
    assert detail['maxError'] < 1e-5 and detail['bitDifferences'] == 55 and detail['signedZeroDifferences'] == 0
    assert detail['accepted'] == 54 and detail['rejected'] == 36
for i in [2, 6]:
    detail = gates[i]['cases'][0]['details']
    assert len(detail['cases']) == 10 and detail['fullOutputValidation'] is True and detail['ownedAfterClose'] == 0
for i in [3, 7]:
    detail = gates[i]['cases'][0]['details']
    assert detail['actualPngEqual'] and detail['pointerEqual'] and detail['devicePngEqual'] and detail['ownedAfterClose'] == 0
    assert detail['sceneRegions'] == [672, 672, 672]

windows = []
for label, folder in [
    ('first-lane', 'input-capture-page-prepared-3HjfSj/capture-nCu4TX'),
    ('last-lane-standard', 'input-capture-page-prepared-HXeCUE/capture-I0Ktu3'),
    ('last-lane-all120', 'input-capture-page-prepared-HXeCUE/capture-QghwJj'),
    ('restored-original-all120', 'input-capture-page-prepared-6WZWcf/capture-IE7UuC'),
]:
    raw_path = bind(base/folder/'result.json')
    raw = read(raw_path)
    latency = read(bind(raw_path.parent/'input-latency-analysis.json'))
    assert raw['status'] == 'PASS' and latency['status'] == 'COLLECTION_VALIDATED'
    assert latency['budget'] == 'FAIL' and latency['upperBoundMs']['samples'] == 120
    assert len(latency['negativeControls']) == 5 and raw['retirement'] == dict(checked=13, alive=[])
    assert raw['webglContext']['desynchronized'] is False and raw['presentationInputTrace']['overflow'] == 0
    assert raw['finalRuntime']['status'] == 'paused' and 'hostScheduleOverload' not in raw['finalRuntime']
    verify_map(latency['hashes'])
    window = dict(label=label, raw=str(raw_path), input=latency['upperBoundMs'], budget=latency['budget'], commits=latency['commits'])
    if label.endswith('all120'):
        stages = read(bind(raw_path.parent/'input-tail-stage-analysis.json'))
        gpu = read(bind(raw_path.parent/'input-gpu-timing-analysis.json'))
        assert stages['status'] == 'ALL120_STAGES_VALIDATED' and len(stages['negativeControls']) == 3
        assert gpu['status'] == 'MEASURED_NOT_QUALIFIED' and len(gpu['negativeControls']) == 10
        assert not gpu['animation']['pending'] and not gpu['animation']['measuredWithoutCompletedFence']
        assert gpu['animation']['queries']['created'] == gpu['animation']['queries']['deleted']
        verify_map(stages['hashes'])
        verify_map(gpu['hashes'])
        window.update(stages=stages['stages'], animation={k: v for k, v in gpu['animation'].items() if k != 'pairs'})
    windows.append(window)

distribution_path = bind(base/'joint-matrix-reuse-distribution-LSxHol/result.json')
distribution = read(distribution_path)
assert [distribution[k] for k in ['vertices', 'original', 'first', 'last']] == [1536, 12288, 11616, 2976]
verify_map(distribution['hashes'])
for p in base.glob('joint-matrix-*.log'):
    bind(p)
for p in (root/'docs/development/contracts').glob('N08-JOINT-MATRIX-REUSE*.json'):
    bind(p)
for pattern in ['check-joint-matrix-*.mjs', 'record-joint-matrix-reuse.py']:
    for p in (root/'scripts/engine-product').glob(pattern):
        bind(p)
# Preserve generated source from the failed adapter, without calling it a GPU failure.
for p in (base/'joint-matrix-last-lane-adapter-VM6Ssc').glob('*'):
    if p.is_file():
        bind(p)
prior = read(previous)
unchanged = []
for name in ['viewport-presentation-scheduler.ts', 'studio-presentation-numeric-cache.ts', 'webgl-animation-skinner.ts',
             'selected-skin-output-pool.ts', 'webgl-gpu-pass-observer.ts', 'webgl3d-renderer.ts']:
    path = bind(root/'studio/electron/renderer'/name)
    assert sha(path) == prior['hashes'][str(path)]
    unchanged.append(dict(path=str(path), sha256=sha(path)))

out = pathlib.Path(tempfile.mkdtemp(prefix='joint-matrix-reuse-progress-', dir=base))
report = dict(identity='n08-joint-matrix-reuse-progress/1', status='BOTH_VARIANTS_REJECTED_ORIGINAL_RESTORED',
    createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(), previous=str(previous),
    original=str(original), firstVariant=str(first), lastVariant=str(last), restoredProduction=unchanged,
    archivedSourceSubstitutions=substitutions, gates=gates, windows=windows, influenceDistribution=str(distribution_path),
    findings=[
        'Both variants reuse one exact-equal joint matrix in shader locals while retaining all eight weighted terms, their arithmetic order, zero-weight behavior and original admission. No scene/object-specific production branch or skipped zero-weight arithmetic.',
        'New strict bitwise diagnostic failed and remains FAIL. Separate unchanged existing <1e-5 full-GPU tolerance passed90comparisons/552960fields for each variant:55bit differences,0signedzero differences,max7.450580596923828e-9,54valid/36rejected matching decisions. Original async pool10subcases and actual PNG/pointer/Scene/idle/device/retirement checks passed for each variant. These passes do not establish bitwise identity or performance.',
        'First-lane inputP95=130.5263msFAIL. Actual authored influence distribution packed through production packet code shows12288original matrix reads vs11616first-lane and2976last-lane semantic reads over1536vertices. These counts do not prove compiled shader work or GPU savings.',
        'Last-lane ordinary120input P95=106.4875ms and111.0884ms, both FAIL100ms. All120 diagnostic animationGPU P95=11.592704ms with176queries retired. Adjacent restored-original all120 inputP95=106.8632msFAIL and animationGPU P95=9.9072ms with174queries retired. This provides no demonstrated benefit; both variants were archived and production shader restored byte-for-byte. Do not claim a stable regression from this small series.',
        'Initial last-lane adapter failed a source-anchor assertion before GPU execution; failed generated adapter/logs preserved. Corrected adapter, typecheck and targeted lint passed. Input windows ran sequentially without concurrent local build/tests/analysis.',
        'All480inputs preserve pixels,ledger,warmup and13process retirement per window. Normal composition and owner-confirmed no whole-window flicker remain. Timing includes observation overhead and is not physical scanout qualification.',
    ],
    next='Use the restored production baseline. Investigate actual compiled deformation work or ready-fence/host scheduling with attributable measurements before another optimization; semantic texture-read counts were insufficient. Restored input-to-storeP95=39.9ms,frame-to-drawP95=40.8ms andinput-to-drawP95=73.1ms are separate quantiles, not additive. Preserve2prechecks,full validation,normal composition,scale andbudgets.',
    limitations=['N08-02 stays IMPLEMENTING; all three acceptance items remain NOT_RUN.100ms input budget is not met.',
        'Full-frame/default-input/cross-profile/physical scanout and memory qualification incomplete. N06 owner-deferred listening and administrator heap-terminal dependency remain unchanged.'], hashes=hashes)
result = out/'result.json'
result.write_text(json.dumps(report, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
plan_path = root/'docs/development/ENGINE-PLAN.json'
plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
assert not any('joint-matrix-reuse-progress-' in p for p in task['evidence'])
shutil.copyfile(plan_path, out/'ENGINE-PLAN.before.json')
task['evidence'].append(result.relative_to(root).as_posix())
task['implementation']['completed'].append('完成并撤回两种顶点joint矩阵复用实验：逐位GPU诊断失败保留，按原1e-5容差各90组/552960字段通过，55处bit差异、最大7.45e-9；原异步池各10子项及实际像素/输入/静止/设备/回收通过。首索引方案输入P95=130.5263ms；末索引方案106.4875/111.0884ms、动画GPU P95=11.592704ms；相邻原shader复测106.8632ms、GPU9.9072ms。均超100ms且无收益证据，已归档两方案并精确恢复生产shader。实际1536顶点语义读取减少不等于硬件加速；保留一次测试适配锚点失败。所有窗口120输入、像素/账本/预热及13进程退出验证通过，N08-02不推进验收。')
task['implementation']['remaining'][0] = '以已恢复的生产基线继续输入优化：最新120输入P95=106.8632ms仍超100ms，动画GPU区间P95=9.9072ms；input-to-store39.9ms、frame-to-draw40.8ms、input-to-draw73.1ms为不同分位数不得相加。先定位实际编译后的动画变形工作或GPU就绪/宿主调度成本，再实施有归因的优化；两种joint矩阵复用无收益已撤回。保持2次预检查、完整校验、无闪烁设置和规模/预算，物理呈现、跨档位/DPI及内存/设备暂缓保留。'
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
print(json.dumps(dict(result=str(result), files=len(hashes), gates=len(gates), windows=len(windows), productionRestored=True)))
