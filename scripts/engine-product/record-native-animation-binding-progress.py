"""Bind complete phase diagnosis, source parity and current ordinary evidence."""
import hashlib
import json
import pathlib
import sys
import tempfile

root = pathlib.Path.cwd()
read = lambda p: json.loads(pathlib.Path(p).read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
key = lambda p: str(pathlib.Path(p).resolve()).lower()
hashes, archived = {}, {}


def include(p):
    hashes[str(p)] = sha(p)


before_path = 'artifacts/engine-product/N08/native-animation-binding-before-1sgkhbfe/result.json'
include(before_path)
for row in read(before_path)['sources']:
    assert sha(row['snapshot']) == row['sha256']
    archived[key(row['source']), row['sha256']] = row['snapshot']
    include(row['snapshot'])
snapshot = 'artifacts/engine-product/N08/native-animation-binding-check-3sK0LM/check-before-lint.mjs'
archived[key('scripts/engine-product/check-native-animation-binding-reuse.mjs'), sha(snapshot)] = snapshot
include(snapshot)


def bind(mapping):
    for p, h in mapping.items():
        if sha(p) == h:
            include(p)
        else:
            snapshot = archived.get((key(p), h))
            assert snapshot, p
            assert sha(snapshot) == h
            include(snapshot)


def gate(path, count, expected='PASS'):
    g = read(path)
    assert g['status'] == expected and len(g['cases']) == count
    assert g['skips'] == g['changedInputs'] == []
    assert len(g['failures']) == sum(c['status'] == 'FAIL' for c in g['cases'])
    assert all(c['status'] == expected for c in g['cases'])
    bind(g['hashes'])
    bind(g.get('artifactHashes', {}))
    include(path)
    return g


timeline_gate = 'artifacts/engine-functional/N08/studio-engine-profile-window/run-kk6DKr/result.json'
gate(timeline_gate, 1, 'FAIL')
analysis_path = 'artifacts/engine-product/N08/studio-engine-profile-prepared-y6r8Jf/capture-UTClCl/direct-worker-timeline-analysis.json'
analysis = read(analysis_path)
assert analysis['coverage'] == dict(seen=5025, retained=4096, overwritten=929, frozenAtOverload=True,
                                  pairedTicks=[46, 243], pairs=198, nativeOrdinals=[49, 246])
assert analysis['normalExit'] == dict(code=0, signal=None) and not analysis['pulseGaps']
assert analysis['overload']['tick'] == 243 and analysis['overload']['initialDebtNs'] == 116556186
bind(analysis['hashes'])
include(analysis_path)

behavior_path = 'artifacts/engine-functional/N08/native-animation-binding-reuse/run-IeYvv7/result.json'
behavior = gate(behavior_path, 1)
detail = behavior['cases'][0]['details']
assert detail['ticks'] == 450 and detail['actors'] == 32 and detail['completeFramesEqual'] == 451
assert detail['completeAudioAndUiEveryTick'] and detail['initialFrameUnchanged']
assert detail['immutableMovingBindingReuses'] == detail['omittedWorkerBindingFields'] == 37396
assert detail['changedBindings'] == 768 and detail['transitionTicks'] == [121, 241, 301, 331, 361, 421]
gate('artifacts/engine-functional/N08/native-animation-binding-reuse/run-BY6VnB/result.json', 1)
worker_path = 'artifacts/engine-functional/N08/worker-render-fields/run-gZOnV7/result.json'
worker = gate(worker_path, 3)
w = worker['cases'][0]['details']
assert w['fullFramesEqual'] == w['buffersTransferredAndDetached'] == 137
assert w['recurringFullBytes'] == 2263671 and w['recurringWireBytes'] == 929211
assert w['immutableObjectReuses'] == 8081
receipt_path = 'artifacts/engine-functional/N08/worker-render-field-receipts/run-2f33CM/result.json'
receipts = gate(receipt_path, 3)
assert all(c['details']['actualChildRetired'] and c['details']['noContinuation'] and
           c['details']['residency'] == dict(worker=0, native=0, requests=0) for c in receipts['cases'])
guard_path = 'artifacts/r10-architecture/P68-01/run-jvNsl1/result.json'
gate(guard_path, 4)
immutable_path = 'artifacts/r10-native-immutable-projection-v1/run-GcZvz7/result.json'
immutable = read(immutable_path)
assert immutable['status'] == 'PASS' and immutable['initialCopies'] == 0 and len(immutable['checks']) == 7
bind(immutable['hashes'])
include(immutable_path)

ordinary_path = sys.argv[1]
ordinary = gate(ordinary_path, 1, read(ordinary_path)['status'])
raw_paths = [p for p in ordinary['artifactHashes'] if pathlib.Path(p).name == 'result.json' and pathlib.Path(p).parent.name.startswith('capture-')]
assert len(raw_paths) == 1
raw_path = pathlib.Path(raw_paths[0])
raw = read(raw_path)
ledger = read(raw_path.parent / 'ledger.json')['report']
assert ledger['status'] == ledger['completionClock']['status'] == 'COMPLETE'
assert ledger['omitted'] == ledger['completionClock']['omitted'] == 0
clock = ledger['completionClock']['commits']
simulation = {r['tick']: r['simulationMs'] for r in ledger['commits']}
intervals = [dict(tick=b['tick'], intervalMs=(int(b['completedAtNs'])-int(a['completedAtNs']))/1e6,
                  simulationMs=simulation[b['tick']]) for a, b in zip(clock, clock[1:])]
if raw['status'] == 'FAIL':
    assert raw['progress']['runtimeStatus'] == 'paused'
    assert raw['failedRuntime']['hostScheduleOverload']['initialDebtNs'] > 100000000
    assert raw['cleanupExit'] == dict(code=0, signal=None) and not raw.get('forcedCleanup')
else:
    assert raw['status'] == 'PASS' and raw['retirement'] == dict(checked=13, alive=[])
    assert len(raw['negativeControls']) == 12 and raw['exit'] == dict(code=0, signal=None)

for name in ['behavior', 'behavior-final', 'worker', 'receipts', 'immutable', 'typecheck', 'lint', 'lint-final', 'guard', 'ordinary-prepare', 'ordinary']:
    p = root / ('artifacts/engine-product/N08/native-animation-binding-' + name + '.log')
    include(p)
    if name in ['typecheck', 'lint-final']:
        assert not p.read_text(encoding='utf8').strip()
for name in ['prepare', 'capture', 'analysis']:
    include(root / ('artifacts/engine-product/N08/direct-worker-timeline-' + name + '.log'))
for p in [__file__, 'docs/development/contracts/N08-NATIVE-ANIMATION-BINDING-REUSE.json',
          'docs/development/contracts/N08-DIRECT-WORKER-TIMELINE.json',
          'artifacts/engine-product/N08/worker-render-field-index-progress-hd4idxk5/result.json']:
    include(p)

record = dict(identity='n08-native-animation-binding-progress/1', status='MOVING_NATIVE_BINDING_IDENTITY_REUSED', qualification='NOT_RUN',
              implementation='Existing transform-only mesh projection reuses its prior frozen animation binding when the original complete native binding comparison matches. Original binding parser still runs and all changed state/pins invalidate; no added cache or history. Existing Worker field reuse now omits repeated binding objects even while actor transforms change.',
              diagnostic=dict(gate=timeline_gate, analysis=analysis_path, coverage=analysis['coverage'],
                              stages=analysis['stages'], pairedStats=analysis['pairedStats'], nativeCommitRate=analysis['nativeCommitRate']),
              checks=dict(behavior=behavior_path, worker=worker_path, corruptReceipts=receipt_path, immutable=immutable_path,
                          guard=guard_path, typecheck='PASS', lint='PASS'), parity=detail, workerReuse=w,
              ordinary=dict(gate=ordinary_path, raw=str(raw_path), status=raw['status'], progress=raw.get('progress'),
                            overload=raw.get('failedRuntime', {}).get('hostScheduleOverload'), commits=len(ledger['commits']),
                            ledger='COMPLETE', omitted=0, cleanup=raw.get('cleanupExit', raw.get('exit')), retirement=raw.get('retirement'),
                            final30CommitIntervals=intervals[-30:], largestFinal300Intervals=sorted(intervals[-300:], key=lambda r: r['intervalMs'], reverse=True)[:8]),
              limitations=['The pre-change diagnostic has929overwritten prefix records and198complete paired ticks. Moving stage permit service averages16.439ms plus completion acknowledgement, versus roughly11ms before moving. Wall times include scheduling/observer cost, are nested and cannot be summed indiscriminately or equated to CPU.',
                           'The137frame Worker JSON proxy excludes numerical ArrayBuffer contents. Its2263671to929211bytes is not an IPC byte/CPU/whole-frame measurement; authoritative numeric lanes and all original admission remain.',
                           'Original450tick parity first passed with one unused test binding lint finding. Exact test source and pass are retained; lint-fixed test was rerun unchanged in assertions.',
                           'Current ordinary evidence is a single window, not all profiles/DPI, full-frame/input latency or memory acceptance. No Rust changes/build, installation or publication. Listening, elevated heap terminal and device deferrals remain pending.'], hashes=hashes)
plan_path = root / 'docs/development/ENGINE-PLAN.json'
plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
assert not any('native-animation-binding-progress-' in p for p in task['evidence'])
out = pathlib.Path(tempfile.mkdtemp(prefix='native-animation-binding-progress-', dir=root / 'artifacts/engine-product/N08')) / 'result.json'
out.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
task['evidence'].append(out.relative_to(root).as_posix())
progress = raw.get('progress', {})
task['implementation']['completed'].append('直接Worker链路完整阶段诊断保留198配对Tick，动态阶段许可执行均值16.439ms、另有完成确认；未当作CPU或独立因果。移动网格复用原完整比较已确认相同的冻结动画绑定，保留原解析校验。32角色450Tick共451帧/音频/UI与修改前完全一致，6次控制转换、37396次绑定复用、原帧不变和真实Worker/损坏回执/投影隔离检查通过。普通窗口状态' + raw['status'] + '、提交' + str(len(ledger['commits'])) + '、绘制' + str(progress.get('frames', '见原始报告')) + '，账本零遗漏；性能总资格未验收。')
task['implementation']['remaining'][0] = '已减少动态阶段重复动画绑定传输，但最新普通窗口在Tick5169/3697绘制后仍积压100.402944ms；末段多个提交间隔18–22ms，不能归结为一次100ms停顿。继续处理完整链成本，优先核查NativeAnimationProjection多个材质部件同Tick对同一动画时钟的重复独立观察复制，定义当前世界/Tick失效和有界共享而保留原解析校验；同步输入、暂停/存档、可靠输出和失败会话顺序不变。仍需全部负载/DPI及60Hz/16.7ms/100ms资格。'
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(result=str(out), boundFiles=len(hashes), ordinary=raw['status'], commits=len(ledger['commits'])), ensure_ascii=True))
