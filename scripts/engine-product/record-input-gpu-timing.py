"""Record distinct animation/main GPU intervals without claiming full-frame qualification."""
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


def sha(p):
    with open(p, 'rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def bind(p):
    p = pathlib.Path(p).resolve()
    hashes[str(p)] = sha(p)
    return p


contract = bind(root / 'docs/development/contracts/N08-INPUT-GPU-TIMING.json')
spec = read(contract)
previous = bind(root / spec['baseline'])
gates = []
for name in ['observer', 'main-observer', 'tail', 'tail-isolated']:
    log = bind(base / ('input-gpu-timing-'+name+'.log'))
    matches = re.findall(r'D:\\game-creator\\artifacts\\engine-functional\\[^\r\n;]+\\run-[A-Za-z0-9]+',log.read_text(encoding='utf8'))
    assert len(matches) == 1, name
    path = bind(pathlib.Path(matches[0])/'result.json')
    gate = read(path)
    assert gate['status'] == 'PASS' and not gate['failures'] and not gate['skips'] and not gate['changedInputs']
    assert all(c['status'] == 'PASS' for c in gate['cases'])
    for field in ['hashes','artifactHashes']:
        for p, expected in gate[field].items():
            assert sha(p) == expected, p
            bind(p)
    gates.append(dict(log=name,path=str(path),scope=gate['scope'],cases=gate['cases']))
assert len(gates[0]['cases']) == 3
assert len(gates[1]['cases'][0]['details']['cases']) == 14
assert gates[1]['cases'][0]['details']['ownedAfterTeardown'] == 0
windows = []
for label, folder in [
    ('prior-slow-animation-only','input-capture-page-prepared-6WZWcf/capture-7P2LfC'),
    ('prior-fast-animation-only','input-capture-page-prepared-6WZWcf/capture-F4cjFA'),
    ('initial-both-intervals-concurrent-local-analysis','input-capture-page-prepared-upuymD/capture-ETYGlX'),
    ('isolated-both-intervals','input-capture-page-prepared-upuymD/capture-4pfIXC'),
]:
    raw_path = bind(base/folder/'result.json')
    raw = read(raw_path)
    latency = read(bind(raw_path.parent/'input-latency-analysis.json'))
    assert raw['status'] == 'PASS' and latency['status'] == 'COLLECTION_VALIDATED'
    assert latency['budget'] == 'FAIL' and latency['upperBoundMs']['samples'] == 120
    assert len(latency['negativeControls']) == 5 and raw['retirement'] == dict(checked=13,alive=[])
    assert raw['webglContext']['desynchronized'] is False and raw['presentationInputTrace']['overflow'] == 0
    assert raw['finalRuntime']['status'] == 'paused' and 'hostScheduleOverload' not in raw['finalRuntime']
    for p, expected in latency['hashes'].items():
        assert sha(p) == expected,p
        bind(p)
    stage = read(bind(raw_path.parent/'input-tail-stage-analysis.json'))
    gpu = read(bind(raw_path.parent/'input-gpu-timing-analysis.json'))
    assert stage['status'] == 'ALL120_STAGES_VALIDATED' and len(stage['negativeControls']) == 3
    assert gpu['status'] == 'MEASURED_NOT_QUALIFIED' and len(gpu['negativeControls']) == (10 if label.startswith('prior') else 14)
    for artifact in [stage,gpu]:
        for p, expected in artifact['hashes'].items():
            assert sha(p) == expected,p
            bind(p)
    windows.append(dict(label=label,raw=str(raw_path),input=latency['upperBoundMs'],budget=latency['budget'],
        commits=latency['commits'],stages=stage['stages'],animation={k:v for k,v in gpu['animation'].items() if k!='pairs'},
        main=gpu.get('main'),negativeControls=gpu['negativeControls']))
isolated = windows[-1]
assert isolated['animation']['measured'] == 179 and not isolated['animation']['pending']
assert isolated['main']['measured'] == 716 and isolated['main']['pendingAtStop'] == 0
assert isolated['main']['retirement'] == dict(created=716,deleted=716,pending=0,active=False,disposed=True)
for p in base.glob('input-gpu-timing-*.log'):
    bind(p)
for name in ['before-anchor-fix','before-contract-anchor-fix','before-duplicate-observer-fix']:
    bind(base/('input-gpu-timing-'+name+'.mjs'))
for name in ['prepare-input-gpu-timing.mjs','analyze-input-gpu-timing.py']:
    bind(root/'scripts/engine-product'/name)
bind(__file__)
unchanged = []
prior = read(previous)
for name in ['viewport-presentation-scheduler.ts','studio-presentation-numeric-cache.ts','webgl-animation-skinner.ts',
             'selected-skin-output-pool.ts','webgl-gpu-pass-observer.ts','webgl3d-renderer.ts']:
    path = bind(root/'studio/electron/renderer'/name)
    expected = prior['hashes'][str(path)]
    assert sha(path) == expected
    unchanged.append(dict(path=str(path),sha256=expected))
out = pathlib.Path(tempfile.mkdtemp(prefix='input-gpu-timing-progress-',dir=base))
report = dict(identity='n08-input-gpu-timing-progress/1',status='ANIMATION_AND_MAIN_GPU_INTERVALS_MEASURED_NOT_QUALIFIED',
    createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),previous=str(previous),contract=str(contract),
    unchangedProductionSources=unchanged,gates=gates,windows=windows,
    findings=[
        'Current ordinary input builds already include the bounded animation GPU query observer through their existing builder chain. The attempted duplicate integration failed3explicit source-anchor checks before any window run. All three script revisions/logs are retained; final adapter adds only main3D timing and query-disposal counters to isolated build copies.',
        'Original animation observer3cases and actual main query14subcases pass, including availability, ownership, invalid/disjoint/lost injections,16pending/4096main sample limits and disposal. Neither injected device failure nor these tests establish physical recovery/performance qualification.',
        'Existing slow145.4707ms input window has animationGPU P95=20.257792ms; fast103.0041ms input window has10.945536ms. This demonstrates different bracketed GPU intervals as well as different host readiness bounds; it does not isolate pure shader versus driver/device scheduling costs.',
        'First added-main window inputP95=125.4671ms is preserved with explicit local-analysis overlap: baseline GPU analyzers ran16:47:12-13UTC while this capture ended16:47:19UTC. Do not use it as an isolated comparison. A subsequent capture ran without concurrent build/tests/analysis.',
        'Isolated120input diagnostic P95=110.7397msFAIL100ms.179animation queries have GPU P50=6.664192ms,P95=10.15808ms; paired host fence-to-validation P95=22.4ms.716main queries include681nonzero-submission draws with GPU P50=0.68096ms,P95=1.163264ms, and35zero-submission holds reported separately. All895queries and13processes retire; no pending/disjoint/unmatched query in this window.',
        'Main3D query excludes shadow, overlay/composite and physical scanout. Both observers add diagnostic query/validity work that remains in input measurements. Never subtract the host and GPU intervals or sum their quantiles to invent queue or full-frame time.',
    ],
    next='Prioritize the animation deformation path. Inspect repeated joint-index matrix fetches: a candidate may reuse a per-vertex matrix for equal joint IDs while preserving all eight weighted terms, arithmetic order, zero-weight behavior, morph handling and failure validation. Freeze original shader, compare actual GPU outputs for dense/sparse/repeated influences, extreme finite inputs and lifecycle, then measure ordinary input. Do not skip zero-weight arithmetic or lower scene/quality/budget.',
    limitations=['N08-02 remains IMPLEMENTING and its three acceptance items NOT_RUN. Full-frame/default-input/cross-profile/physical scanout/memory qualification remains incomplete.',
        'No production scheduler/shader/GPU owner changed in this turn. Normal composition and owner-confirmed no flicker remain; N06 listening and administrator heap-terminal deferrals unchanged.'],hashes=hashes)
result = out/'result.json';result.write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
plan_path = root/'docs/development/ENGINE-PLAN.json';plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
assert not any('input-gpu-timing-progress-' in p for p in task['evidence'])
shutil.copyfile(plan_path,out/'ENGINE-PLAN.before.json')
task['evidence'].append(result.relative_to(root).as_posix())
task['implementation']['completed'].append('完成动画/主3D GPU区间归因：复用既有动画查询，隔离构建仅增加主3D计时；保留3次适配锚点失败及首次125.4671ms窗口与本地分析并行的限制。隔离复测输入P95=110.7397ms仍FAIL；179动画查询GPU P95=10.15808ms，681次非空主3D绘制P95=1.163264ms，35空提交单列，全部895查询及13进程退出。原动画观察器3项、实际主查询14子项及14项数据负例通过。慢/快历史当前源码窗口动画GPU P95=20.257792/10.945536ms，不将查询区间当纯shader或相减推导队列时间；生产调度和着色器未改。')
task['implementation']['remaining'][0] = '优先优化动画变形路径：评估同一顶点重复joint索引的矩阵纹理读取复用，保留8个权重项、原算术顺序、零权重行为、morph及极值/失败校验；先冻结旧shader并做真实GPU稠密/稀疏/重复影响及生命周期对照，再测普通输入。当前隔离诊断输入P95=110.7397ms仍超100ms；动画GPU区间P95=10.15808ms，主3D=1.163264ms，均不代表完整帧。保持2次预检查、无闪烁设置和既定规模/预算；物理呈现、跨档位/DPI及内存/设备暂缓继续保留。'
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(result),files=len(hashes),gates=len(gates),windows=len(windows),productionUnchanged=True)))
