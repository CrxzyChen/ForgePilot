"""Bind Windows stream ownership, original behavior, negative controls and failure."""
import hashlib
import json
import pathlib
import tempfile

root = pathlib.Path.cwd()
read = lambda p: json.loads(pathlib.Path(p).read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
key = lambda p: str(pathlib.Path(p).resolve()).lower()
hashes, archived = {}, {}


def include(p):
    hashes[str(p)] = sha(p)


for name in ['worker-stdio-before-1l120tuh', 'worker-stdio-first-6_y25bgo',
             'worker-stdio-test-lint-before-_hqal1q8', 'worker-stdio-proof-before-73_6_lf2']:
    p = root / 'artifacts/engine-product/N08' / name / 'result.json'
    include(p)
    for row in read(p)['sources']:
        assert sha(row['snapshot']) == row['sha256']
        archived[key(row['source']), row['sha256']] = row['snapshot']
        include(row['snapshot'])


def bind(mapping):
    for p, h in mapping.items():
        if sha(p) == h:
            include(p)
        else:
            snapshot = archived.get((key(p), h))
            assert snapshot, p
            assert sha(snapshot) == h
            include(snapshot)


def gate(path, count, status='PASS'):
    g = read(path)
    assert g['status'] == status and len(g['cases']) == count
    assert g['skips'] == g['changedInputs'] == []
    assert len(g['failures']) == sum(c['status'] == 'FAIL' for c in g['cases'])
    if status == 'PASS':
        assert g['failures'] == []
    bind(g['hashes'])
    bind(g.get('artifactHashes', {}))
    include(path)
    return g


def functional(path, count):
    return gate('artifacts/engine-functional/' + path + '/result.json', count)


prototype = functional('N08/native-worker-stdio-prototype/run-PTOLCN', 1)
assert prototype['cases'][0]['details']['mainStreamCallbacks'] == 0
for path, count in [
    ('N08/worker-stdio/run-52FhTU', 5), ('N08/worker-stdio/run-7z0ilR', 5),
    ('N08/worker-stdio/run-BNrEtF', 5), ('N08/worker-stdio-receipts/run-ua6NZ3', 6),
    ('N08/advance-controller-delivery/run-87YyJq', 3), ('R16/deferred-native-start/run-yIN9SY', 4),
]:
    functional(path, count)
behavior_path = 'artifacts/engine-functional/N08/worker-stdio/run-gZnX8c/result.json'
behavior = gate(behavior_path, 5)
blocked = behavior['cases'][4]['details']
assert blocked['waitResult'] == 'ok' and blocked['replyObservedWhileMainBlocked']
assert blocked['responses'] == 2 and blocked['rawStreamMessagesToMain'] == 0 and blocked['childRetired']
assert behavior['cases'][0]['details']['coldChildStarts'] == 0
assert behavior['cases'][0]['details']['cancelledStarts'] == 8
assert behavior['cases'][1]['details']['invalidDescriptors'] == 5
assert behavior['cases'][2]['details']['allReplyBytesBeforeClose']
receipt_path = 'artifacts/engine-functional/N08/worker-stdio-receipts/run-I2RyFN/result.json'
receipt = gate(receipt_path, 6)
assert all(c['details']['rejected'] and c['details']['actualChildRetired'] and
           c['details']['residency'] == dict(worker=0, native=0, requests=0) for c in receipt['cases'])
delivery_path = 'artifacts/engine-functional/N08/advance-controller-delivery/run-SNcXQf/result.json'
delivery = gate(delivery_path, 3)
d = delivery['cases'][0]['details']
assert d['ticks'] == 64 and d['actors'] == 32
assert d['completePresentationEqualityEveryTick'] and d['completePhysicsSaveEqual']
host_arch_path = 'artifacts/r10-architecture/P66-01/run-8uTTh3/result.json'
gate(host_arch_path, 4)
gate('artifacts/r10-architecture/P68-01/run-kDjxD7/result.json', 4)
guard_path = 'artifacts/r10-architecture/P68-01/run-5BIUIx/result.json'
gate(guard_path, 4)

originals = []
for path in ['artifacts/r10-native-session-host-v1/run-C6cP92/result.json',
             'artifacts/r10-native-session-host-v1/run-LG2qaX/result.json']:
    g = read(path)
    assert g['correctness'] == 'PASS' and len(g['runs']) == 3
    assert all(r['tick'] == 32 and r['pid'] > 0 for r in g['runs'])
    assert g['workerCrash'] == dict(childExited=True, pendingRejected=True, residency=dict(worker=0, native=0, requests=0))
    assert g['closeMs'] < 1000
    bind(g['hashes'])
    include(path)
    originals.append(dict(path=path, runs=3, closeMs=g['closeMs'], workerCrash=g['workerCrash']))
for path in ['artifacts/r10-native-pipe-transfer-v1/run-EmyfZ5/result.json',
             'artifacts/r10-native-pipe-transfer-v1/run-63n7Og/result.json']:
    g = read(path)
    assert g['status'] == 'PASS' and g['hashesVerified']
    assert g['work']['pipeCopiedBytes'] == 0 and g['work']['pipeDirectBytes'] > 0
    assert g['work']['pipeDirectBytes'] == g['work']['pipeBytes']
    bind(g['hashes'])
    include(path)
    originals.append(dict(path=path, records=len(g['records']), work=g['work']))

ordinary_path = 'artifacts/engine-functional/N08/studio-engine-profile-window/run-IL2YlH/result.json'
ordinary = gate(ordinary_path, 1, 'FAIL')
raw_paths = [p for p in ordinary['artifactHashes'] if pathlib.Path(p).name == 'result.json'
             and pathlib.Path(p).parent.name.startswith('capture-')]
assert len(raw_paths) == 1
raw_path = pathlib.Path(raw_paths[0])
raw = read(raw_path)
ledger = read(raw_path.parent / 'ledger.json')['report']
assert raw['progress'] == dict(status='COLLECTING', frames=163, nativeTick=209, runtimeStatus='paused')
assert raw['failedRuntime']['hostScheduleOverload'] == dict(version='engine-host-schedule/1', initialDebtNs=100035164, tick=209)
assert raw['cleanupExit'] == dict(code=0, signal=None) and not raw.get('forcedCleanup')
assert ledger['status'] == ledger['completionClock']['status'] == 'COMPLETE'
assert ledger['omitted'] == ledger['completionClock']['omitted'] == 0 and len(ledger['commits']) == 209

for name in ['typecheck', 'lint', 'host', 'pipe', 'deferred', 'behavior', 'host-architecture', 'guard', 'delivery',
             'behavior-second', 'ordinary-prepare', 'behavior-final', 'receipts', 'host-final', 'pipe-final',
             'delivery-final', 'guard-final', 'typecheck-final', 'lint-final', 'behavior-checked',
             'receipts-checked', 'lint-checked', 'ordinary', 'behavior-blocked', 'proof-lint']:
    include(root / ('artifacts/engine-product/N08/worker-stdio-' + name + '.log'))
for name in ['typecheck-final', 'lint-checked', 'proof-lint']:
    assert not (root / ('artifacts/engine-product/N08/worker-stdio-' + name + '.log')).read_text(encoding='utf8').strip()
for p in [__file__, 'docs/development/contracts/N08-WORKER-STDIO.json', 'docs/ENGINE-FRAMEWORK-WORKFLOW.md',
          'artifacts/engine-product/N08/native-worker-stdio-prototype.log',
          'artifacts/engine-product/N08/early-candidate-progress-x6fck1uv/result.json']:
    include(p)
record = dict(
    identity='n08-worker-stdio-progress/1', status='WINDOWS_ORDINARY_WORKER_STREAMS_IMPLEMENTED', qualification='NOT_RUN',
    implementation='Windows ordinary sessions create private Worker pipe endpoints only for the first admitted native request. Parent validates descriptors and passes temporary fd handles into unchanged native stdio, then retains only the real ChildProcess ownership. Raw requests/stdout/stderr stay in Worker; no additional Worker/native process or Rust/SDK/wire format. Local stream/server retirement precedes transport close; parent handles crashes/cancel/timeout with existing process handle. Non-Windows retains its existing bridge.',
    checks=dict(behavior=behavior_path, malformedReceipts=receipt_path, completeWorkerStateAndPhysics=delivery_path,
                hostArchitecture=host_arch_path, architectureGuard=guard_path, originals=originals,
                typecheck='PASS', lint='PASS'),
    blockedMain=blocked,
    ordinary=dict(gate=ordinary_path, raw=str(raw_path), status=raw['status'], progress=raw['progress'],
                  overload=raw['failedRuntime']['hostScheduleOverload'], commits=209, ledger='COMPLETE', omitted=0,
                  cleanupExit=raw['cleanupExit'], retirement=raw.get('retirement')),
    limitations=[
        'The current ordinary4200-draw window failed after209commits/163draws with100.035164ms debt. Cleanup exited0 and both ledgers are complete; final13PID/12corruption qualification was not reached. No sustained performance/whole-frame/input or memory win is claimed.',
        'Direct pipe work counters now measure local exclusive-buffer handoff/copies, not cross-thread byte transfers. Scalar cumulative counters in existing replies are validated for shape, monotonic safe values and conservation.',
        'The initial blocked-main test could return Atomics.wait not-equal because the reply arrived before waiting. Its source/results are retained as weaker evidence. Final test delays the Worker request and requires an actual ok wakeup, observed after23.3523ms with no raw stream message to main.',
        'Initial new fixture drain check closed its fake peer before the first request write and aborted on EPIPE; raw log retained. It now consumes the request before sending the final reply and notifying host exit. Original assertions remain unchanged.',
        'Two test-only lint findings were fixed and preserved. New internal receipt validation and duplex write-error routing were refined after the first passing behavior run; both source versions are archived.',
        'No native build, install or publication was performed. Existing native binary identities are bound. Actual listening, elevated heap terminal and explicit device deferrals remain pending.'
    ], hashes=hashes)
plan_path = root / 'docs/development/ENGINE-PLAN.json'
plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
assert not any('worker-stdio-progress-' in p for p in task['evidence'])
out = pathlib.Path(tempfile.mkdtemp(prefix='worker-stdio-progress-', dir=root / 'artifacts/engine-product/N08')) / 'result.json'
out.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('Windows普通原生会话的标准流改为直接连接会话Worker，父宿主继续持有真实子进程句柄并负责关闭；首次准入才建管道，不增加Worker/进程。原完整RPC/存档/队列/崩溃清理和管道检查、32角色64Tick完整画面/音频/UI/物理保存对照通过；新增5项生命周期/主线程阻塞唤醒及6项损坏回执拒绝通过。初版测试竞态、EPIPE夹具和lint失败保留。当前1198对象普通窗口在Tick209/163绘制因100.035164ms积压失败，账本零遗漏且正常清理，未计性能验收。')
task['implementation']['remaining'][0] = '原生请求/输出逐块经主线程转发已从Windows普通路径移除，但Tick209仍积压。继续定位主线程仍参与的Tick准入/提交回执/呈现发布与CPU成本，依据当前链路实测推进真正隔离的顺序调度，不能把局部阻塞实验或取消流转发视为持续吞吐通过；保持完整状态、输入/存档/关闭语义与60Hz/100ms及全部负载、DPI、整帧和输入资格。'
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(result=str(out), boundFiles=len(hashes), ordinary='FAIL', mainBlockedMs=blocked['mainBlockedMs']), ensure_ascii=True))
