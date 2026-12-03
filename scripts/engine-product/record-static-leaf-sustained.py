"""Bind the retained production sustained window without promoting full-frame qualification."""
import datetime
import hashlib
import json
import pathlib
import tempfile

root = pathlib.Path.cwd()
base = root / 'artifacts/engine-product/N08'
hashes = {}
memo = {}


def read(path):
    return json.loads(pathlib.Path(path).read_text(encoding='utf8'))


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
    return dict(samples=len(values), totalMs=sum(values), meanMs=sum(values) / len(values),
                p50Ms=values[(len(values) + 1) // 2 - 1],
                p95Ms=values[(len(values) * 95 + 99) // 100 - 1], maxMs=values[-1])


gate_path = root / 'artifacts/engine-functional/N08/static-leaf-sustained-window/run-Z3CWz3/result.json'
gate = bound(gate_path)
assert gate['identity'] == 'engine-product-development/1'
assert gate['status'] == 'PASS' and len(gate['cases']) == 1
assert gate['cases'][0]['status'] == 'PASS'
assert not gate['failures'] and not gate['skips'] and not gate['changedInputs']
details = gate['cases'][0]['details']
raw = bound(details['raw'])
assert raw['status'] == 'PASS' and raw['exit'] == dict(code=0, signal=None)
assert raw['retirement'] == dict(checked=13, alive=[]) and not raw.get('forcedCleanup')
assert details['normalExit'] and details['observedOwners'] == 13
assert details['drawCallbacks'] == 4200 and details['drawWindow']['samples'] == 3600
assert len(details['negativeControls']) == len(set(details['negativeControls'])) == 12
hardware = raw['rendererHardware']
assert hardware['attributes']['preserveDrawingBuffer'] is True
assert hardware['attributes']['desynchronized'] is False
assert hardware['backing'] == [1280, 720] and hardware['dpi'] == 1
assert hardware['unmaskedRenderer']
contract_path = root / 'docs/development/contracts/N08-STATIC-LEAF-SUSTAINED-WINDOW.json'
contract = bound(contract_path)
bind(contract['prepared'], contract['preparedSha256'])
bound(contract['prepared'])
bind(contract['hardware'], contract['hardwareSha256'])
bind(contract['priorContract'], contract['priorSha256'])
bind(contract['priorCollector'], contract['priorCollectorSha256'])
previous = base / 'static-leaf-pool-progress-z36px6zd/result.json'
receipt_path = base / 'static-leaf-pool-final-verification.json'
receipt = read(bind(receipt_path))
bind(previous, receipt['hashes'][str(previous)])
production = read(previous)['production']
bind(production['source'], production['sha256'])
bind(production['helper'], production['helperSha256'])

# Consecutive-pair partition; never subtract unrelated P95 values.
frames = raw['draws']['frames']
cadences, previous_callbacks, signed_gaps = [], [], []
for index in range(600, 4200):
    previous_frame, frame = frames[index - 1], frames[index]
    cadence = frame['drawStartMs'] - previous_frame['drawStartMs']
    callback = previous_frame['drawEndMs'] - previous_frame['drawStartMs']
    gap = frame['drawStartMs'] - previous_frame['drawEndMs']
    assert abs(cadence - callback - gap) < 1e-7
    cadences.append(cadence)
    previous_callbacks.append(callback)
    signed_gaps.append(gap)
partition = dict(cadence=stats(cadences), previousCallback=stats(previous_callbacks),
                 signedUnobservedGap=stats(signed_gaps),
                 overlappingPairs=sum(value < 0 for value in signed_gaps),
                 scope='Consecutive callback wall intervals only. Gaps are unobserved by this collector; not classified as idle, browser CPU, GPU wait, or native deserialization. Quantiles are not additive.')

bind(root / 'scripts/engine-product/check-static-leaf-sustained-window.mjs')
bind(pathlib.Path(__file__))
bind(base / 'static-leaf-sustained-window.log')
record = dict(identity='n08-static-leaf-sustained-progress/1',
              createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
              status='CURRENT_PRODUCTION_SUSTAINED_CPU_AND_COMMIT_WINDOW_MEASURED',
              qualification='NOT_RUN', previous=str(previous), gate=str(gate_path),
              measurement=details, actualRenderer=hardware, callbackPartition=partition,
              retirement=raw['retirement'], production=production,
              limitations=['One ordinary mixed 1198-object window; not all presets or a 60-minute stability run.',
                           'CPU draw callbacks and native commits do not establish complete GPU/UI raster/compositor frame time or physical input/display latency.',
                           'Preserved presenter configuration and existing lifecycle/pixel evidence; a still screenshot cannot prove absence of temporal flicker.',
                           'Unobserved inter-callback gaps remain unattributed; do not convert earlier diagnostic scope times into savings or current-source qualification.'],
              hashes=hashes)
out = pathlib.Path(tempfile.mkdtemp(prefix='static-leaf-sustained-progress-', dir=base)) / 'result.json'
out.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf8')

plan_path = root / 'docs/development/ENGINE-PLAN.json'
plan = read(plan_path)
task = next(task for milestone in plan['milestones'] for task in milestone['tasks'] if task['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(item['status'] == 'NOT_RUN' for item in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('保留静态tint/材质共享后，当前源码普通mixed1198对象完成600预热+3600测量/4200绘制回调窗口：原生5993提交，固定3600间隔60.00060次/秒、六段59.9962–60.0050；模拟P953.9704ms，CPU绘制回调P959.60ms，启动间隔P9540.30ms/max83.40ms。12原始负控、暂停保持、13进程正常退出通过，实际GPU/WebGL配置与源码散列绑定。启动间隔逐对分解保留未观察间隙，不能称为空闲或具体浏览器/GPU耗时；完整帧16.7ms及所有预设/长稳资格未通过，不闪烁设置未改。')
task['implementation']['remaining'][0] = '当前静态tint/材质共享生产源码已通过普通mixed持续4200回调窗口，原生60.00060次/秒/CPU回调P959.60ms；启动间隔P9540.30ms仍需按同一帧实例细分调度/浏览器交接，不能用原生提交频率证明完整帧16.7ms。此前普通输入P9596.4814/84.2794ms通过100ms但有尾部波动。保持全部准入、防闪烁配置、RAF-only和两次准备；全预设/重复/60分钟持续/设备资格仍待验收。'
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(path=str(out), bindings=len(hashes), partition=partition), ensure_ascii=True))
