"""Bind actual Studio window clocks and controlled dispatch diagnosis, not qualification."""
import hashlib
import json
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
hashes = {}


def bind(path):
    p = (ROOT / path).resolve()
    h = hashlib.sha256(p.read_bytes()).hexdigest()
    hashes[str(p)] = h
    return h


def read(path):
    bind(path)
    return json.loads((ROOT / path).read_text(encoding='utf8'))


def gate(path, status='PASS', substitutions=None):
    r = read(path)
    assert r['status'] == status and len(r['cases']) == 1
    assert r['skips'] == r['changedInputs'] == []
    assert len(r['failures']) == (0 if status == 'PASS' else 1)
    assert r['cases'][0]['status'] == status
    for p, h in {**r['hashes'], **r['artifactHashes']}.items():
        replacement = (substitutions or {}).get(str(Path(p).resolve()), p)
        assert bind(replacement) == h, (p, replacement)
    return r


window_path = 'artifacts/engine-functional/N08/studio-window-commit-clock/run-e29gzL/result.json'
dispatch_path = 'artifacts/engine-functional/N08/schedule-dispatch-jitter/run-VrS7Gh/result.json'
window, dispatch = gate(window_path), gate(dispatch_path)
w, d = window['cases'][0]['details'], dispatch['cases'][0]['details']
raw, dispatch_raw = read(w['raw']), read(d['raw'])
assert w['commits'] == 1599 and w['drawCallbacks'] == 1320
assert len(w['negativeControls']) == 12 and len(set(w['negativeControls'])) == 12
assert w['commitWindow']['ticks'] == [120, 720] and w['commitWindow']['intervals'] == 600
assert raw['sourcePreserved'] is True and raw['exit'] == dict(code=0, signal=None)
assert raw['retirement'] == dict(checked=13, alive=[])
assert raw['audioClosed'] == dict(starts=32, stops=32, contexts=[], liveCursors=0)
for name in ['beforeGeometry', 'runningGeometry']:
    g = raw[name]
    assert g['dpi'] == 1 and g['rows'] == 20 and g['cornerVisible']
    assert g['viewport']['width'] == 1280 and g['viewport']['height'] == 720
    assert g['background'] == dict(renderer='canvas2d', backing=[1, 1])
    assert len(g['paints']) == 22
assert raw['runningGeometry']['audio']['liveCursors'] == 32
owners = raw['runningProcesses']['nativeIdentities']
assert len(owners) == 2 and sum('--host-schedule' in o['args'] for o in owners) == 1
assert d['callbacks'] == 720 and d['fixedWindow'] == [120, 720]
assert len(dispatch_raw['rows']) == 720 and dispatch_raw['errors'] == []
assert dispatch_raw['retired'] == dict(alive=False)

first_window = 'artifacts/engine-functional/N08/studio-window-commit-clock/run-ySaTLV/result.json'
old_base = 'artifacts/engine-product/N08/studio-window-clock-prepared-4e4KMM/'
substitutions = {str((ROOT / ('scripts/engine-product/' + name)).resolve()): old_base + 'before-surface-fix-' + name
                 for name in ['prepare-studio-window-clock.mjs', 'check-studio-window-clock.mjs']}
gate(first_window, 'FAIL', substitutions)
failed_window_raw = read(old_base + 'capture-YEmTsu/result.json')
assert failed_window_raw['beforeGeometry']['backing'] == [1, 1]
assert failed_window_raw['cleanupExit'] == dict(code=0, signal=None)
first_dispatch = 'artifacts/engine-functional/N08/schedule-dispatch-jitter/run-yBjUpt/result.json'
gate(first_dispatch, 'FAIL', {str((ROOT / 'scripts/engine-product/check-schedule-dispatch-jitter.mjs').resolve()):
                            'artifacts/engine-product/N08/schedule-dispatch-jitter-5GtgGH/check-at-failure.mjs'})
failed_dispatch_raw = read('artifacts/engine-product/N08/schedule-dispatch-jitter-5GtgGH/raw.json')
assert len(failed_dispatch_raw['rows']) == 1 and failed_dispatch_raw['errors'] == ['OVERLOAD:109316133']
assert failed_dispatch_raw['retired'] == dict(alive=False)
bind(__file__)
out = Path(tempfile.mkdtemp(prefix='studio-window-clock-progress-', dir=ROOT / 'artifacts/engine-product/N08')) / 'result.json'
result = dict(identity='studio-window-clock-progress/1', status='ACTUAL_STUDIO_WINDOW_CLOCK_AND_DISPATCH_MEASURED',
              qualification='NOT_RUN', window=window_path, dispatch=dispatch_path,
              preservedFailures=[first_window, first_dispatch], windowMeasurement=w, dispatchMeasurement=d,
              hashes=hashes, limitations=[
                  'Ordinary isolated current Electron window, actual DPI1 and 1280x720 game viewport, 20 visible rows from unchanged 200-row fixture, 32 real audio voices, normal exit and 13 owned PID/birth retirements observed.',
                  'The neutral scene has no visible world drawables: existing Canvas2D uniform background uses 1x1 backing while 22 separate UI canvases retain real raster dimensions. Initial WebGL-only backing assertion failure is preserved; collector corrected under a separate frozen amendment without changing product or load.',
                  '1599 native commits and 1320 draw callbacks captured. Fixed 600-interval throughput near 60 does not qualify cadence. Commit P95 30.5294ms and callback-start P95 33.30ms remain measured issues. Callback CPU cost is not complete UI raster/GPU/compositor/presentation time.',
                  'Unchanged native port with immediate controlled completion reproduces P95 30.5935ms without game/VM/UI/GPU/audio. This narrows investigation to native wait/IPC/adapter/OS dispatch, not proof of one exact cause. Initial synchronous identity observer caused one-callback overload; corrected async observer retains all thresholds and failed evidence.',
                  'N06 listening remains explicitly deferred by user. N08-01 memory failure and Windows heap privilege gate remain; sustained profile, full-frame and input-to-visible qualifications remain NOT_RUN. No task acceptance is completed.'
              ])
out.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
plan_path = ROOT / 'docs/development/ENGINE-PLAN.json'
plan = json.loads(plan_path.read_text(encoding='utf8'))
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
task['evidence'] = list(dict.fromkeys(task['evidence'] + [out.relative_to(ROOT).as_posix()]))
impl = task['implementation']
impl['status'] = result['status']
impl['completed'].append('真实普通Electron窗口完成1599次原生提交及1320次绘制回调采集；DPI1、1280×720视口、20可见行、32音频实例和13个进程退出身份均核验。固定600间隔吞吐60.0165 Tick/s，提交间隔P95为30.5294ms，回调启动间隔P95为33.30ms；12类负向控制通过。无游戏的原生派发诊断复现30.5935ms尾部间隔，继续定位等待/通信路径；两次采集器失败及修正证据保留。')
impl['remaining'] = [
    '根据实际窗口与无游戏派发证据，定位并修复原生等待/IPC/适配器的约30ms尾部间隔，保持积压、单飞、暂停与失败规则；完成普通入口复验与持续60Hz资格。',
    '继续其他适用DPI、完整GPU/合成呈现和输入到可见资格；短窗口提交速率、CPU回调、GPU通道与实际可见帧分别判定。',
    '本次不完成N08-02验收项；N08-01内存失败、Windows堆特权限制和N06用户暂缓听音仍保留。'
]
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(result=str(out), status=result['status']), ensure_ascii=True))
