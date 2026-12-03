"""Bind unique-instance timing and exclusive same-cycle browser evidence."""
import datetime
import hashlib
import json
import math
import pathlib
import sys
import tempfile

root = pathlib.Path.cwd()
base = root / 'artifacts/engine-product/N08'
hashes, memo, aliases = {}, {}, {}
proof_path = base / "presentation-instance-helper-final-type-proof.json"
proof = json.loads(proof_path.read_text(encoding="utf-8"))


def read(path):
    return json.loads(pathlib.Path(path).read_text(encoding='utf-8-sig'))


def bind(path, expected=None):
    path = pathlib.Path(path).resolve()
    before = path.stat()
    key = (str(path), before.st_size, before.st_mtime_ns)
    if key not in memo:
        with path.open('rb') as stream:
            memo[key] = hashlib.file_digest(stream, 'sha256').hexdigest()
        after = path.stat()
        assert (before.st_size,before.st_mtime_ns) == (after.st_size,after.st_mtime_ns)
    if expected is not None:
        if memo[key] != expected:
            assert str(path) == proof['current'] and expected == proof['originalSha256'], (str(path), expected, memo[key])
            bind(proof['original'], expected)
            aliases[str(path)] = dict(original=proof['original'], originalSha256=expected, currentSha256=memo[key], proof=str(proof_path))
    hashes[str(path)] = memo[key]
    return path


def bound(path):
    result = read(bind(path))
    for group in ('hashes','sourceHashes','artifactHashes','projectHashes'):
        for source,digest in result.get(group,{}).items():
            bind(source,digest)
    return result


def gate(path):
    result = bound(path)
    assert result['identity'] == 'engine-product-development/1'
    assert result['status'] == 'PASS' and len(result['cases']) == 1 and result['cases'][0]['status'] == 'PASS'
    assert not result['failures'] and not result['skips'] and not result['changedInputs']
    return result


def capture(folder):
    raw = bound(folder/'result.json')
    assert raw['status'] == 'PASS' and raw['exit'] == dict(code=0,signal=None)
    assert len(raw['inputs']) == 120 and raw['retirement'] == dict(checked=13,alive=[])
    assert not raw.get('forcedCleanup')
    assert raw['webglContext']['preserveDrawingBuffer'] is True
    assert raw['webglContext']['desynchronized'] is False
    latency = bound(folder/'input-latency-analysis.json')
    assert len(latency['negativeControls']) == 5 and latency['upperBoundMs']['samples'] == 120
    scalar = bound(folder/'current-presentation-queue-analysis.json')
    assert len(scalar['negativeControls']) == 6 and len(scalar['queueNegativeControls']) == 8
    return raw,latency,scalar


capture_gate_path = root/'artifacts/engine-functional/N08/presentation-instances/run-jpvADd/result.json'
capture_gate = gate(capture_gate_path)
mechanism_paths = [root/'artifacts/engine-functional/N08/presentation-instance-trace'/name/'result.json'
                   for name in ('run-Hw3zYu', 'run-xwHfVP')]
for path in mechanism_paths:
    result = gate(path)
    detail = result['cases'][0]['details']
    assert detail['sameTickDistinctInstances'] == detail['fenceRoles'] == 2
    assert detail['boundedRows'] == 32768 and detail['capacityOverflowObserved'] > 0
    assert detail['retainedOriginalException']
folder = pathlib.Path(capture_gate['cases'][0]['details']['raw']).parent
raw, latency, scalar = capture(folder)
instances = bound(folder/'presentation-instances-analysis.json')
browser = bound(folder/'retained-browser-queue-analysis.json')
phases = bound(folder/'instance-browser-phases.json')
mapped = bound(folder/'presentation-instance-callback-map.json')
assert instances['status'] == 'ACTUAL_INSTANCE_AND_FENCE_PAIRS_MEASURED'
assert len(instances['negativeControls']) == 10
assert instances['created'] == 578 and instances['published'] == 577
assert instances['canceled'] == 0 and len(instances['trailing']) == 1
assert not instances['unassociatedFenceIds'] and instances['untrackedBoundarySteps'] == 0
assert instances['repeatedTickInstances'] == 52
assert len(browser['negativeControls']) == 9 and browser['markMapping']['spreadUs'] <= 2
assert len(phases['negativeControls']) == 4 and phases['cycles'] == 85
assert phases['status'] == 'SAME_INSTANCE_SEALED_BROWSER_PHASES'
assert abs(sum(v['totalMs'] for v in phases['phases'].values())-phases['cycleTotalMs']) < 1e-6
gc = sum(v['exclusiveMs']['gcMs'] for v in phases['phases'].values())
phase_entries = [row for row in mapped['rows'] if row['phase'] == 'activeStep']
assert phase_entries[0]['mapped']['source'].endswith('viewport-presentation-scheduler.ts')
assert phase_entries[1]['mapped']['source'].endswith('viewport-presentation-scheduler.ts')
assert any(row['mapped'] and row['mapped']['source'].endswith('runtime-publication-port.ts')
           for row in mapped['rows'] if row['phase'] == 'betweenInstancesBeforeReady')
contract_path = root/'docs/development/contracts/N08-PRESENTATION-INSTANCES.json'
contract = bound(contract_path)
for row in contract['sources']:
    bind(row['path'], row['sha256'])
bind(proof_path)
assert proof['status'] == 'EXACT_EMITTED_JAVASCRIPT_EQUAL'
bind(proof['original'], proof['originalSha256'])
bind(proof['current'], proof['currentSha256'])
previous = base/'animation-state-preset-windows-progress-kqd_kmiu/result.json'
receipt = read(bind(base/'animation-state-preset-windows-final-verification.json'))
bind(previous, receipt['hashes'][str(previous)])
bound(previous)
for path in base.glob('presentation-instance-*.log'):
    bind(path)
bind(base/'analyze-instance-browser-phases-before-empty-check.py')
bind(base/'diagnostic-presentation-instance-trace-method-types.ts')
bind(base/'presentation-instance-helper-type-proof.json')
for suffix in ('types-final', 'lint-final'):
    assert (base/f'presentation-instance-{suffix}.log').read_text(encoding='utf-8-sig').strip() == ''
bind(__file__)
record = dict(identity='n08-presentation-instances-progress/1',
              createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
              status='UNIQUE_INSTANCE_AND_SAME_CYCLE_BROWSER_ATTRIBUTION_COMPLETE', qualification='NOT_RUN',
              previous=str(previous), contract=str(contract_path), productionChanged=False,
              captureGate=str(capture_gate_path), mechanismGates=[str(p) for p in mechanism_paths],
              raw=str(folder/'result.json'), input=latency, instances=instances,
              sameCycleBrowser=phases, mappedCallbacks=mapped,
              sameCycleGc=dict(totalMs=gc, percent=100*gc/phases['cycleTotalMs']),
              failures=[dict(kind='ANALYZER_NEGATIVE_CONTROL', path=str(base/'presentation-instance-browser-phases.log'),
                             correction='Empty reversed intervals now explicitly assert before indexing; all original controls retained.'),
                        dict(kind='DIAGNOSTIC_HELPER_TYPES', paths=[str(base/'presentation-instance-lint.log'), str(base/'presentation-instance-lint-current.log')],
                             correction='Explicit callable types replace any/method declarations. Exact emitted JavaScript equality proven; final type/lint checks pass.')],
              sourceSnapshotAliases=aliases,
              limitations=['Production rendering and no-flicker policy unchanged. Instrumentation is diagnostic build only.',
                           'Full120 scalar cohort and85 wholly sealed browser cycles are different cohorts; no cross-cohort percentile subtraction.',
                           'Active generator wall time includes native/driver/GC; browser script parents do not isolate deserialization or JavaScript self CPU.',
                           'Observed main-fence readiness and suspended intervals include scheduling; uncovered spans do not measure GPU execution, actual completion or idle.',
                           'One trailing instance is retained explicitly; normal shutdown/13process retirement passed. No full-frame16.7ms, repeated/device/60minute qualification.'], hashes=hashes)
out = pathlib.Path(tempfile.mkdtemp(prefix='presentation-instances-progress-', dir=base))/'result.json'
out.write_text(json.dumps(record, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')
plan_path = root/'docs/development/ENGINE-PLAN.json'
plan = read(plan_path)
task = next(task for milestone in plan['milestones'] for task in milestone['tasks'] if task['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(item['status'] == 'NOT_RUN' for item in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('当前动画状态共享源码新增独立诊断实例编号：578次准备、577次发布、52次重复tick均按实例区分，1个尾部实例显式保留，全部fence已配对；同步活动均值10.086ms、准备挂起2.408ms、就绪等RAF2.399ms，相邻实例间8.333ms，其中至上一帧被观察到完成7.047ms。首20输入内85个完整同实例周期1972.8ms：GC84.118ms约4.26%，活动段857.6ms、完成观察前616.1ms（未覆盖373.357ms）。输入诊断P9593.0331ms/120项、原5负控/6输入队列及8调度/10实例/9浏览器/4分区负控和13进程退出通过；源码映射与类型擦除等价证据绑定。未把活动墙钟称作纯JS、未覆盖称作GPU或反序列化；生产呈现策略未改，资格未提升。')
task['implementation']['remaining'][0] = '实例级当前证据已排除GC主导（同85周期4.26%）；优先把同步准备/绘制约10.1ms按资源、矩阵、控制器提交等具体调用继续定位，再针对重复工作优化。上一帧完成观察前均值7.05ms仍含浏览器/驱动/调度，85周期该段373.357ms未覆盖，不能直接当GPU执行或反序列化；就绪等RAF均值2.40ms，不能盲改RAF发布策略。保持全部准入、防闪烁设置和0/4ms两次准备；当前三个预设持续窗口已测，完整帧16.7ms、普通输入重复、全宿主/60分钟/设备资格仍待验收。'
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')
print(json.dumps(dict(path=str(out), bindings=len(hashes), aliases=len(aliases), cycles=phases['cycles'], gcPercent=record['sameCycleGc']['percent'])))


