"""Bind current sustained window, nested selector scopes and a rejected candidate."""
import datetime
import hashlib
import json
import pathlib
import shutil
import tempfile

root = pathlib.Path.cwd()
base = root / 'artifacts/engine-product/N08'
hashes = {}


def read(p):
    return json.loads(pathlib.Path(p).read_text(encoding='utf-8-sig'))


def sha(p):
    with pathlib.Path(p).open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def bind(p, expected=None):
    p = pathlib.Path(p).resolve()
    actual = hashes.get(str(p)) or sha(p)
    assert expected is None or actual == expected, (str(p), expected, actual)
    hashes[str(p)] = actual
    return p


def bound(p):
    p = bind(p)
    data = read(p)
    for key in ('hashes', 'sourceHashes', 'artifactHashes', 'projectHashes'):
        for name, h in data.get(key, {}).items():
            bind(name, h)
    return data


def gate(task, run):
    p = root / 'artifacts/engine-functional/N08' / task / run / 'result.json'
    g = bound(p)
    assert g['status'] == 'PASS' and len(g['cases']) == 1 and g['cases'][0]['status'] == 'PASS'
    assert not g['failures'] and not g['skips'] and not g['changedInputs']
    return str(p)


window_folder = base / 'studio-engine-profile-prepared-PVw3G3/capture-IVYu6l'
window = bound(window_folder / 'result.json')
bound(window_folder.parent / 'prepared.json')
window_gate = gate('image-selection-window', 'run-5ZdeXi')
assert window['status'] == 'PASS' and window['progress']['frames'] == 4200
assert len(window['negativeControls']) == 12 and window['retirement'] == dict(checked=13, alive=[])
assert window['exit'] == dict(code=0, signal=None)
assert window['measurement']['drawWindow']['samples'] == 3600
assert window['rendererHardware']['attributes']['preserveDrawingBuffer']
assert not window['rendererHardware']['attributes']['desynchronized']
folder = base / 'input-capture-page-prepared-u9ZoBw/capture-FseYIZ'
phase = bound(folder / 'resource-selection-phases-analysis.json')
raw = bound(folder / 'result.json')
bound(folder.parent / 'prepared.json')
phase_gate = gate('resource-selection-phases', 'run-j9C2DI')
assert len(phase['controls']) == 6 and len(phase['inputControls']) == 5
assert raw['retirement'] == dict(checked=13, alive=[]) and raw['exit'] == dict(code=0, signal=None)
assert phase['calls'] == 1191695 and phase['roots'] == 3066
assert abs(sum(r['selfMs'] for r in phase['rows']) - phase['rootMs']) < .01
inputs = bound(folder / 'input-latency-analysis.json')
assert inputs['budget'] == 'FAIL' and inputs['upperBoundMs']['samples'] == 120
observer = read(bind(base / 'react-update-phase-observer-check.log'))
assert observer == dict(status='PASS', nestedConservation=True, negativeControls=8)
local = bound(base / 'resource-singleton-check-AAmTOh/analysis.json')
local_gate = gate('resource-singleton', 'run-p4edJ3')
assert local['decision'] == 'REJECT_LOCAL_BENEFIT_NOT_ESTABLISHED' and local['reduction'] < .10
assert local['productionChanged'] is False
assert local['verify'] == dict(comparisons=44, reads=3, fixtureDrawables=1153)
bind(local['candidate'], local['candidateSha256'])
contracts = {}
for name in ('N08-IMAGE-SELECTION-WINDOW.json', 'N08-RESOURCE-SELECTION-PHASES.json', 'N08-RESOURCE-SINGLETON.json'):
    contracts[name] = bound(root / 'docs/development/contracts' / name)
spec = contracts['N08-RESOURCE-SINGLETON.json']
bind(spec['source'], spec['sourceSha256'])
bind(spec['snapshot'], spec['sourceSha256'])
for name in ('check-image-selection-window.mjs', 'prepare-resource-selection-phases.mjs', 'capture-resource-selection-phases.mjs', 'analyze-resource-selection-phases.py', 'check-resource-singleton.mjs'):
    bind(root / 'scripts/engine-product' / name)
for pattern in ('image-selection-window-*.log', 'resource-selection-phase-*.log', 'resource-singleton-*.log'):
    for p in base.glob(pattern):
        if p.name != 'resource-selection-phase-progress-record.log':
            bind(p)
for name in ('resource-selection-phase-lint.log', 'resource-singleton-lint.log'):
    assert not (base / name).read_text(encoding='utf8').strip()
bind(__file__)
visible_assets = [d for d in raw['initial']['renderSnapshot']['payload']['drawables'] if d.get('visible') and d.get('asset')]
assert len(visible_assets) == 1152 and all('resourceLod' not in d for d in visible_assets)
record = dict(identity='n08-resource-selection-progress/1', status='CURRENT_WINDOW_MEASURED_SINGLETON_REJECTED', qualification='NOT_RUN', createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    ordinaryWindow=dict(gate=window_gate, raw=str(window_folder / 'result.json'), measurement=window['measurement'], hardware=window['rendererHardware'], controls=window['negativeControls'], retirement=window['retirement']),
    resourceDiagnostic=dict(gate=phase_gate, analysis=str(folder / 'resource-selection-phases-analysis.json'), rows=phase['rows'], rootMs=phase['rootMs'], calls=phase['calls'], roots=phase['roots'], notInvoked=phase['notInvoked'], input=inputs['upperBoundMs'], inputBudget=inputs['budget'], controls=dict(observer=8, scopes=6, input=5), retirement=raw['retirement'], initialVisibleAssetsWithoutLod=len(visible_assets)),
    localTrial=dict(gate=local_gate, **local), productionChanged=False, productionSource=spec['source'], productionSha256=spec['sourceSha256'], unchangedSources=contracts['N08-RESOURCE-SELECTION-PHASES.json']['sourceHashes'],
    findings=['Current ordinary mixed1198/32actor window sustains59.99964nativecommits/s withsimulationP953.457ms andCPUdrawcallbackP957ms. CallbackstartcadenceP9533.3ms is not physical FPS. Original12corruptions and13ownerretirement pass.',
      'Nested scopes conserve656.5ms over1191695entries. Immutable selector615.1ms includes340.5ms residual,138.1ms LOD helper,101.5ms animation key and35ms final JSON calls. Tiny per-call clocks and instrumentation introduce material overhead; these walls are not native self CPU or predicted savings.',
      'The initial1152visible asset drawables have noresourceLOD; existing helper still constructs a singleton reference array on this path. A function-local scratch-array trial reduces this allocation structurally without caching or changing declaredLOD validation.',
      '44exacttarget/error cases,3genericaccess/iterator cases and24completechangingframe selections pass. In21alternating realElectron rounds the complete selector median0.545833ms to0.570833ms is4.58percent slower, so reject before production or ordinary candidate trials. No recovery edit required; originalresource selector remains exactSHA.',
      'Diagnostic inputP95124.7817ms fails100ms and remains recorded. No inference that ordinary current input regressed from this1.19million-scope instrumented run. Previous ordinary93.99/96.38ms passes remain narrow evidence only.'],
    next='Keep adopted image/palette changes. Do not adopt scratch-array or old dependency-cache/hidden-panel candidates. For the remaining frame/input qualification, return to coarse low-overhead frame-demand and presentation intervals; finer per-call instrumentation amplified the workload and cannot establish the next performance bottleneck on its own.',
    limitations=['A1/A2/A3 remain NOT_RUN: one mixed native-submit/CPU window does not complete full2d/3d/mixed,DPI,fullframeGPU/compositor or physical display qualification.',
      'Fixed UI, preserved buffer, synchronized context,RAF-only and0/4ms scheduling unchanged. No new user visual flicker acceptance. N06listening/N08-01adminheap deferrals persist.'], hashes=hashes)
out = pathlib.Path(tempfile.mkdtemp(prefix='resource-selection-progress-', dir=base))
result = out / 'result.json'
result.write_text(json.dumps(record, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
plan_path = root / 'docs/development/ENGINE-PLAN.json'
plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
assert not any('resource-selection-progress-' in e for e in task['evidence'])
shutil.copyfile(plan_path, out / 'ENGINE-PLAN.before.json')
task['evidence'].append(result.relative_to(root).as_posix())
task['implementation']['completed'].append('当前图片选择+palette生产构建mixed1198对象/32角色实测600预热3600测量：原生提交59.99964Hz、模拟P953.457ms、CPU绘制P957ms、回调间隔P9533.3ms，12破坏控制/13回收通过；不将提交频率当真实帧率。资源选择嵌套细分1191695调用/3066根包围并集656.5ms守恒，LOD辅助138.1ms/动画键101.5ms/最终JSON35ms，观察器显著增负，诊断输入124.7817msFAIL保留。私有无LOD临时单元素数组复用候选44结果错误/3访问迭代器/24完整帧对照通过，但21交替轮完整选择中位0.545833→0.570833ms变慢4.58%，未达10%局部门槛，拒绝且未安装。当前防闪烁和生产资源选择SHA不变；8观察器/6分段/5输入控制通过，不推进N08验收。')
task['implementation']['remaining'][0] = '保留图片选择与palette优化；当前mixed持续原生提交60Hz但CPU绘制间隔P9533.3ms，仍需低开销帧需求/发布间隔归因和完整帧/普通输入资格。资源选择微调用观察达119万次且输入124.78msFAIL，不用其时间比例直接推断收益；无LOD临时数组候选局部反而慢4.58%已拒绝，旧依赖缓存/隐藏面板方案也不得重复采用。保持防闪烁路径、预算、失败事实及N06/N08-01暂缓，A1/A2/A3仍NOT_RUN。'
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
print(json.dumps(dict(result=str(result), bindings=len(hashes), productionChanged=False, singletonDecision=local['decision'])))
