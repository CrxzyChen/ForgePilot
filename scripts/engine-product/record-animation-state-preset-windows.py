"""Bind current ordinary preset windows; do not promote full-frame qualification."""
import collections
import datetime
import hashlib
import json
import pathlib
import sys
import tempfile

root = pathlib.Path.cwd()
base = root / 'artifacts/engine-product/N08'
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
    digest = memo[key]
    if expected is not None:
        assert digest == expected, (str(path), expected, digest)
    hashes[str(path)] = digest
    return path


def bound(path):
    result = read(bind(path))
    for group in ('hashes', 'sourceHashes', 'artifactHashes', 'projectHashes'):
        for source, digest in result.get(group, {}).items():
            bind(source, digest)
    return result


def stats(values):
    values = sorted(values)
    assert values
    return dict(samples=len(values), totalMs=sum(values), meanMs=sum(values) / len(values),
                p50Ms=values[(len(values) + 1) // 2 - 1],
                p95Ms=values[(len(values) * 95 + 99) // 100 - 1], maxMs=values[-1])


assert len(sys.argv) == 4, 'Expected mixed, 3d and 2d gate paths in that order'
contract_path = root / 'docs/development/contracts/N08-ANIMATION-STATE-PRESET-WINDOWS.json'
contract = bound(contract_path)
mixed_contract = bound(contract['priorContract'])
bind(contract['priorContract'], contract['priorSha256'])
for spec in (contract, mixed_contract):
    bind(spec['hardware'], spec['hardwareSha256'])
    bind(spec['priorCollector'], spec['priorCollectorSha256'])
bind(contract['collector'], contract['collectorSha256'])
bind(contract['mixedGate'], contract['mixedGateSha256'])
assert pathlib.Path(sys.argv[1]).resolve() == pathlib.Path(contract['mixedGate'])
prepared = dict(contract['prepared'])
prepared['mixed'] = dict(path=mixed_contract['prepared'], sha256=mixed_contract['preparedSha256'])
for item in prepared.values():
    bind(item['path'], item['sha256'])
    bound(item['path'])
correction_path = root / 'docs/development/contracts/N08-ANIMATION-STATE-TWOD-PROBE.json'
correction = bound(correction_path)
bind(correction['priorContract'], correction['priorSha256'])
bind(correction['collector'], correction['collectorSha256'])
bind(correction['priorCollector'], correction['priorCollectorSha256'])
bind(correction['failedGate'], correction['failedGateSha256'])
failed_gate = bound(correction['failedGate'])
assert failed_gate['status'] == 'FAIL' and len(failed_gate['cases']) == 1
assert failed_gate['cases'][0]['status'] == 'FAIL'
assert failed_gate['failures'] and not failed_gate['skips'] and not failed_gate['changedInputs']
failed_raw_path = base / 'studio-engine-profile-prepared-MeVx7V/capture-ZjPoTK/result.json'
failed_raw = bound(failed_raw_path)
assert failed_raw['status'] == 'FAIL' and 'PROFILE_GL_CONTEXT_MISSING' in failed_raw['error']
assert 'progress' not in failed_raw and 'draws' not in failed_raw
assert failed_raw['cleanupExit'] == dict(code=0, signal=None) and not failed_raw.get('forcedCleanup')
cleanup = bound(base / 'animation-state-2d-failed-cleanup.json')
assert cleanup['status'] == 'NO_MATCHING_TEST_PROCESS' and cleanup['alive'] == []
previous = base / 'animation-state-sharing-progress-zg3q83nj/result.json'
receipt = read(bind(base / 'animation-state-sharing-final-verification.json'))
bind(previous, receipt['hashes'][str(previous)])
previous_record = read(previous)
assert previous_record['status'] == 'RETAINED_BOUNDED_ANIMATION_STATE_SHARING'
assert previous_record['retainedProductionChange'] is True
production = dict(previous_record['production'])
production['trialStatus'] = production['status']
production['status'] = 'RETAINED_CURRENT_SOURCE_VERIFIED'
bind(production['source'], production['sourceSha256'])
bind(production['helper'], production['helperSha256'])

cases = []
for preset, gate_path in zip(('mixed', '3d', '2d'), sys.argv[1:], strict=True):
    gate = bound(gate_path)
    assert gate['identity'] == 'engine-product-development/1'
    assert gate['status'] == 'PASS' and len(gate['cases']) == 1
    assert gate['cases'][0]['status'] == 'PASS'
    assert not gate['failures'] and not gate['skips'] and not gate['changedInputs']
    details = gate['cases'][0]['details']
    raw_path = pathlib.Path(details['raw'])
    raw = bound(raw_path)
    assert raw['status'] == 'PASS' and raw['exit'] == dict(code=0, signal=None)
    assert raw['retirement'] == dict(checked=13, alive=[]) and not raw.get('forcedCleanup')
    assert raw['sourcePreserved'] and details['normalExit'] and details['observedOwners'] == 13
    measured = raw['measurement']
    profile = measured['profile']
    assert profile['preset'] == preset
    assert profile['objects'] == {'mixed': 1198, '3d': 1196, '2d': 1191}[preset]
    assert profile['installedManifest'] == 'game-project/10'
    assert (profile['warmup'], profile['measured'], profile['total']) == (600, 3600, 4200)
    assert measured['commits'] >= 4200 and measured['drawCallbacks'] == 4200
    assert measured['drawWindow']['samples'] == measured['commitWindow']['intervals'] == 3600
    assert len(measured['segments']) == 6 and all(s['intervals'] == 600 for s in measured['segments'])
    assert len(raw['negativeControls']) == len(set(raw['negativeControls'])) == 12
    assert raw['negativeControls'] == details['negativeControls']
    assert raw['pause']['afterHold'] == dict(tick=raw['pause']['tick'], status='paused')
    assert raw['audioClosed']['liveCursors'] == 0
    assert raw['audioClosed']['starts'] == raw['audioClosed']['stops']
    hardware = raw['rendererHardware']
    assert hardware['backing'] == [1280, 720] and hardware['dpi'] == 1
    assert hardware['unmaskedRenderer'] and 'WebGL 2.0' in hardware['api']
    assert hardware['attributes']['desynchronized'] is False
    if preset != '2d':
        assert hardware['attributes']['preserveDrawingBuffer'] is True
    else:
        assert raw['runningGeometry']['background']['renderer'] == 'webgl2-sprite-linear-overlay'
    visible = [v for v in raw['initial']['renderSnapshot']['payload']['drawables'] if v['visible']]
    animated = sum(bool(v.get('animation')) for v in visible)
    assert animated == (0 if preset == '2d' else 128)
    assert bool(raw['initial']['renderSnapshot']['payload'].get('controller')) == (preset != '2d')

    # Same adjacent pairs: the gap is unobserved, not labelled native CPU or GPU wait.
    frames = raw['draws']['frames']
    cadences, callbacks, gaps, tick_steps = [], [], [], []
    for index in range(600, 4200):
        previous_frame, frame = frames[index - 1], frames[index]
        cadence = frame['drawStartMs'] - previous_frame['drawStartMs']
        callback = previous_frame['drawEndMs'] - previous_frame['drawStartMs']
        gap = frame['drawStartMs'] - previous_frame['drawEndMs']
        assert abs(cadence - callback - gap) < 1e-7
        cadences.append(cadence)
        callbacks.append(callback)
        gaps.append(gap)
        tick_steps.append(frame['tick'] - previous_frame['tick'])
    screenshot = bind(raw_path.parent / 'workbench.png')
    cases.append(dict(preset=preset, gate=str(pathlib.Path(gate_path).resolve()), raw=str(raw_path),
                      measurement=measured, actualRenderer=hardware,
                      callbackPartition=dict(cadence=stats(cadences), previousCallback=stats(callbacks),
                                             signedUnobservedGap=stats(gaps),
                                             overlappingPairs=sum(v < 0 for v in gaps),
                                             tickStepCounts=dict(collections.Counter(tick_steps)),
                                             scope='Adjacent CPU callback intervals. Quantiles are not additive. Tick advancement is not a physical presentation counter.'),
                      visibleSpaces=dict(collections.Counter(v['space'] for v in visible)),
                      animatedDrawables=animated, negativeControls=raw['negativeControls'],
                      retirement=raw['retirement'], screenshot=str(screenshot),
                      visualInspection='Completed screenshot reviewed: expected scene and Studio chrome visible; no error/loading overlay. Still image does not prove temporal no-flicker.'))

for name in ('animation-state-sustained-window.log', 'animation-state-3d-build.log',
             'animation-state-2d-build.log', 'animation-state-3d-window.log', 'animation-state-2d-window.log',
             'animation-state-2d-window-corrected.log'):
    bind(base / name)
bind(__file__)
record = dict(identity='n08-animation-state-preset-windows-progress/1',
              createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
              status='CURRENT_RETAINED_SOURCE_ALL_THREE_ORDINARY_WINDOWS_MEASURED',
              qualification='NOT_RUN', previous=str(previous), contract=str(contract_path),
              production=production, cases=cases,
              failures=[dict(gate=correction['failedGate'], raw=str(failed_raw_path),
                             correction=str(correction_path), stage='BEFORE_MEASUREMENT',
                             cause='Collector queried Canvas2D overlay for WebGL; production sprite draw uses primary WebGL canvas.',
                             cleanupExit=failed_raw['cleanupExit'], productionChanged=False,
                             assertionsRelaxed=False)],
              limitations=['One window per preset, not repeated qualification or 60-minute stability.',
                           'CPU draw callbacks and native commits do not establish complete GPU/UI raster/compositor frame time or physical input/display latency.',
                           'Different presets are distinct workloads, not a controlled attribution of any individual bottleneck.',
                           'Unobserved callback gaps remain unattributed; neither generic native execution nor idle/GPU waiting may be inferred.',
                           'Presenter configuration unchanged; still screenshots do not establish absence of temporal flicker.'],
              hashes=hashes)
out = pathlib.Path(tempfile.mkdtemp(prefix='animation-state-preset-windows-progress-', dir=base)) / 'result.json'
out.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
plan_path = root / 'docs/development/ENGINE-PLAN.json'
plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(item['status'] == 'NOT_RUN' for item in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix())
summary = '; '.join(f"{c['preset']}:原生{c['measurement']['commitWindow']['commitsPerSecond']:.5f}次/秒、CPU回调P95 {c['measurement']['drawWindow']['callbackP95Ms']:.2f}ms、回调间隔P95 {c['measurement']['drawWindow']['startCadenceP95Ms']:.2f}ms" for c in cases)
task['implementation']['completed'].append('动画状态共享后的当前源码补齐mixed/3d/2d各600预热+3600测量的普通Studio窗口：'+summary+'。每轮4200回调、12原始负控、暂停保持/音频关闭/13进程正常回收通过，实际活动WebGL适配器、原始负载与源码散列绑定。逐对回调分解保留未观察间隙，不称作GC/反序列化/GPU等待；三份完成截图已查看，防闪烁路径不变。此范围不完成全帧/重复/60分钟/设备资格，N08-02验收仍NOT_RUN。')
task['implementation']['remaining'][0] = '当前动画状态共享源码已完成三个原始Studio预设各一轮持续窗口：'+summary+'；完整帧16.7ms仍未通过，需按相同帧实例继续定位调度/浏览器/驱动等待，不能以提交60Hz或CPU回调替代完整呈现。此前普通输入P95 96.8423/82.6809ms符合100ms但有尾部波动；保持全部准入、防闪烁设置、RAF-only和0/4ms两次准备。重复、60分钟、全宿主与设备资格仍待验收；不重复已否决且源码未变的微优化。'
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(json.dumps(dict(path=str(out), bindings=len(hashes), cases=[dict(preset=c['preset'], measurement=c['measurement'], partition=c['callbackPartition']) for c in cases]), ensure_ascii=True))
