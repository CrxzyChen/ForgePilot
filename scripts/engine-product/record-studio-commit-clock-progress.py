"""Bind actual clock delivery and measured jitter without claiming frame acceptance."""
import hashlib
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
hashes = {}


def read(path):
    p = (ROOT/path).resolve(); hashes[str(p)] = sha(p)
    return json.loads(p.read_text(encoding='utf8'))


def gate(path, count):
    r = read(path)
    assert r['status'] == 'PASS' and len(r['cases']) == count
    assert r['failures'] == r['skips'] == r['changedInputs'] == []
    assert all(c['status'] == 'PASS' for c in r['cases'])
    for p, h in {**r['hashes'], **r['artifactHashes']}.items():
        assert sha(ROOT/p) == h, p
        hashes[str((ROOT/p).resolve())] = h
    return r


controls_path = 'artifacts/engine-functional/N08/studio-commit-clock-controls/run-6vLmVm/result.json'
legacy_path = 'artifacts/engine-functional/R18/studio-commit-ledger-controls/run-sXnDNy/result.json'
workers_path = 'artifacts/engine-functional/N08/studio-commit-clock-workers/run-JzbDw0/result.json'
continuous_path = 'artifacts/engine-functional/N08/studio-commit-clock-continuous/run-teRrnu/result.json'
controls, legacy, workers, continuous = [gate(p, n) for p, n in [(controls_path, 4), (legacy_path, 13), (workers_path, 7), (continuous_path, 3)]]
assert len(controls['cases'][1]['details']['rejected']) == 14
capacity = controls['cases'][2]['details']
assert capacity['capacity'] == 43200 and capacity['omitted'] == 8
build_path = 'artifacts/engine-product/N08/studio-commit-clock-build-dMQDug/result.json'
build = read(build_path)
assert build['status'] == 'PASS' and build['changedInputs'] == [] and len(build['runs']) == 3
assert len(build['runs'][0]['cases']) == 20 and all(c['status'] == 'ok' for c in build['runs'][0]['cases'])
for run in build['runs']:
    assert run['status'] == 'PASS' and sha(run['log']) == run['logHash']
for p, h in {**build['hashes'], **build['binaries']}.items():
    assert sha(ROOT/p) == h, p
rows = []
for case in continuous['cases']:
    d = case['details']; raw = read(d['raw'])
    assert d['status'] == 'MEASURED' and d['qualification'] == 'NOT_RUN'
    assert d['commits'] == 1320 and d['fixedWindow']['firstTick'] == 120 and d['fixedWindow']['lastTick'] == 720
    assert d['fixedWindow']['intervals'] == 600 and len(d['segments']) == 5
    assert raw['beforeStop']['status'] == 'running' and raw['beforeStop']['diagnostics'] == []
    assert raw['finalSummary']['status'] == 'stopped' and raw['retirement'] == dict(checked=2, alive=[])
    assert raw['overflow'] is False and len(raw['finals']) == 1
    assert len([n for n in raw['openedUi']['nodes'] if n['id'].startswith('row-')]) == 200
    assert len(raw['beforeStop']['nativeAudioSnapshot']['payload']['voices']) == 32
    rows.append(dict(repetition=d['repetition'], commits=d['commits'], fixedWindow=d['fixedWindow'], simulationP95Ms=d['simulationP95Ms'],
                     serializedClockBytes=d['serializedClockBytes'], uiDeliveries=d['uiDeliveries'], retirement=raw['retirement'], raw=d['raw']))
before_path = 'artifacts/engine-product/N08/studio-commit-clock-before-557lv7km/result.json'
before = read(before_path)
assert before['status'] == 'MISSING_COMPLETION_CLOCK_CONFIRMED' and sha(before['raw']) == before['rawSha256']
hashes[before['raw']] = before['rawSha256']
for source in before['sources']:
    assert sha(source['snapshot']) == source['sha256']; hashes[source['snapshot']] = source['sha256']
first_build_path = 'artifacts/engine-product/N08/studio-commit-clock-build-ihmyZj/result.json'
first = read(first_build_path)
assert first['status'] == 'FAIL' and len(first['changedInputs']) == 2 and all(r['status'] == 'PASS' for r in first['runs'])
for original, snapshot in [
    ('studio/runtime-host/native-commit-clock.ts', 'artifacts/engine-product/N08/studio-commit-clock-before-557lv7km/native-commit-clock-before-target-fix.ts'),
    (str(ROOT/'scripts/engine-product/build-studio-commit-clock.mjs'), 'artifacts/engine-product/N08/studio-commit-clock-build-ihmyZj/build-at-start.mjs'),
]:
    assert sha(ROOT/snapshot) == first['hashes'][original]; hashes[str(ROOT/snapshot)] = sha(ROOT/snapshot)
hashes[str(Path(__file__).resolve())] = sha(__file__)
out = Path(tempfile.mkdtemp(prefix='studio-commit-clock-progress-', dir=ROOT/'artifacts/engine-product/N08'))/'result.json'
result = dict(identity='studio-commit-clock-progress/1', status='STUDIO_NATIVE_AND_CONTROL_CLOCK_MEASURED', qualification='NOT_RUN',
              build=build_path, controls=controls_path, originalControls=legacy_path, workers=workers_path, continuous=continuous_path,
              originalInputChangeFailure=first_build_path, before=before_path, rows=rows, capacity=capacity, hashes=hashes,
              limitations=[
                  'Native completion clock is transported through real workers and actual ordinary NativeStudioRuntime continuous scheduler. Twenty native tests, original thirteen collector controls, seven worker cases and fourteen clock corruption controls pass.',
                  'Three neutral mixed runs retained 200 list descriptors and 32 authoritative voice states. UI publication callback counts are observed, but clipped visible rows, raster/GPU work, Electron composition, device sound and physical input are not measured by this control-layer harness.',
                  'Fixed-window throughput is measured only. Commit gap P95 around 30.5-30.7ms is retained; average near 60Hz does not qualify presentation cadence or full-frame time. Actual Studio-window collection is the next required evidence.',
                  'Two owned execution/layout PID-birth identities per run were recorded while paused and verified retired. The later-started scheduler process has no separate OS identity sample here; stop completion is not relabeled as that independent observation.',
                  'Initial build receipt remains FAIL due to input edits during build; final current-source receipt passes. Initial TypeScript BigInt-literal target errors were corrected using BigInt constructors.',
                  'N08-01 memory failure and Windows heap privilege gate, N06 listening deferral, full sustained profile and other device qualifications remain. No acceptance item is completed.'
              ])
out.write_text(json.dumps(result, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
plan_path = ROOT/'docs/development/ENGINE-PLAN.json'
plan = json.loads(plan_path.read_text(encoding='utf8'))
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
task['evidence'] = list(dict.fromkeys(task['evidence']+[out.relative_to(ROOT).as_posix()]))
impl = task['implementation']; impl['status'] = 'PLAYER_AND_STUDIO_CONTROL_CLOCK_MEASURED'
impl['completed'].append('Studio原生会话新增按需、跨请求单调完成时刻，经真实Worker传入独立有界时钟账本；20项原生会话测试、原13项账本控制、7项真实Worker场景及14类时钟异常检查通过。普通控制器三组各1320提交，固定600间隔吞吐约59.978–60.038 Tick/s；提交间隔P95约30.52–30.73ms，未记为实际窗口或完整帧通过。')
impl['remaining'] = [
    '将当前Studio时钟采集接入真实普通Electron窗口，保留原中立负载、实际绘制/呈现边界和进程身份；分析约30ms提交间隔尾部抖动，完成适用档案持续60Hz资格。',
    '继续其他适用DPI、完整GPU/合成呈现和输入到可见资格；短窗口提交速率、CPU回调、GPU通道与实际可见帧分别判定。',
    '本次不完成N08-02验收项。N08-01内存失败、Windows堆特权限制和N06听音暂缓仍保留。'
]
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
print(json.dumps(dict(result=str(out), status=result['status'], rows=rows), ensure_ascii=False))
