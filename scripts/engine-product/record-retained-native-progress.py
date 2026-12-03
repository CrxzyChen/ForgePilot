"""Bind the rejected model trial and fresh ordinary/current native diagnostics."""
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


def bind(p, expected=None):
    p = pathlib.Path(p).resolve()
    if str(p) not in hashes:
        with p.open('rb') as f:
            hashes[str(p)] = hashlib.file_digest(f, 'sha256').hexdigest()
    assert expected is None or hashes[str(p)] == expected, (str(p), expected, hashes[str(p)])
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
    data = bound(p)
    assert data['status'] == 'PASS' and len(data['cases']) == 1 and data['cases'][0]['status'] == 'PASS'
    assert not data['failures'] and not data['skips'] and not data['changedInputs']
    return str(p)


model = bound(base / 'model-inverse-assert-check-dRR9il/analysis.json')
model_gate = gate('model-inverse-assert', 'run-0LmfLy')
assert model['candidateDecision'] == 'REJECT_LOCAL_BENEFIT_NOT_ESTABLISHED' and model['reduction'] == 0
assert model['verify'] == dict(cases=2325, rejected=108, reads=32, cacheFrames=24, drawables=128, consumers=2, heldAfterClear=True)
assert model['productionChanged'] is False
bind(model['candidate'], model['candidateSha256'])
window_folder = base / 'studio-engine-profile-prepared-NDfir3/capture-a5hmhJ'
window = bound(window_folder / 'result.json')
window_gate = gate('retained-palette-window', 'run-MCe8DT')
bound(window_folder.parent / 'prepared.json')
assert window['status'] == 'PASS' and window['progress']['frames'] == 4200
assert len(window['negativeControls']) == 12 and window['retirement'] == dict(checked=13, alive=[])
assert window['measurement']['drawWindow']['samples'] == 3600
assert window['rendererHardware']['attributes']['preserveDrawingBuffer'] and not window['rendererHardware']['attributes']['desynchronized']
folder = base / 'input-capture-page-prepared-xrO4PA/capture-WkQqXX'
raw = bound(folder / 'result.json')
native_gate = gate('retained-native-tasks', 'run-N97Jlk')
bound(folder.parent / 'prepared.json')
native = bound(folder / 'retained-native-tasks-analysis.json')
message = bound(folder / 'native-message-tasks-analysis.json')
fence = bound(folder / 'fence-callback-analysis.json')
callbacks = bound(folder / 'native-wait-callback-map.json')
bound(folder / 'native-wait-partition-analysis.json')
inputs = bound(folder / 'input-latency-analysis.json')
assert len(native['negativeControls']) == 7 and len(fence['negativeControls']) == 9 and len(message['negativeControls']) == 5
assert len(inputs['negativeControls']) == 5 and inputs['upperBoundMs']['samples'] == 120
assert raw['retirement'] == dict(checked=13, alive=[]) and len(raw['hostInputStages']['rows']) == 720
assert raw['webglContext']['preserveDrawingBuffer'] and not raw['webglContext']['desynchronized']
assert len(native['excludedFences']) == 3 and len(native['unassociatedNativeTasks']) == 3
assert abs(sum(r['exclusiveCacheMs'] for r in callbacks['rows'])-native['cacheWait']['exclusiveMs']['callback_residual_not_native_self']) < .00001
contracts = {}
for name in ('N08-MODEL-INVERSE-ASSERT.json', 'N08-RETAINED-PALETTE-WINDOW.json', 'N08-RETAINED-NATIVE-TASKS.json'):
    p = root / 'docs/development/contracts' / name
    contracts[name] = bound(p)
for row in contracts['N08-RETAINED-NATIVE-TASKS.json']['sources']:
    bind(row['path'], row['sha256'])
for p, h in contracts['N08-RETAINED-PALETTE-WINDOW.json']['sourceHashes'].items():
    bind(p, h)
for name in ('check-model-inverse-assert.mjs', 'check-retained-palette-window.mjs', 'prepare-retained-native-tasks.mjs', 'capture-retained-native-tasks.mjs', 'analyze-retained-native-fences.py', 'analyze-retained-native-tasks.py', 'attribute-retained-native-callbacks.py', 'analyze-retained-native-input.py', 'map-native-wait-callbacks.mjs'):
    bind(root / 'scripts/engine-product' / name)
for pattern in ('model-inverse-assert-*.log', 'retained-palette-window-*.log', 'retained-native-*.log'):
    for p in base.glob(pattern):
        if p.name != 'retained-native-progress-record.log':
            bind(p)
for pattern in ('retained-native-build-adapter-*', 'retained-native-capture-adapter-*', 'retained-native-fences-*', 'retained-native-input-*'):
    for directory in base.glob(pattern):
        if directory.is_dir():
            for p in directory.iterdir():
                if p.is_file():
                    bind(p)
bind(__file__)
record = dict(identity='n08-retained-native-progress/1', status='CURRENT_NATIVE_SCOPES_MEASURED_MODEL_EXTENSION_REJECTED', qualification='NOT_RUN', createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
              modelTrial=dict(gate=model_gate, **model),
              ordinaryWindow=dict(gate=window_gate, raw=str(window_folder / 'result.json'), measurement=window['measurement'], controls=window['negativeControls'], hardware=window['rendererHardware'], retirement=window['retirement']),
              nativeDiagnostic=dict(gate=native_gate, raw=str(folder / 'result.json'), analysis=str(folder / 'retained-native-tasks-analysis.json'), window=native['window'], cacheWait=native['cacheWait'], callbacks=callbacks['rows'], getter=message['getter'], excludedFences=native['excludedFences'], unassociatedNativeTasks=native['unassociatedNativeTasks'], controls=dict(exclusive=7, fence=9, message=5, input=5), retirement=raw['retirement'], inputP95Ms=inputs['upperBoundMs']['p95']),
              productionChanged=False, unchangedPresentationSources=contracts['N08-RETAINED-PALETTE-WINDOW.json']['sourceHashes'],
              failuresPreserved=['First build attempt used an obsolete queue contract and was rejected before any build/capture. Current wrapper binds frozen retained sources and preserves original instrumentation.',
                                 'First fence analysis used the old n08-only marker reader. Reused the already source-bound message-aware analyzer, preserving9controls and explicit ambiguity exclusions.',
                                 'First input analysis used the legacy16384row trace capacity. Current wrapper requires current-queue-v1 and its pre-existing32768capacity; original120input and5negative controls unchanged.'],
              limitations=['Window and cache intervals are different cohorts. Exclusive wall scopes include preemption and observer overhead; no thread CPU subtraction or native self-time claim.',
                           'React root callback attribution identifies an enclosing entry; component-level cause still needs measurement. GC enclosure does not identify allocating function.',
                           'No sampler startup in this diagnostic. Earlier profiler runs are not comparable controls; do not claim end-to-end improvement from the smaller cache-wait union.',
                           'Ordinary4200callbacks prove this short mixed native-submit/CPU window only. Complete GPU/compositor/physical input and fullN08qualification remain pending.',
                           'Palette optimization retained from previous verified trial; model extension not installed. Fixed UI, preserved buffer, synchronized context, RAF-only and0/4ms remain unchanged; no new physical flicker claim.'], hashes=hashes)
out = pathlib.Path(tempfile.mkdtemp(prefix='retained-native-progress-', dir=base))
result = out / 'result.json'
result.write_text(json.dumps(record, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
plan_path = root / 'docs/development/ENGINE-PLAN.json'
plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
assert not any('retained-native-progress-' in p for p in task['evidence'])
shutil.copyfile(plan_path, out / 'ENGINE-PLAN.before.json')
task['evidence'].append(result.relative_to(root).as_posix())
task['implementation']['completed'].append('保留palette断言后的普通4200回调/600热身/3600测量、12时钟负控、13进程回收通过：原生59.99975Hz，CPU回调P95=6.8ms、起始间隔P95=33.3ms，非完整帧资格。模型矩阵路径扩展同类断言的128drawable×2consumer完整缓存局部中位0.49583→0.49583ms，无收益，2325数值/108拒绝/32读取顺序/24缓存帧通过但未安装。新无CPU采样器、延后标记trace前8输入973.9ms，完整120输入/720hoststage/13进程回收与7独占/9栅栏/5消息/5输入负控通过。缓存等待并集122.465ms：回调51.684、浏览器布局绘制29.650、其他浏览器15.299、反序列化7.003、GC5.029ms；React根更新包围23.994、接收12.701、RAF7.810ms，不能当作内部函数selfCPU。3栅栏歧义和3未关联原生任务显式保留。诊断输入P95=97.7988ms，非普通或物理资格；不与旧采样器窗口当作收益对照。初始过期构建合同、旧标记读器和旧trace容量拒绝日志保留；当前绑定及原断言未放宽。防闪烁源码与发布时机未变，所有N08验收仍NOT_RUN。')
task['implementation']['remaining'][0] = '优先细分当前React根更新及浏览器布局/绘制来源，再减少实际重复工作：当前缓存等待回调42.2%、布局绘制24.2%，反序列化5.7%、GC4.1%并非主要项。保留已通过的palette断言；模型矩阵扩展完整局部收益0已拒绝，结构证明无重复身份命中不能加无收益缓存。保持固定UI/保留缓冲/RAF-only/0与4ms及验证隔离；完整N08性能/物理显示、听音与管理员堆采样仍待相应验收。'
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
print(json.dumps(dict(result=str(result), bindings=len(hashes), productionChanged=False, acceptance='NOT_RUN')))
