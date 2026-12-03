"""Bind current private field delivery, diagnostic samples and ordinary failure."""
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


def archive(source, snapshot):
    archived[key(source), sha(snapshot)] = str(snapshot)
    include(snapshot)


for name in ['worker-render-fields-before-qr3c8mzt', 'worker-render-fields-first-bwak40re']:
    p = root / 'artifacts/engine-product/N08' / name / 'result.json'
    include(p)
    for row in read(p)['sources']:
        assert sha(row['snapshot']) == row['sha256']
        archive(row['source'], row['snapshot'])
for source, snapshot in [
    ('check-worker-render-fields.mjs', 'worker-render-fields-check-TZIkSG/check-first.mjs'),
    ('check-worker-render-fields.mjs', 'worker-render-fields-check-ETowqk/check-second.mjs'),
    ('check-worker-render-field-receipts.mjs', 'worker-render-field-receipts-JBuRDx/check-first.mjs'),
    ('inspect-worker-render-fields.mjs', 'worker-render-fields-inspection-4ObgZl/inspect-first.mjs'),
]:
    archive(root / 'scripts/engine-product' / source, root / 'artifacts/engine-product/N08' / snapshot)


def bind(mapping):
    for p, h in mapping.items():
        if sha(p) == h:
            include(p)
        else:
            snapshot = archived.get((key(p), h))
            assert snapshot, p
            assert sha(snapshot) == h
            include(snapshot)


def gate(path, count, status='PASS', failures=0):
    g = read(path)
    assert g['status'] == status and len(g['cases']) == count
    assert g['skips'] == g['changedInputs'] == []
    assert len(g['failures']) == failures == sum(c['status'] == 'FAIL' for c in g['cases'])
    assert sum(c['status'] == 'PASS' for c in g['cases']) == count - failures
    bind(g['hashes'])
    bind(g.get('artifactHashes', {}))
    include(path)
    return g


profile_path = 'artifacts/engine-functional/N08/studio-engine-profile-main-cpu/run-Sh59Oq/result.json'
gate(profile_path, 1)
profile_raw = 'artifacts/engine-product/N08/studio-engine-profile-prepared-OumiAu/capture-veXgos/result.json'
profile = read(profile_raw)
assert profile['status'] == 'PASS' and profile['retirement'] == dict(checked=13, alive=[])
assert profile['exit'] == dict(code=0, signal=None)
assert profile['ledger']['report']['status'] == profile['ledger']['report']['completionClock']['status'] == 'COMPLETE'
assert profile['ledger']['report']['omitted'] == profile['ledger']['report']['completionClock']['omitted'] == 0
assert len(profile['ledger']['report']['commits']) == 929
analysis_path = str(pathlib.Path(profile_raw).parent / 'worker-stdio-main-cpu-analysis.json')
analysis = read(analysis_path)
bind(analysis['bindings'])
include(analysis_path)
assert analysis['samples'] == 10748

behavior_path = 'artifacts/engine-functional/N08/worker-render-fields/run-2YXtWt/result.json'
behavior = gate(behavior_path, 3)
detail = behavior['cases'][0]['details']
assert detail['ticks'] == 136 and detail['actors'] == 32 and detail['fullFramesEqual'] == 137
assert detail['buffersTransferredAndDetached'] == 137 and detail['immutableObjectReuses'] == 6157
assert detail['recurringFullBytes'] == 2263671 and detail['recurringWireBytes'] == 1953891
assert behavior['cases'][2]['details']['mutations'] == behavior['cases'][2]['details']['replaysRejected'] == 16
gate('artifacts/engine-functional/N08/worker-render-fields/run-DzZnOa/result.json', 3)
failed_behavior = gate('artifacts/engine-functional/N08/worker-render-fields/run-wYfRbg/result.json', 3, 'FAIL', 2)
assert 'FIELDS_WORKER_TIMEOUT' in failed_behavior['cases'][0]['error']
assert 'undefined' in failed_behavior['cases'][1]['error']

receipt_path = 'artifacts/engine-functional/N08/worker-render-field-receipts/run-Aro0TU/result.json'
receipt = gate(receipt_path, 3)
assert [c['details']['rejectedAtTick'] for c in receipt['cases']] == [1, 91, 122]
assert all(c['details']['noContinuation'] and c['details']['actualChildRetired'] and
           c['details']['residency'] == dict(worker=0, native=0, requests=0) for c in receipt['cases'])
gate('artifacts/engine-functional/N08/worker-render-field-receipts/run-VMRETX/result.json', 3, 'FAIL', 1)

originals = []
for path, count in [
    ('artifacts/engine-functional/N08/worker-controller-layout/run-TMT7m2/result.json', 4),
    ('artifacts/engine-functional/N08/advance-controller-delivery/run-lQp3Um/result.json', 3),
    ('artifacts/engine-functional/N08/transferred-scalar-charge/run-pyfcHn/result.json', 2),
    ('artifacts/r10-architecture/P68-01/run-PoxRgr/result.json', 4),
]:
    g = gate(path, count)
    originals.append(dict(path=path, cases=count))
    if 'scalar-charge' in path:
        assert g['cases'][0]['details']['ticks'] == 136
        assert g['cases'][0]['details']['exactBytesAndLogicalVisits']
        assert g['cases'][1]['details']['comparisons'] == 107
host_path = 'artifacts/r10-native-session-host-v1/run-jQZhey/result.json'
host = read(host_path)
assert host['correctness'] == 'PASS' and len(host['runs']) == 3
assert host['workerCrash'] == dict(childExited=True, pendingRejected=True, residency=dict(worker=0, native=0, requests=0))
assert host['closeMs'] < 1000
bind(host['hashes'])
include(host_path)

ordinary_path = 'artifacts/engine-functional/N08/studio-engine-profile-window/run-6Z5B6e/result.json'
gate(ordinary_path, 1, 'FAIL', 1)
raw_path = 'artifacts/engine-product/N08/studio-engine-profile-prepared-qDGbkW/capture-dbCFGI/result.json'
raw = read(raw_path)
assert raw['progress'] == dict(status='COLLECTING', frames=114, nativeTick=137, runtimeStatus='paused')
assert raw['failedRuntime']['hostScheduleOverload'] == dict(version='engine-host-schedule/1', initialDebtNs=100532288, tick=137)
assert raw['cleanupExit'] == dict(code=0, signal=None) and not raw.get('forcedCleanup')
ledger = read(pathlib.Path(raw_path).parent / 'ledger.json')['report']
assert ledger['status'] == ledger['completionClock']['status'] == 'COMPLETE'
assert ledger['omitted'] == ledger['completionClock']['omitted'] == 0 and len(ledger['commits']) == 137

for name in ['typecheck', 'typecheck-final', 'lint', 'lint-final', 'lint-checked', 'behavior', 'behavior-final',
             'behavior-checked', 'layout', 'host', 'delivery', 'guard', 'charge', 'receipts', 'receipts-final',
             'receipts-lint', 'ordinary-prepare', 'ordinary', 'inspection', 'inspection-136']:
    include(root / ('artifacts/engine-product/N08/worker-render-fields-' + name + '.log'))
for name in ['typecheck-final', 'lint-checked', 'receipts-lint']:
    assert not (root / ('artifacts/engine-product/N08/worker-render-fields-' + name + '.log')).read_text(encoding='utf8').strip()
for p in [__file__, 'docs/development/contracts/N08-WORKER-RENDER-FIELDS.json',
          'docs/development/contracts/N08-WORKER-STDIO-MAIN-CPU.json',
          'scripts/engine-product/inspect-worker-render-fields.mjs',
          'artifacts/engine-product/N08/worker-stdio-main-profile.log',
          'artifacts/engine-product/N08/worker-stdio-main-analysis.log',
          'artifacts/engine-product/N08/worker-render-fields-inspection-4ObgZl/result.json',
          'artifacts/engine-product/N08/worker-render-fields-inspection-Yqquak/result.json',
          'artifacts/engine-product/N08/worker-stdio-progress-pugshkqg/result.json']:
    include(p)

record = dict(
    identity='n08-worker-render-fields-progress/1', status='PRIVATE_WORKER_IMMUTABLE_FIELD_REUSE_IMPLEMENTED', qualification='NOT_RUN',
    implementation='Ordinary Worker replies wrap existing controller delivery with an ordered semantic-ID field delta. Receiver inherits only same-owner immediately prior immutable entry fields, then runs original numeric/controller/render admission before committing serial and payload. Sender retains current entries only; membership/null/dispose/reopen retire references. Main-to-renderer protocol, authoritative simulation, input/admission, scheduler and budgets are unchanged.',
    diagnostic=dict(gate=profile_path, analysis=analysis_path, samples=analysis['samples'], sampledMs=analysis['sampledMs'],
                    topOwners=analysis['owners'][:6], commits=929, retirement=profile['retirement']),
    checks=dict(behavior=behavior_path, malformedRealWorkerReceipts=receipt_path, originals=originals, host=host_path,
                typecheck='PASS', lint='PASS'),
    reuse=detail,
    ordinary=dict(gate=ordinary_path, raw=raw_path, status='FAIL', progress=raw['progress'],
                  overload=raw['failedRuntime']['hostScheduleOverload'], commits=137, ledger='COMPLETE', omitted=0,
                  cleanupExit=raw['cleanupExit'], finalRetirement='NOT_REACHED'),
    limitations=[
        'The preceding1000us main V8 sample ran15.282295seconds with929commits and13PID retirement. Its70.0583%idle/6.6178%freeze-bridge/5.8656%charge/4.4677%port-owner sample weights are not exact CPU, unique cause or a performance pass; sampling and100ms scalar polling overhead remain.',
        'Initial16tick direct inspection had no drawable delta. Extending to136ticks identified material change at91 and128moving rows after120, avoiding a false conclusion from the earlier phase. These exploratory JSON inspections are not acceptance.',
        'The136tick real-Worker test admits137complete equivalent frames and detaches137numeric buffers.6157immutable object fields are reused. Tick122-136JSON-envelope proxy totals2263671to1953891bytes omit numeric ArrayBuffer contents and are not actual IPC-byte or CPU measurements.',
        'Current ordinary window failed atTick137/114draws with100.532288ms debt. Both ledgers have zero omissions and cleanup exits0; final13PID/12negative qualification is not reached. No sustained throughput, whole-frame, input latency or memory improvement is claimed.',
        'Initial new test bundled a compiler without explicit UI2 backend paths, causing startup failure masked by its cleanup timeout; the harness now supplies installed paths and retains the primary failure. Another new assertion wrongly expected an update for a row with no reusable fields. Initial failure gates/sources are retained.',
        'Initial TypeScript indexed-union/narrowing errors and two test lint findings are preserved. Real numeric corruption initially used the wrong expected error code; original numeric admission correctly returned NATIVE_CONTROLLER_WIRE_INVALID. The corrected assertion and failing source remain bound.',
        'No Rust change/build, install or publication. Actual listening, elevated heap terminal and device deferrals remain pending.'
    ], hashes=hashes)
plan_path = root / 'docs/development/ENGINE-PLAN.json'
plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
assert not any('worker-render-fields-progress-' in p for p in task['evidence'])
out = pathlib.Path(tempfile.mkdtemp(prefix='worker-render-fields-progress-', dir=root / 'artifacts/engine-product/N08')) / 'result.json'
out.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('新标准流路径主线程15秒诊断完成929提交、13PID退休，采样仍指向冻结/计费/发布成本。普通Worker已接入同所有者、同语义ID的不可变字段增量复用；真实32角色136Tick共137帧完整一致、137数值缓冲转移、6157次对象复用，16种损坏和重放原子拒绝，另3项实际坏回执均终止会话并清理原生进程。原布局、完整呈现/物理保存、136Tick计费边界及宿主检查通过。早期测试配置/断言和类型/lint失败保留。当前普通窗口Tick137/114绘制因100.532288ms积压失败，账本零遗漏、清理退出0，未计性能验收。')
task['implementation']['remaining'][0] = 'Windows标准流直连和Worker不可变字段复用已接入，但普通窗口仍在Tick137积压。继续实测Tick120动态转换后的冷/热发布成本、主线程完成确认和仿真等待，推进保持同步输入准入、暂停/存档/失败会话顺序的调度隔离；局部JSON大小或诊断短窗不等于持续吞吐。保留60Hz/100ms、全部负载、DPI、完整帧和输入资格。'
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(result=str(out), boundFiles=len(hashes), ordinary='FAIL', immutableObjectReuses=6157), ensure_ascii=True))
