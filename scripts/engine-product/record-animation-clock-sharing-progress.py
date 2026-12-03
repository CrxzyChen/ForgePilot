"""Bind scoped animation observations and the unchanged ordinary-window gate."""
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


before_path = 'artifacts/engine-product/N08/animation-clock-sharing-before-uc3kw_r1/result.json'
include(before_path)
for row in read(before_path)['sources']:
    assert sha(row['snapshot']) == row['sha256']
    archived[key(row['source']), row['sha256']] = row['snapshot']
    include(row['snapshot'])
snapshot = 'artifacts/engine-product/N08/animation-clock-sharing-check-UaLzFm/check-first.mjs'
archived[key('scripts/engine-product/check-animation-clock-sharing.mjs'), sha(snapshot)] = snapshot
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


previous_path = 'artifacts/engine-product/N08/native-animation-binding-progress-l7mqd4s0/result.json'
bind(read(previous_path)['hashes'])
include(previous_path)
behavior_path = 'artifacts/engine-functional/N08/animation-clock-sharing/run-pCE9xW/result.json'
behavior = gate(behavior_path, 4)
detail = behavior['cases'][3]['details']
assert detail['actors'] == 32 and detail['ticks'] == 450 and detail['completeFrames'] == 451
assert detail['completeAudioUi'] and detail['perTickReads'] == dict(before=128, current=32)
assert detail['savedClockObservations'] == 43200
assert behavior['cases'][0]['details']['distinctClocks'] == behavior['cases'][0]['details']['distinctClockReads'] == 2
assert [r['materials'] for r in behavior['cases'][0]['details']['rows']] == [1, 4, 8]
assert all(r['sharedReads'] == r['constructorReads'] == 1 and r['isolated'] for r in behavior['cases'][0]['details']['rows'])
assert all(behavior['cases'][1]['details'].values())
assert behavior['cases'][2]['details']['invalidClockVariants'] == 6
gate('artifacts/engine-functional/N08/animation-clock-sharing/run-lrFPAV/result.json', 4)
worker_path = 'artifacts/engine-functional/N08/worker-render-fields/run-dVGL1c/result.json'
worker = gate(worker_path, 3)
assert worker['cases'][0]['details']['fullFramesEqual'] == worker['cases'][0]['details']['buffersTransferredAndDetached'] == 137
receipt_path = 'artifacts/engine-functional/N08/worker-render-field-receipts/run-AWKaDC/result.json'
receipts = gate(receipt_path, 3)
assert all(c['details']['actualChildRetired'] and c['details']['noContinuation'] and
           c['details']['residency'] == dict(worker=0, native=0, requests=0) for c in receipts['cases'])
guard_path = 'artifacts/r10-architecture/P68-01/run-HwNrN8/result.json'
gate(guard_path, 4)
immutable_path = 'artifacts/r10-native-immutable-projection-v1/run-bYwMPH/result.json'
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
if raw['status'] == 'FAIL':
    assert raw['progress']['runtimeStatus'] == 'paused'
    assert raw['failedRuntime']['hostScheduleOverload']['initialDebtNs'] > 100000000
    assert raw['cleanupExit'] == dict(code=0, signal=None) and not raw.get('forcedCleanup')
else:
    assert raw['status'] == 'PASS' and raw['retirement'] == dict(checked=13, alive=[])
    assert len(raw['negativeControls']) == 12 and raw['exit'] == dict(code=0, signal=None)
    assert raw['progress']['frames'] == raw['measurement']['drawCallbacks'] == 4200
    assert raw['measurement']['commitWindow']['intervals'] == 3600
    assert len(raw['measurement']['segments']) == 6
    assert all(59 <= s['commitsPerSecond'] <= 61 for s in raw['measurement']['segments'])

for name in ['behavior', 'behavior-final', 'worker', 'receipts', 'immutable', 'typecheck', 'lint', 'lint-final', 'guard', 'ordinary-prepare', 'ordinary']:
    p = root / ('artifacts/engine-product/N08/animation-clock-sharing-' + name + '.log')
    include(p)
    if name in ['typecheck', 'lint-final']:
        assert not p.read_text(encoding='utf8').strip()
include(__file__)
include('docs/development/contracts/N08-ANIMATION-CLOCK-SHARING.json')
record = dict(identity='n08-animation-clock-sharing-progress/1', status='SYNCHRONOUS_PROJECTION_CLOCK_SHARING_IMPLEMENTED', qualification='NOT_RUN',
              implementation='NativeAnimationProjection constructor and each NativeRenderProjection.update enter a synchronous private scope. Successfully parsed minimal scalar clock fields are shared by registered semantic clock key only for that world/Tick. Finally releases the scope on success/failure; nested calls restore the prior scope. All parts keep original full binding parsing and independent outputs; unscoped or changed world/Tick reads stay independent. No cross-frame cache, public observation, protocol, native simulation or Player change.',
              checks=dict(behavior=behavior_path, worker=worker_path, corruptReceipts=receipt_path, immutable=immutable_path,
                          guard=guard_path, typecheck='PASS', lint='PASS'), parity=detail,
              ordinary=dict(gate=ordinary_path, raw=str(raw_path), status=raw['status'], progress=raw.get('progress'),
                            overload=raw.get('failedRuntime', {}).get('hostScheduleOverload'), commits=len(ledger['commits']),
                            ledger='COMPLETE', omitted=0, cleanup=raw.get('cleanupExit', raw.get('exit')), retirement=raw.get('retirement'),
                            measurement=raw.get('measurement')),
              limitations=['The450tick mixed workload saves43200independent clock observations, with128to32perTick and complete451frame/audio/UI equivalence. These counts are not CPU, sustained throughput, full-frame/input or memory qualification.',
                           'Original tests remain unchanged. The first new four-case run passed; its unbound-method test lint finding was annotated for explicit call(this) use, a distinct-two-clock check was added and all four cases rerun. Both source versions/results remain bound.',
                           'Current ordinary result is one workload/DPI/window. Full planned profiles and separate CPU/GPU/OS/physical input criteria remain pending. No Rust changes/build, installation or publication. Listening, elevated heap terminal and device deferrals remain pending.'], hashes=hashes)
plan_path = root / 'docs/development/ENGINE-PLAN.json'
plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
assert not any('animation-clock-sharing-progress-' in p for p in task['evidence'])
out = pathlib.Path(tempfile.mkdtemp(prefix='animation-clock-sharing-progress-', dir=root / 'artifacts/engine-product/N08')) / 'result.json'
out.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
task['evidence'].append(out.relative_to(root).as_posix())
progress = raw.get('progress', {})
task['implementation']['completed'].append('动画时钟观察在一次同步投影作用域内按世界/Tick/语义时钟共享，只保留已校验标量，结束或错误立即释放，保留每材质完整解析和独立返回。真实32角色450Tick观察由每Tick128降至32，少43200次独立复制；451帧完整画面/音频/UI等价，1/4/8材质、不同钟/世界/Tick、嵌套、失败/恢复及真实Worker检查通过。普通窗口状态' + raw['status'] + '、提交' + str(len(ledger['commits'])) + '、绘制' + str(progress.get('frames', '见原始报告')) + '，账本零遗漏；未计完整性能验收。')
task['implementation']['remaining'][0] = '已共享一次同步投影内的同钟观察，保持全部原校验与数据隔离。依据最新普通窗口结果继续完成持续提交、完整帧/输入和CPU/GPU/OS呈现分界，必要时继续定位剩余原生/投影/发布成本；单个工作量下降或窗口不能代替全部负载/DPI与60Hz/16.7ms/100ms资格。'
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(result=str(out), boundFiles=len(hashes), ordinary=raw['status'], commits=len(ledger['commits'])), ensure_ascii=True))
