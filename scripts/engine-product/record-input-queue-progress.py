"""Record the complete input-queue diagnostic without claiming performance acceptance."""
import datetime
import hashlib
import json
import pathlib
import shutil
import tempfile

root = pathlib.Path.cwd()
base = root/'artifacts/engine-product/N08'
read = lambda p: json.loads(pathlib.Path(p).read_text(encoding='utf8'))
hashes = {}


def bind(path, expected=None):
    path = pathlib.Path(path).resolve()
    with path.open('rb') as stream:
        digest = hashlib.file_digest(stream,'sha256').hexdigest()
    assert expected is None or expected == digest, path
    hashes[str(path)] = digest
    return path


raw_path = bind(base/'input-capture-page-prepared-UqUqJE/capture-WhYSQp/result.json')
raw = read(raw_path)
gate_path = bind(root/'artifacts/engine-functional/N08/input-tail-trace/run-ubDjdG/result.json')
gate = read(gate_path)
assert gate['status'] == 'PASS' and len(gate['cases']) == 1 and gate['cases'][0]['status'] == 'PASS'
assert gate['changedInputs'] == gate['failures'] == gate['skips'] == []
for mapping in (gate['hashes'],gate['artifactHashes']):
    for path,digest in mapping.items(): bind(path,digest)
analyses = {}
for name in ['input-queue-analysis','input-latency-analysis','input-tail-stage-analysis','input-gpu-timing-analysis']:
    path = bind(raw_path.parent/(name+'.json')); value=read(path)
    for source,digest in value['hashes'].items(): bind(source,digest)
    analyses[name] = value
queue,latency,stages,gpu = [analyses[name] for name in ['input-queue-analysis','input-latency-analysis','input-tail-stage-analysis','input-gpu-timing-analysis']]
assert queue['status'] == 'ALL120_MAIN_INPUT_REQUEST_PUBLICATION_BOUND' and len(queue['inputs']) == 120 and len(queue['negativeControls']) == 10
assert queue['counts'] == dict(inputs=120,inFlight=90,idle=30,additionalQueuedTicks=0,inputsAwaitingNextRequestBeforePublication=0,nextPermitBeforeCompletionContinuation=5)
assert latency['status'] == 'COLLECTION_VALIDATED' and latency['budget'] == 'FAIL' and len(latency['negativeControls']) == 5
assert stages['status'] == 'ALL120_STAGES_VALIDATED' and len(stages['negativeControls']) == 3
assert gpu['status'] == 'MEASURED_NOT_QUALIFIED' and len(gpu['negativeControls']) == 10
a = gpu['animation']; assert a['measured'] == a['queries']['created'] == a['queries']['deleted'] == 162 and a['queries']['live'] == 0 and not a['pending'] and not a['measuredWithoutCompletedFence']
assert raw['retirement'] == dict(checked=13,alive=[]) and raw['exit'] == dict(code=0,signal=None) and not raw.get('forcedCleanup')
assert raw['webglContext']['desynchronized'] is False and raw['webglContext']['preserveDrawingBuffer'] is True
assert raw['finalRuntime']['status'] == 'paused' and 'hostScheduleOverload' not in raw['finalRuntime']
contract = bind(root/'docs/development/contracts/N08-INPUT-QUEUE-TIMELINE.json')
spec = read(contract)
for row in spec['sources']: bind(row['path'],row['sha256'])
for path in base.glob('input-queue*.log'): bind(path)
for path in base.glob('input-queue-*-adapter-*'):
    if path.is_dir():
        for file in path.rglob('*'):
            if file.is_file(): bind(file)
for name in ['prepare-input-queue-before-escape-fix.mjs','analyze-input-queue-before-continuation-fix.py']: bind(base/name)
for name in ['prepare-input-queue-timeline.mjs','capture-input-queue-timeline.mjs','analyze-input-queue-timeline.py','record-input-queue-progress.py']: bind(root/'scripts/engine-product'/name)
previous = bind(base/'candidate-latency-cutover-progress-6qztfr4z/result.json')
report = dict(identity='n08-input-queue-progress/1',status='INPUT_QUEUE_DIAGNOSTIC_COMPLETE_NO_EXTRA_TICK_WAIT_FOUND',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    previous=str(previous),contract=str(contract),productionUnchanged=spec['sources'],gate=dict(path=str(gate_path),status=gate['status'],scope=gate['scope'],cases=gate['cases']),
    raw=str(raw_path),inputUpperBoundMs=latency['upperBoundMs'],inputBudget=latency['budget'],commits=latency['commits'],
    counts=queue['counts'],mainIntervals=queue['summary'],rendererIntervals=stages['stages'],animation={k:v for k,v in a.items() if k!='pairs'},
    negativeControls={name:value['negativeControls'] for name,value in analyses.items()},
    findings=[
        'All120 accepted/submitted/applied input sequences bind to one actual audit and main command/request/reply/publication, then to renderer committed Tick by semantic identity.30984 scalar rows, no overflow,1673 committed Ticks, all13 owned processes retired.',
        'Receipt/audit Tick is the application starting Tick. All120 were applied and delivered as Tick+1.90 inputs arrived during the immediately preceding in-flight Tick,30 during idle pacing. No additional queued Tick and no input result awaiting a following native request before publication.',
        'Main accepted-to-request-post median8.7330/P9514.0464ms. Post-to-main-reply-end12.40375/16.8987ms includes Worker/native work, queues and decoding, not pure CPU or IPC. Main entry-to-publication-end22.59655/29.8242ms. Applied-to-publication-end1.41005/1.8807ms. Quantiles are separate, not added.',
        'Input audit submit is accounted after synchronous request post and previous publication flush: post-to-accounting median1.21025/P953.6852ms. Using submit as the actual dispatch boundary would overstate input queue time.',
        'Initial analyzer incorrectly required completion await continuation before the next permit. Five real cases dispatch next permit first (signed delta minimum-2.065ms): stdout can consume ack and next permit before promise continuation. Preserved failed analysis and corrected boundary meaning; no fabricated nonnegative gap or scheduler serialization claim.',
        'Diagnostic input P95142.9505ms remains FAIL100ms. Renderer input-to-storeP9537.4ms, frame-to-completed-drawP9563.8ms, input-to-drawP9591.9ms.162 animation queries all measured/deleted, GPUmedian0.579584/P951.547264ms; first-observed-validation wallP9537.5ms is not pure GPU time.',
        'Initial diagnostic builder had a generated-string quoting SyntaxError before launching Electron; preserved source/log and repaired quoting. Original collection, pixel, input, GPU and retirement assertions remain intact, plus10 queue identity/order/overflow negative controls. Production sources byte-unchanged and normal no-flicker composition retained.'
    ],next='Continue ordinary input optimization on renderer scheduling/main-frame completion and composition. Use same-renderer causal intervals to distinguish main-draw backpressure from animation fence observation and RAF/task delay, especially the slow frame-to-draw cohort; retain unfinished boundaries rather than inventing readiness. The new host trace does not justify bypassing ordered Tick admission, moving inputs into already dispatched requests, or repeating rejected ready-cutover/Worker trials. Keep100ms budget,quality,allnumeric/GLchecks,normalcomposition andtwo prechecks.',
    limitations=['N08-02 remains IMPLEMENTING with all three acceptance entries NOT_RUN. Neither diagnostic collection PASS nor absent extra Tick establishes input/full-frame/physical-presentation qualification.',
        'Prior135.0997ms and107.06ms controls remain valid failures; a slower diagnostic is not by itself causal regression evidence.',
        'N06 listening remains owner-deferred; N08-01 privileged Windows heap sampling still needs the promised administrator terminal.'],hashes=hashes)
out=pathlib.Path(tempfile.mkdtemp(prefix='input-queue-progress-',dir=base)); result=out/'result.json'
result.write_bytes((json.dumps(report,ensure_ascii=False,indent=2)+'\n').encode())
plan_path=root/'docs/development/ENGINE-PLAN.json'; plan=read(plan_path)
task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
assert not any('input-queue-progress-' in p for p in task['evidence'])
shutil.copyfile(plan_path,out/'ENGINE-PLAN.before.json')
task['evidence'].append(result.relative_to(root).as_posix())
task['implementation']['completed'].append('普通入口补齐120输入主进程接收/请求/应用/发布关联：30984行无溢出，单审计360事件、1673提交及13进程退休通过。90输入到达时前一Tick在途、30等待正常许可；全部应用起始Tick→结果Tick+1，没有额外排队Tick或等待下一请求才发布。接受到请求P95 14.0464ms，主入口到发布29.8242ms；submit账本在真实post之后，不能当派发时刻。保留首次脚本转义失败及分析器错误顺序假设：5次下一许可先于完成Promise续体，修正为有符号间隔；10负控通过。诊断输入P95 142.9505ms仍FAIL，renderer帧到draw63.8ms；162动画查询全测量/回收，GPU P95 1.547264ms。生产7源SHA不变，保持无闪烁正常合成，未推进资格。')
task['implementation']['remaining'][0]='继续解决普通输入超100ms：最新主进程诊断142.9505ms、原路径135.0997/107.06ms均FAIL。120输入不存在额外排队Tick，结果提交即发布；不据此越过权威Tick/调度许可。下一步聚焦renderer帧到draw尾部（本轮P95 63.8ms），按同renderer时钟区分主画面栅栏反压、动画完成首次观察与RAF/预处理等待；保留真实GPU与提交身份，不把间隔当纯GPU或把分位数相加。数值Worker/CPU-only-ready替换无新因果证据不重试。保持2次预检查、完整旧画面、全部数值/GL校验、原预算和正常无闪烁合成；N06/N08-01暂缓不变。'
plan_path.write_bytes((json.dumps(plan,ensure_ascii=False,indent=2)+'\n').encode())
print(json.dumps(dict(result=str(result),boundFiles=len(hashes),counts=queue['counts'],budget=latency['budget'])))
