"""Bind paired native clocks, calibration and a single-cohort browser partition."""
import datetime
import hashlib
import json
import pathlib
import tempfile

root = pathlib.Path.cwd()
base = root/'artifacts/engine-product/N08'
hashes, memo = {}, {}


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
        assert (before.st_size, before.st_mtime_ns) == (after.st_size, after.st_mtime_ns)
    assert expected is None or memo[key] == expected, (str(path), expected, memo[key])
    hashes[str(path)] = memo[key]
    return path


def bound(path):
    result = read(bind(path))
    for group in ('hashes', 'sourceHashes', 'artifactHashes', 'projectHashes'):
        for source, digest in result.get(group, {}).items():
            bind(source, digest)
    return result


def gate(path):
    result = bound(path)
    assert result['identity'] == 'engine-product-development/1'
    assert result['status'] == 'PASS' and len(result['cases']) == 1
    assert result['cases'][0]['status'] == 'PASS'
    assert not result['failures'] and not result['skips'] and not result['changedInputs']
    return result


previous = base/'actor-scalar-revision-progress-wyqiaif9/result.json'
receipt = read(bind(base/'actor-scalar-revision-final-verification.json'))
bind(previous, receipt['hashes'][str(previous)])
prior = bound(previous)
assert prior['productionChanged'] is False
contracts = []
for name in ('N08-GL-NATIVE-THREAD-CLOCK', 'N08-GL-NATIVE-THREAD-CLOCK-LINKED',
             'N08-GL-NATIVE-THREAD-CLOCK-BOUND', 'N08-THREAD-CLOCK-CALIBRATION'):
    path = root/'docs/development/contracts'/f'{name}.json'
    contract = bound(path)
    rows = contract['sources']
    if isinstance(rows, list):
        for row in rows:
            bind(row['path'], row['sha256'])
    else:
        for source, digest in rows.items():
            bind(source, digest)
    contracts.append(str(path))
gate_path = root/'artifacts/engine-functional/N08/gl-native-thread-clock/run-MXmuXE/result.json'
g = gate(gate_path)
folder = pathlib.Path(g['cases'][0]['details']['raw']).parent
raw = bound(folder/'result.json')
assert raw['status'] == 'PASS' and len(raw['inputs']) == 120
assert raw['exit'] == dict(code=0, signal=None) and raw['retirement'] == dict(checked=13, alive=[])
assert not raw.get('forcedCleanup')
assert raw['webglContext']['preserveDrawingBuffer'] and not raw['webglContext']['desynchronized']
input_analysis = bound(folder/'input-latency-analysis.json')
queue = bound(folder/'current-presentation-queue-analysis.json')
instances = bound(folder/'presentation-instances-analysis.json')
browser = bound(folder/'retained-browser-queue-analysis.json')
native = bound(folder/'gl-native-thread-clock-analysis.json')
joint = bound(folder/'gl-browser-joint-analysis.json')
seal = bound(folder/'browser-task-result.json')
marks = bound(folder/'gl-native-marks.json')
assert len(input_analysis['negativeControls']) == 5
assert len(queue['negativeControls']) == 6 and len(queue['queueNegativeControls']) == 8
assert len(instances['negativeControls']) == 10 and len(browser['negativeControls']) == 9
assert len(native['negativeControls']) == 8 and len(joint['negativeControls']) == 10
assert marks['calls'] == native['calls'] == 1103 and marks['overflow'] == 0 and marks['retired']
assert len(native['threadExceedsWall']) == 29 and native['totals']['gcOverlapMs'] == 0
assert seal['status'] == 'SEALED' and not seal['dataLossOccurred'] and seal['bytes'] <= 33554432
assert joint['cycles'] == 111 and joint['cycleTotalMs'] == 2455
assert joint['nativeDeserialize']['events'] == 457 and joint['nativeDeserialize']['missingThreadDuration'] == 0
totals = {name: sum(v['exclusiveMs'][name] for v in joint['phases'].values())
          for name in joint['phases']['activeStep']['exclusiveMs']}
assert abs(sum(totals.values())-joint['cycleTotalMs']) < 1e-7
percent = {name: value/joint['cycleTotalMs']*100 for name, value in totals.items()}
cal_path = root/'artifacts/engine-functional/N08/thread-clock-calibration/run-qN0G84/result.json'
cal_gate = gate(cal_path)
cal = bound(base/'thread-clock-calibration-mzHhlt/analysis.json')
assert cal['decision'] == 'COARSE_AGGREGATE_DISTINCTION_SUPPORTED_NOT_PER_CALL_PRECISION'
assert [cal['groups'][key]['calls'] for key in ('empty', 'busy', 'blocked')] == [2000, 20, 10]
assert len(cal['negativeControls']) == 3 and cal['groups']['empty']['threadExceedsWall'] == 175
checks = read(bind(base/'gl-native-thread-helper-linked.log'))
assert checks['status'] == 'PASS' and len(checks['checks']) == 10
for suffix in ('lint-bound', 'calibration-lint-checked'):
    assert (base/f'gl-native-thread-{suffix}.log').read_text(encoding='utf-8-sig').strip() == ''
for path in base.glob('gl-native-thread-*.log'):
    if not any(word in path.name for word in ('record', 'planning', 'sync', 'final-verification')):
        bind(path)
bind(__file__)
record = dict(identity='n08-gl-native-thread-clock-progress/1',
    createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    status='SELECTED_NATIVE_QUERY_WAITS_MEASURED_NO_SAFE_REDUCTION_ESTABLISHED',
    qualification='NOT_RUN', productionChanged=False, previous=str(previous), contracts=contracts,
    gate=str(gate_path), raw=str(folder/'result.json'), input=raw['measurement']['input'],
    nativeAnalysis=str(folder/'gl-native-thread-clock-analysis.json'), nativeTotals=native['totals'],
    nativeGroups=native['groups'], negativeClockAnomalies=native['threadExceedsWall'],
    calibration=dict(gate=str(cal_path), analysis=str(base/'thread-clock-calibration-mzHhlt/analysis.json'),
                     decision=cal['decision'], busyRatio=cal['busyRatio'], blockedRatio=cal['blockedRatio'],
                     emptyAnomalies=175, controls=cal['negativeControls']),
    jointAnalysis=str(folder/'gl-browser-joint-analysis.json'), cycles=joint['cycles'],
    cycleTotalMs=joint['cycleTotalMs'], exclusiveMs=totals, exclusivePercent=percent, phases=joint['phases'],
    negativeControls=dict(input=5, scalar=6, scheduling=8, instance=10, browser=9, nativePair=8, joint=10, calibration=3),
    diagnosticHelperChecks=checks['checks'],
    failures=[
      dict(log=str(base/'gl-native-thread-helper-check.log'), resolution='CommonJS module missing in first checker; unchanged assertions passed in separate ESM linked checker.'),
      dict(log=str(base/'gl-native-thread-lint.log'), resolution='Original Function-based checker findings retained; separate ESM checker and active adapters pass targeted lint.'),
      dict(log=str(base/'gl-native-thread-build.log'), resolution='Nested build import absent; no timed capture from this build.'),
      dict(log=str(base/'gl-native-thread-build-linked.log'), resolution='Nested import quoting invalid; final bound adapter passed with same measured-call assertions.'),
      dict(log=str(base/'gl-native-thread-calibration-lint.log'), resolution='Unsupported --unix flag; --format unix invocation passes, original command failure retained.')],
    optimizationDecision=dict(status='NO_PRODUCTION_CHANGE',
      reason='Measured query waits justify targeting query boundaries; they do not justify deleting validation. Completion getError precedes deleteSync/transaction validation, while main begin/finish bracket real state writes. No same-state redundant check has been proven. Earlier shared-frame checkpoint trial failed ordinary-input retention; do not silently repeat or waive its result.',
      next='Separate remaining query/state-read scopes and command-service scheduling before choosing a new transaction-boundary optimization; retain all failure, ownership and RAF publication guarantees.'),
    limitations=[
      'First20input native-call totals and111completecycle exclusive totals have distinct denominators; neither is a per-input latency sum.',
      'Native markers include wrapper/argument overhead. Wall-minus-thread supports only coarse waiting/preemption inference, not exact driver/GPU/IPC attribution; all29negative anomalies retained.',
      'Selected GL queries total9.35percent of completecycle wall time. They are the largest identified selected-native cost, not proven majority of whole latency. Remaining script50.86percent is not pureJS CPU and uncovered24.07percent is not GPU or idle.',
      'Diagnostic120inputP9596.769ms/max106.9121ms is not repeated uninstrumented qualification. No new production speedup claimed.',
      'Production hashes unchanged including no-flicker preserved-buffer/desynchronizedfalse/RAF-only policies. No new temporal no-flicker, physicalscanout,16.7msfullframe, multi-device or60minute acceptance.'
    ], hashes=hashes)
out = pathlib.Path(tempfile.mkdtemp(prefix='gl-native-thread-clock-progress-', dir=base))/'result.json'
with out.open('x', encoding='utf-8') as stream:
    json.dump(record, stream, ensure_ascii=False, indent=2)
    stream.write('\n')
plan_path = root/'docs/development/ENGINE-PLAN.json'
plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('原生调用成对追踪及独立线程时钟校准完成：首20输入1103调用/2206标记无溢出，所选调用墙钟232.037ms、线程差33.295ms、GC重叠0；29条线程时间超过墙钟异常完整保留。独立2000空调用/20忙循环/10阻塞样本支持粗粒度CPU与等待区分，但175空调用异常排除逐调用精确CPU解释。getError栅栏后100.320ms、主绘制79.132ms为所选原生调用最大成本。统一111完整周期2455ms中错误检查185.286ms占7.547%、GC110.853ms占4.515%、Blink反序列化43.018ms占1.752%；上一帧就绪后的94.6ms有75.231ms错误检查。原5输入/6标量/8调度/10实例/9浏览器，加8原生配对/10联合分区/3校准负控及10诊断语义检查通过；120输入诊断P9596.769ms、13进程正常退出。未证明可安全删除的重复检查，不重复此前失败的检查合并试验；生产源码、防闪烁与资格状态不变，失败构建/checker/lint命令均保留。')
task['implementation']['remaining'][0] = '已定位所选原生调用主要墙钟成本为getError错误检查等待，粗粒度线程校准支持等待/抢占成分但不能精确归给GPU或驱动。统一111周期反序列化1.752%、GC4.515%、所选GL调用9.348%；余下Script50.860%仍包含未测原生调用，uncovered24.067%不得判GPU/空闲。下一步细分剩余状态查询与命令服务调度，再选择具有校验/错误/所有权等价证据的新边界优化；不直接删除getError，也不重跑已失败的检查合并来挑选低样本。保持固定NativeUI2、preserveDrawingBuffer:true/desynchronized:false、RAF-only、0/4ms两次准备及完整准入。普通输入重复、16.7ms整帧/全宿主/60分钟/设备资格仍未完成。'
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')
print(json.dumps(dict(path=str(out), bindings=len(hashes), exclusivePercent=percent)))
