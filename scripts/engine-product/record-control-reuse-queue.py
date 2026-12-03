"""Record current queue evidence; keep callback waits separate from GPU time."""
import collections
import hashlib
import json
import math
import pathlib
import tempfile

root = pathlib.Path.cwd()
read = lambda p: json.loads(pathlib.Path(p).read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
hashes = {}


def bind(path, expected=None):
    path = str(path)
    h = sha(path)
    assert expected is None or h == expected, path
    hashes[path] = h


def stats(values):
    values = sorted(values)
    return dict(samples=len(values), p50=values[math.ceil(len(values)*.5)-1], p95=values[math.ceil(len(values)*.95)-1], maximum=values[-1]) if values else None


contract = 'docs/development/contracts/N08-CONTROL-REUSE-PRESENTATION-QUEUE.json'
for row in read(contract)['sources']:
    bind(row['path'], row['sha256'])
bind(contract)
gate_path = 'artifacts/engine-functional/N08/current-presentation-queue/run-AXiOjs/result.json'
gate = read(gate_path)
assert gate['status'] == 'PASS' and len(gate['cases']) == 1 and gate['cases'][0]['status'] == 'PASS'
assert not gate['failures'] and not gate['skips'] and not gate['changedInputs']
for p, h in {**gate['hashes'], **gate['artifactHashes']}.items():
    bind(p, h)
bind(gate_path)
raw_path = gate['cases'][0]['details']['raw']
raw = read(raw_path)
base = pathlib.Path(raw_path).parent
analysis_path = base / 'current-presentation-queue-analysis.json'
validation_path = base / 'current-queue-input-validation.json'
analysis, validation = read(analysis_path), read(validation_path)
for path, r in [(analysis_path, analysis), (validation_path, validation)]:
    for p, h in r['hashes'].items():
        bind(p, h)
    bind(path)
assert len(analysis['cohort']) == 120 and len(analysis['negativeControls']) == 6 and len(analysis['queueNegativeControls']) == 8
assert validation['budget'] == 'FAIL' and validation['upperBoundMs']['samples'] == 120 and len(validation['negativeControls']) == 5
assert raw['retirement'] == dict(checked=13, alive=[]) and raw['exit'] == dict(code=0, signal=None)
assert raw['webglContext']['desynchronized'] is False and raw['webglContext']['preserveDrawingBuffer'] is True
events = raw['presentationInputTrace']['rows']
assert len(events) == 17445 and raw['presentationInputTrace']['overflow'] == 0
queues = {e[2]: e for e in events if e[0] == 18}
fences = {e[2]: e[3] for e in events if e[0] == 1}
outcomes = collections.Counter()
second_main_blocked = []
for i, event in enumerate(events):
    if event[0] != 19:
        continue
    queued = queues[event[2]]
    end = next(j for j in range(i+1, len(events)) if events[j][0] == 8)
    span = events[i:end+1]
    assert sum(e[0] == 7 for e in span) == 1 and not any(e[0] in [5, 19] for e in span[1:])
    blocked = [e for e in span if e[0] == 15]
    role = 'main-blocked' if blocked else 'controller-pending' if any(e[0] == 2 and e[3] == 37147 and fences.get(e[2]) == 0 for e in span) else 'other'
    outcomes[(queued[3], span[-1][3], role)] += 1
    if queued[3] == 4 and blocked:
        start = next((j for j in range(end+1, len(events)) if events[j][0] == 5), None)
        if start is None:
            second_main_blocked.append(dict(taskAt=event[1], followingRaf='UNOBSERVED'))
            continue
        stop = next(j for j in range(start+1, len(events)) if events[j][0] == 6)
        frame = events[start:stop+1]
        second_main_blocked.append(dict(taskAt=event[1], oldTick=blocked[-1][3], requestedTick=blocked[-1][4], followingRafGapMs=events[start][1]-event[1], followingDrawPending=frame[-1][4] == 1, followingPublished=any(e[0] == 14 for e in frame)))
assert sum(outcomes.values()) == 1361 and len(second_main_blocked) == 44
assert sum(r.get('followingDrawPending', False) for r in second_main_blocked) == 30

source_events = [e for e in events if e[0] == 10]
assert len(source_events) == 829 and all(b[3] >= a[3] for a, b in zip(source_events, source_events[1:]))
commits = [e for e in events if e[0] == 9]
assert len(commits) == 120
deliveries = []
for i, commit in enumerate(commits):
    assert commit[4] == raw['inputs'][i]['ack']['inputSequence']
    assert commit[3] == raw['inputs'][i]['ack']['tick'] + 1
    matching = [e for e in source_events if e[3] == commit[3] and e[1] >= commit[1]]
    assert matching
    deliveries.append(dict(index=i, tick=commit[3], firstDeliveryMs=matching[0][1]-commit[1], allSameTickDeliveryMs=[e[1]-commit[1] for e in matching]))
assert sum(len(r['allSameTickDeliveryMs']) > 1 for r in deliveries) == 1
runtime_source = 'studio/workspace/runtime-control-service.ts'
assert "this.#emit(scheduled && this.#status === 'running' && !sequences.some(ids => ids.length > 0));" in pathlib.Path(runtime_source).read_text(encoding='utf8')
bind(runtime_source)
for p in ['artifacts/engine-product/N08/studio-engine-profile-prepared-Sqz2pK/prepared.json', 'artifacts/engine-product/N08/input-composed-marker-prepared-fOapym/prepared.json', 'artifacts/engine-product/N08/input-capture-page-prepared-OfWHE8/prepared.json']:
    prepared = read(p)
    for field in ['sourceHashes', 'artifactHashes', 'projectHashes']:
        for path, h in prepared.get(field, {}).items():
            bind(path, h)
    bind(p)
for p in (root / 'artifacts/engine-product/N08').glob('control-reuse-queue-*.log'):
    if p.name != 'control-reuse-queue-progress.log':
        bind(p)
bind(__file__)
record = dict(identity='n08-control-reuse-queue-progress/1', status='CURRENT_PIPELINE_MEASURED_INPUT_BUDGET_FAIL_NO_PRODUCTION_CHANGE', qualification='NOT_RUN',
    previous='artifacts/engine-product/N08/actor-control-reuse-progress-ujq9gopp/result.json', contract=contract, gate=gate_path, raw=raw_path,
    analysis=str(analysis_path), validation=str(validation_path), summary=analysis['summary'], queue=analysis['queue'],
    taskOutcomes=[dict(delayMs=d, result=result, cause=cause, count=count) for (d, result, cause), count in outcomes.items()],
    secondTaskMainBlocked=second_main_blocked, sourceDelivery=dict(summary=stats([r['firstDeliveryMs'] for r in deliveries]), rows=deliveries, totalFramePublications=829, tickRegressions=0),
    negativeControls=analysis['negativeControls']+analysis['queueNegativeControls']+validation['negativeControls'],
    findings=[
        'Full current source trace17445/32768rows,zero overflow,120input pixels/ordered native ledger and13owner retirement validated. DiagnosticP95110.3926ms fails100ms; ordinary baseline108.2226ms remains separately scoped.',
        'Command-to-store-commitP9537.1ms; commit-to-GL-publication42.5ms; command-to-publication72.5ms. These renderer-clock intervals precede composed PNG receipt, not physical keyboard/scanout or pure GPU time.',
        'All120inputs apply exactly at ACKtick+1. Existing runtime code immediately publishes input-bearing commits. First matching viewport-frame source deliveryP950.4ms;829frame notifications never regress Tick. One Tick repeats three times; all matching notifications are retained, not silently deduplicated.',
        'Main-completion fence observed-readyP9518.5ms; controller-output25.9ms.44second4ms tasks still encounter pending main work, and30following RAF draws also remain pending. Merely moving the second check later is not established to avoid these waits.',
        '523ready barriers waitP9512.8ms for RAF publication.68inputs observe an old publication after input commit,101warm starts are matched and19unmatched. These associations do not justify repeating rejected ready-task/pending-replacement/overlap experiments.',
    ],
    next='Keep current no-flicker production behavior and verified caches. Instrument bounded input-specific stages in the actual NativeStudioRuntime owner (queue, request post, committed reply, immediate publication) using one host clock, with renderer queue trace as companion. Determine how much of command-to-commit37.1ms is host admission/execution versus transport/renderer receipt before changing scheduling. No extra ticks, skipped validation, budget relaxation, or retry of rejected policies without distinct causal evidence.', hashes=hashes)
out = pathlib.Path(tempfile.mkdtemp(prefix='control-reuse-queue-progress-', dir=root / 'artifacts/engine-product/N08')) / 'result.json'
out.write_text(json.dumps(record, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
plan_path = root / 'docs/development/ENGINE-PLAN.json'
plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('当前角色/实例复用版本完成有界呈现队列诊断：17445/32768事件、120输入像素、19负控和13进程回收验证通过。命令→提交P95为37.1ms，提交→绘制发布42.5ms，准备就绪→RAF发布12.8ms；诊断输入110.3926ms仍FAIL。全部输入作用于ACK后下一Tick，输入提交已有立即发布；视口首递送P95仅0.4ms且829通知无Tick倒退。44次第二预检查仍受主屏障阻塞，其中30次下一RAF也未就绪，未据此盲目改调度。')
task['implementation']['remaining'][0] = '保持无闪烁呈现与已验证缓存；下一步对实际NativeStudioRuntime的输入入队、RPC发送、提交回包、立即发布做有界同钟分段，区分37.1ms提交链路中的宿主与传输/接收成本，再决定改动。保留108.2226ms普通输入和110.3926ms诊断失败，不放宽100ms或重试缺少新因果证据的已拒绝方案。'
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
print(json.dumps(dict(result=str(out), hashes=len(hashes), events=len(events), inputs=120, productionUnchanged=True)))
