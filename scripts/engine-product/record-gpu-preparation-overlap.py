"""Preserve the bounded GPU overlap experiment without promoting input qualification."""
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


contract = bind(root / 'docs/development/contracts/N08-GPU-PREPARATION-OVERLAP.json')
spec = read(contract)
selection_path = bind(base / 'gpu-preparation-overlap-rejected-191hbbda/result.json')
selection = read(selection_path)
assert selection['status'] == 'REVERTED_INPUT_QUALIFICATION_FAILED_BENEFIT_NOT_STABLE'
candidate = bind(selection['candidate']['snapshot'])
assert sha(candidate) == selection['candidate']['sha256']
for row in spec['sources']:
    assert sha(bind(row['snapshot'])) == sha(bind(row['path'])) == row['sha256']
previous = bind(base / 'palette-admission-progress-wgab5vhw/result.json')
windows = []
for label, folder in [
    ('prior-original-standard', 'input-capture-page-prepared-fmBq4x/capture-fSXDwQ'),
    ('prior-original-all120', 'input-capture-page-prepared-fmBq4x/capture-V7e5I8'),
    ('candidate-standard', 'input-capture-page-prepared-2Ut23E/capture-sYyY2z'),
    ('candidate-all120', 'input-capture-page-prepared-2Ut23E/capture-JXImiy'),
    ('adjacent-restored-original-all120', 'input-capture-page-prepared-fmBq4x/capture-MmCPE3'),
]:
    raw_path = bind(base / folder / 'result.json')
    analysis_path = bind(raw_path.parent / 'input-latency-analysis.json')
    raw, analysis = read(raw_path), read(analysis_path)
    assert raw['status'] == 'PASS' and analysis['status'] == 'COLLECTION_VALIDATED'
    assert analysis['upperBoundMs']['samples'] == 120 and len(analysis['negativeControls']) == 5
    assert analysis['budget'] == 'FAIL'
    assert raw['retirement'] == {'checked': 13, 'alive': []}
    assert raw['webglContext']['desynchronized'] is False
    assert raw['finalRuntime']['status'] == 'paused' and 'hostScheduleOverload' not in raw['finalRuntime']
    for p, expected in analysis['hashes'].items():
        assert sha(p) == expected, p
        bind(p)
    trace = raw['presentationInputTrace']
    assert trace['overflow'] == 0
    active, pending = set(), set()
    maximum = overlaps = observed_pending = 0
    for kind, at, identity, value, extra in trace['rows']:
        if kind == 1:
            overlaps += bool(active)
            observed_pending += bool(active & pending)
            active.add(identity)
            maximum = max(maximum, len(active))
        if kind == 2 and value == 37147:  # WebGL TIMEOUT_EXPIRED
            pending.add(identity)
        if kind == 4:
            active.discard(identity)
            pending.discard(identity)
    assert maximum <= (2 if label.startswith('candidate') else 1)
    if label.startswith('candidate'):
        assert overlaps > 0 and observed_pending > 0
    else:
        assert overlaps == observed_pending == 0
    row = dict(label=label, raw=str(raw_path), analysis=str(analysis_path),
        upperBoundMs=analysis['upperBoundMs'], budget=analysis['budget'], warmup=analysis['warmup'],
        commits=analysis['commits'], traceRows=len(trace['rows']),
        traceConcurrency=dict(maximum=maximum, overlappingCreations=overlaps,
            creationsBehindObservedPending=observed_pending,
            scope='Already instrumented positive fence identities between creation and completed validation; stable input window, not a generic cancellation ledger.'))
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
for name, expected in [
    ('unit', 'PASS'), ('owner', 'PASS'), ('idle', 'PASS'),
    ('gpu', 'FAIL'), ('gpu-streaming', 'FAIL'), ('gpu-streaming-fixed', 'FAIL'),
    ('gpu-held-main', 'FAIL'), ('gpu-fence-events', 'FAIL'), ('gpu-near', 'PASS'),
    ('original-gpu', 'PASS'), ('input', 'PASS'), ('tail', 'PASS'), ('adjacent-control', 'PASS'),
]:
    log = bind(base / ('gpu-preparation-overlap-' + name + '.log'))
    matches = re.findall(r'D:\\game-creator\\artifacts\\engine-functional\\[^\r\n;]+\\run-[A-Za-z0-9]+', log.read_text(encoding='utf8'))
    assert len(matches) == 1, name
    path = bind(pathlib.Path(matches[0]) / 'result.json')
    gate = read(path)
    assert gate['status'] == expected and not gate['skips'] and not gate['changedInputs']
    if expected == 'PASS':
        assert not gate['failures'] and all(c['status'] == 'PASS' for c in gate['cases'])
    else:
        assert len(gate['failures']) == 1
    for p, expected_hash in gate['artifactHashes'].items():
        assert sha(p) == expected_hash, p
        bind(p)
    gates.append(dict(log=name, path=str(path), status=gate['status'], scope=gate['scope'],
        cases=gate['cases'], failures=gate['failures'], skips=0))

gpu = next(g for g in gates if g['log'] == 'gpu-near')['cases'][0]['details']
assert gpu['actualPngEqual'] and gpu['continuousPictureEqual'] and gpu['devicePngEqual'] and gpu['pointerEqual']
probe = gpu['asyncProbe']
assert probe['overlapSubmissions'] == 2 and probe['maxOwnedSyncs'] == 2
assert probe['ownedSyncs'] == probe['blockingWaits'] == probe['readbacksBeforeReady'] == gpu['ownedAfterClose'] == 0
assert probe['fences'] == probe['deleted'] == 15
original = next(g for g in gates if g['log'] == 'original-gpu')['cases'][0]['details']
assert len(original['cases']) == 10 and original['fullOutputValidation'] and original['ownedAfterClose'] == 0
assert original['actualFieldsCompared'] == 3145728 and original['multichunkFieldsCompared'] == 6291456
for p in base.glob('gpu-preparation-overlap-*.log'):
    bind(p)
for p in pathlib.Path(spec['sources'][0]['snapshot']).parent.glob('*.mjs'):
    bind(p)
for name in ['check-gpu-preparation-overlap.mjs', 'check-gpu-preparation-overlap-gpu.mjs']:
    bind(root / 'scripts/engine-product' / name)
bind(__file__)
out = pathlib.Path(tempfile.mkdtemp(prefix='gpu-preparation-overlap-progress-', dir=base))
restored = bind(spec['sources'][0]['path'])
snapshot = out / restored.name
shutil.copyfile(restored, snapshot)
bind(snapshot)
report = dict(identity='n08-gpu-preparation-overlap-progress/1',
    status='EXPERIMENT_REVERTED_INPUT_QUALIFICATION_INCOMPLETE',
    createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(), previous=str(previous),
    selection=str(selection_path), candidate=str(candidate),
    productionSources=[dict(path=str(restored), snapshot=str(snapshot), sha256=sha(restored))],
    windows=windows, gates=gates,
    verification=dict(typecheck=dict(status='PASS', log=str(base / 'gpu-preparation-overlap-types-final.log')),
        targetedLint=dict(status='PASS', log=str(base / 'gpu-preparation-overlap-lint.log'))),
    findings=[
        'Candidate permits exactly one next animation GPU preparation behind one prior main completion, with a nonblocking barrier after complete animation validation and before any next main drawing. Added cancellation finally retires both owners even if main cancellation throws. Candidate is archived, not active production.',
        'Initial stable-frame test did not exercise overlap. Streaming probe initially forced delay into device restoration and failed its old-published-tick assertion. Restricting the added forced delay to streaming restored lifecycle behavior; the original pending-frame and full-pixel assertions remain.',
        'Even with24main pending polls, far-camera test produced no overlapping animation candidate: real creation trace showed cadence reused the first Tick135 pose. Added an authored near camera so ordinary distance cadence generates fresh animation work. No production cadence override or test fast path.',
        'Four actual windows compare stable and continuous frozen/current frames. Near path shows2overlaps,max2syncs; bothTick121and135 publish and continuous PNGs match frozen reference; stable PNG/pointer/Scene picking/5200msidle/resize/device recovery pass,15syncs retire. Original async pool10cases and all complete numeric fields pass.',
        'Ordinary candidate first20input trace shows10overlaps,max2syncs; prior path shows0,max1. Mechanism is actually integrated in the tested ordinary build, not only the focused fixture.',
        'Candidate120inputP95=129.0097ms; candidate all120trace=130.1254ms; restored adjacent all120=140.0755ms; prior original all120=120.0106ms. Every windowFAIL100ms. Adjacent tail improvement alone does not establish a stable gain.',
        'Candidate frameToDrawP95=47.4ms vs prior47.5ms and adjacent60.0ms, while candidate median33.4ms vs prior27.9ms and adjacent26.85ms. Do not label the candidate a proven regression or claim qualification. Production restored byte-for-byte to the frozen preceding path.',
    ],
    next='Prioritize reducing measured renderer CPU work and remaining input-to-store delay using current fine-grained evidence. The existing resources_camera phase includes nested output acquisition; do not attribute its entire elapsed time to resource loading or repeat rejected overlap/cutover variants without new evidence.',
    limitations=['N08-02 remains IMPLEMENTING; all three acceptance items remain NOT_RUN.',
        'Current experimental check scripts require the archived candidate and are not active production regression gates.',
        'Simultaneous main/candidate cancellation was verified at the ownership barrier and original GPU pool teardown separately; no claim of simultaneous real-context teardown qualification after candidate withdrawal.',
        'Whole-frame/physical scanout and cross-profile qualification incomplete; normal composition and owner no-flicker confirmation retained. N06 listening and administrator heap terminal deferrals unchanged.'], hashes=hashes)
result = out / 'result.json'
result.write_text(json.dumps(report, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
plan_path = root / 'docs/development/ENGINE-PLAN.json'
plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
assert not any('gpu-preparation-overlap-progress-' in p for p in task['evidence']), 'Already recorded'
shutil.copyfile(plan_path, out / 'ENGINE-PLAN.before.json')
task['evidence'].append(result.relative_to(root).as_posix())
task['implementation']['completed'].append('完成有界GPU准备重叠实验并保守撤回：近景真实GPU记录2次重叠、最多2栅栏，连续Tick121/135及稳定PNG与冻结原实现一致，输入/Scene拾取/5200ms静止/设备恢复和15栅栏回收通过；原异步池10项完整字段校验保留。普通入口首20输入实际10次重叠，但120输入P95=129.0097ms、全量追踪130.1254ms均FAIL；相邻原实现140.0755ms与此前120.0106ms显示波动，帧到绘制P95未形成稳定收益。候选和5次探针失败保留，生产文件精确恢复。所有权取消异常检查通过，不将其冒充两个真实GPU任务同时拆除资格。')
task['implementation']['remaining'][0] = '继续降低普通入口CPU处理和输入到store等待并完成100ms资格。GPU准备重叠实验已撤回：候选P95=129.0097/130.1254ms，相邻原实现140.0755ms，均FAIL；当前仍保留单主画面栅栏及palette共享。结合已有细分成本定位实际热点，resources_camera包含嵌套输出获取，不将其全额算作资源加载；不重复无新证据的重叠/候选切换实验，不挑历史最低值。保持正常合成、完整快照、非阻塞GPU和原预算；整帧、跨档位/DPI及内存/设备暂缓继续保留。'
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
print(json.dumps(dict(result=str(result), files=len(hashes), gates=len(gates), windows=len(windows), inputBudget='FAIL', production='EXACT_RESTORED')))
