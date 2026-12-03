"""Record the actual deadline-wait fix without completing performance qualification."""
import hashlib
import json
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
hashes = {}


def bind(path, expected=None):
    p = (ROOT / path).resolve()
    h = hashlib.sha256(p.read_bytes()).hexdigest()
    assert expected is None or h == expected, str(p)
    hashes[str(p)] = h
    return h


def read(path):
    bind(path)
    return json.loads((ROOT / path).read_text(encoding='utf8'))


def gate(path, count):
    r = read(path)
    assert r['status'] == 'PASS' and len(r['cases']) == count
    assert r['failures'] == r['skips'] == r['changedInputs'] == []
    assert all(c['status'] == 'PASS' for c in r['cases'])
    for p, h in {**r['hashes'], **r.get('artifactHashes', {})}.items():
        bind(p, h)
    return r


window_path = 'artifacts/engine-functional/N08/studio-window-commit-clock/run-T3pvGS/result.json'
dispatch_path = 'artifacts/engine-functional/N08/schedule-dispatch-jitter/run-AdzbNp/result.json'
guard_path = 'artifacts/r10-architecture/P68-01/run-aDOdSl/result.json'
w = gate(window_path, 1)['cases'][0]['details']
d = gate(dispatch_path, 1)['cases'][0]['details']
gate(guard_path, 4)
raw, dispatch_raw = read(w['raw']), read(d['raw'])
assert w['qualification'] == d['qualification'] == 'NOT_RUN'
assert w['commits'] == 1359 and w['drawCallbacks'] == 1320 and len(w['negativeControls']) == 12
assert w['commitWindow']['ticks'] == [120, 720] and w['commitWindow']['intervals'] == 600
assert w['drawWindow']['callbacks'] == [121, 720] and w['drawWindow']['samples'] == 600
assert raw['sourcePreserved'] and raw['exit'] == dict(code=0, signal=None)
assert raw['retirement'] == dict(checked=13, alive=[])
assert raw['audioClosed'] == dict(starts=32, stops=32, contexts=[], liveCursors=0)
assert raw['runningGeometry']['dpi'] == 1 and raw['runningGeometry']['rows'] == 20
assert raw['runningGeometry']['audio']['liveCursors'] == 32
assert d['callbacks'] == 720 and len(dispatch_raw['rows']) == 720 and dispatch_raw['errors'] == []
assert dispatch_raw['retired'] == dict(alive=False)

targeted_path = 'artifacts/engine-product/N08/host-deadline-wait-bs60LZ/result.json'
targeted = read(targeted_path)
assert targeted['status'] == 'PASS' and targeted['changedInputs'] == [] and len(targeted['runs']) == 5
assert [len(r.get('cases', r.get('checks', []))) for r in targeted['runs']] == [15, 3, 0, 6, 7]
for r in targeted['runs']:
    assert r['status'] == 'PASS' and r['exit'] == 0
    bind(r['log'], r['logHash'])
    if r.get('receipt'):
        bind(r['receipt'], r['receiptHash'])
for p, h in {**targeted['hashes'], **targeted['binaries']}.items():
    bind(p, h)

build_paths = ['artifacts/engine-product/N08/studio-commit-clock-build-mzRtuC/result.json',
               'artifacts/engine-product/N08/player-commit-clock-build-2WWtsg/result.json']
for i, path in enumerate(build_paths):
    build = read(path)
    assert build['status'] == 'PASS' and build['changedInputs'] == []
    if i == 0:
        assert len(build['runs'][0]['cases']) == 20 and all(c['status'] == 'ok' for c in build['runs'][0]['cases'])
    else:
        assert build['runs'][0]['coverage'] == dict(passed=5, required=5, failedAndIgnoredZero=True)
    for r in build['runs']:
        assert r['status'] == 'PASS'; bind(r['log'], r['logHash'])
    for p, h in {**build['hashes'], **build['binaries']}.items():
        bind(p, h)

before_path = 'artifacts/engine-product/N08/host-deadline-before-8b5dcaij/result.json'
before = read(before_path)
bind(before['regression'], before['regressionHash'])
baseline = read(before['regression'])
assert baseline['status'] == 'PASS' and baseline['changedInputs'] == []
assert [len(r['cases']) for r in baseline['runs']] == before['caseCounts'] == [607, 570, 0]
assert len(baseline['ignored']) == before['ignored'] == 131
assert len(baseline['baselineCoverage']) == 261 and all(r['status'] == 'PASS' for r in baseline['baselineCoverage'])
bind(before['snapshot'], before['sourceHash'])
for p, h in before['logs'].items():
    bind(p, h)
changed_originals = []
for p, h in baseline['hashes'].items():
    if hashlib.sha256((ROOT / p).read_bytes()).hexdigest() != h:
        changed_originals.append(p)
assert changed_originals == ['crates/engine-runtime/src/bin/native-runtime/host_schedule_port.rs'], changed_originals
contract = 'docs/development/contracts/N08-HOST-DEADLINE-WAIT.json'
bind(contract, before['contractHash'])

failed_path = 'artifacts/engine-product/N08/host-deadline-wait-ZSuX8h/result.json'
failed = read(failed_path)
assert failed['status'] == 'FAIL' and failed['changedInputs'] == [] and len(failed['runs']) == 1
assert failed['runs'][0]['cases'] == [] and failed['runs'][0]['exit'] != 0
bind(failed['runs'][0]['log'], failed['runs'][0]['logHash'])
assert 'error[E0583]: file not found for module `wait`' in Path(failed['runs'][0]['log']).read_text(encoding='utf8')
for p, h in failed['hashes'].items():
    source = 'artifacts/engine-product/N08/host-deadline-wait-ZSuX8h/host_schedule_port-at-failure.rs' if p == changed_originals[0] else p
    bind(source, h)
old_progress_path = 'artifacts/engine-product/N08/studio-window-clock-progress-lnn3ldya/result.json'
old = read(old_progress_path)
old_window, old_dispatch = old['windowMeasurement'], old['dispatchMeasurement']
for path in [old['window'], old['dispatch']]:
    bind(path, old['hashes'][str((ROOT / path).resolve())])
assert w['commitWindow']['gapP95Ms'] < old_window['commitWindow']['gapP95Ms']
assert d['gapP95Ms'] < old_dispatch['gapP95Ms'] and d['over25ms'] == 0
bind(__file__)
out = Path(tempfile.mkdtemp(prefix='host-deadline-progress-', dir=ROOT / 'artifacts/engine-product/N08')) / 'result.json'
result = dict(identity='n08-host-deadline-progress/1', status='NATIVE_DEADLINE_WAIT_FIXED_AND_ORDINARY_WINDOW_REMEASURED',
              qualification='NOT_RUN', before=before_path, targeted=targeted_path, builds=build_paths, guard=guard_path,
              window=window_path, dispatch=dispatch_path, preservedCompileFailure=failed_path, precedingProgress=old_progress_path,
              comparison=dict(beforeWindow=old_window, afterWindow=w, beforeDispatch=old_dispatch, afterDispatch=d),
              visualReview=dict(screenshot=w['screenshot'], status='INSPECTED', observation='Approved shell retained; all20 neutral Chinese rows and the1280x720 game surface fit the real window; paused Tick1359. This inspection is not frame qualification.'),
              hashes=hashes, limitations=[
                  'Only the Windows native process deadline waiter changed; no pure scheduling constant, public protocol, world, renderer or fixture change. Blocking deadline sleep requests are capped at one existing period; OS scheduling can still delay control responses.',
                  'Before-edit full Rust regression has607 engine and570 Player records,131 original ignored cases retained,261 original library identities covered. Post-edit verification is targeted:15 binary tests including5 new wait boundaries,3 pure scheduler tests,6 original adapter checks,7 original protocol checks,20 session tests,5 Player ledger tests and4 architecture cases. No post-edit full-suite claim.',
                  'Current Release immediate-completion dispatch has P95 17.082ms versus30.5935ms before, with0 versus48 gaps above25ms. Actual ordinary Studio commit P9517.2708ms versus30.5294ms; draw-start cadence P9516.90ms versus33.30ms. These bounded measurements support the fix on this host, not a universal timing guarantee.',
                  'All12 existing window negative controls pass;32 real voices start/stop,13 observed PID/birth identities retire normally, source fixture preserved. Sound is not listened to. Pixel reuse callbacks do not measure complete UI raster/GPU/compositor/OS presentation or physical input latency.',
                  'N08-02 sustained applicable profiles and full-frame/input qualification remain NOT_RUN. N08-01 memory failure/Windows heap privilege restriction and N06 user-deferred listening remain. No acceptance item completed; no install/publication.'
              ])
out.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
plan_path = ROOT / 'docs/development/ENGINE-PLAN.json'
plan = json.loads(plan_path.read_text(encoding='utf8'))
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
task['evidence'] = list(dict.fromkeys(task['evidence'] + [out.relative_to(ROOT).as_posix()]))
impl = task['implementation']; impl['status'] = result['status']
impl['completed'].append('修复Windows原生端口的期限等待路径，保留纯调度核心、单飞、积压、失败与协议规则。修改前完整Rust基线通过且保留131个忽略项；修改后15项端口、3项核心、原6组适配器/7组协议、20项会话及5项Player账本检查通过。相同派发窗口P95从30.5935ms降至17.082ms，实际普通Studio窗口提交间隔P95从30.5294ms降至17.2708ms，绘制回调启动间隔P95从33.30ms降至16.90ms；12类异常控制和13个进程退出身份核验通过。未据此完成持续档案、完整帧或输入验收。')
impl['remaining'] = [
    '将已修复普通入口扩展到当前参考硬件的适用负载/DPI与持续60Hz档案，验证逐提交间隔、输入/暂停响应、资源与内存限制；保留所有数值失败和未测量项。',
    '完成完整UI光栅/GPU/合成呈现及输入到可见资格；短窗口吞吐、CPU回调和GPU单通道不能替代整帧或实际显示测量。',
    'N08-01内存失败与Windows堆特权限制、N06用户暂缓听音仍保留；本次未完成N08-02验收项。'
]
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(result=str(out), status=result['status']), ensure_ascii=True))
