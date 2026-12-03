"""Record directly observed Blink deserialization without attributing unobserved gaps."""
import datetime
import hashlib
import json
import math
import pathlib
import sys
import tempfile

root = pathlib.Path.cwd()
base = root / 'artifacts/engine-product/N08'
hashes, memo, aliases = {}, {}, {}
proof_path = base / "presentation-instance-helper-final-type-proof.json"
proof = json.loads(proof_path.read_text(encoding="utf-8"))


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
        assert (before.st_size,before.st_mtime_ns) == (after.st_size,after.st_mtime_ns)
    if expected is not None:
        if memo[key] != expected:
            assert str(path) == proof['current'] and expected == proof['originalSha256'], (str(path), expected, memo[key])
            bind(proof['original'], expected)
            aliases[str(path)] = dict(original=proof['original'], originalSha256=expected, currentSha256=memo[key], proof=str(proof_path))
    hashes[str(path)] = memo[key]
    return path


def bound(path):
    result = read(bind(path))
    for group in ('hashes','sourceHashes','artifactHashes','projectHashes'):
        for source,digest in result.get(group,{}).items():
            bind(source,digest)
    return result


def gate(path):
    result = bound(path)
    assert result['identity'] == 'engine-product-development/1'
    assert result['status'] == 'PASS' and len(result['cases']) == 1 and result['cases'][0]['status'] == 'PASS'
    assert not result['failures'] and not result['skips'] and not result['changedInputs']
    return result


def capture(folder):
    raw = bound(folder/'result.json')
    assert raw['status'] == 'PASS' and raw['exit'] == dict(code=0,signal=None)
    assert len(raw['inputs']) == 120 and raw['retirement'] == dict(checked=13,alive=[])
    assert not raw.get('forcedCleanup')
    assert raw['webglContext']['preserveDrawingBuffer'] is True
    assert raw['webglContext']['desynchronized'] is False
    latency = bound(folder/'input-latency-analysis.json')
    assert len(latency['negativeControls']) == 5 and latency['upperBoundMs']['samples'] == 120
    scalar = bound(folder/'current-presentation-queue-analysis.json')
    assert len(scalar['negativeControls']) == 6 and len(scalar['queueNegativeControls']) == 8
    return raw,latency,scalar


previous = base/'instance-resource-demand-progress-rl81ljwi/result.json'
receipt = read(bind(base/'instance-resource-demand-final-verification.json'))
bind(previous, receipt['hashes'][str(previous)])
bound(previous)
gate_path = root/'artifacts/engine-functional/N08/browser-message-deserialization/run-395bqv/result.json'
g = gate(gate_path)
folder = pathlib.Path(g['cases'][0]['details']['raw']).parent
raw, latency, scalar = capture(folder)
instances = bound(folder/'presentation-instances-analysis.json')
browser = bound(folder/'retained-browser-queue-analysis.json')
native = bound(folder/'browser-message-deserialization-analysis.json')
seal = bound(folder/'browser-task-result.json')
config = bound(folder/'browser-task-config.json')
assert len(instances['negativeControls']) == 10 and len(browser['negativeControls']) == 9
assert len(native['negativeControls']) == 7 and native['cycles'] == 97
assert native['status'] == 'NATIVE_DESERIALIZATION_AND_GC_EXCLUSIVE_INSTANCE_PHASES'
assert native['nativeDeserialize']['events'] == 401
assert native['nativeDeserialize']['missingThreadDuration'] == 0
assert seal['status'] == 'SEALED' and not seal['dataLossOccurred'] and seal['bytes'] <= 33554432
assert set(config['categories']) == {'toplevel', 'devtools.timeline', 'v8.execute', 'blink.user_timing', 'blink', 'blink.bindings'}
totals = {name: sum(v['exclusiveMs'][name] for v in native['phases'].values())
          for name in native['phases']['activeStep']['exclusiveMs']}
assert abs(sum(totals.values())-native['cycleTotalMs']) < 1e-6
percent = {name: 100*value/native['cycleTotalMs'] for name, value in totals.items()}
assert latency['budget'] == 'PASS' and latency['upperBoundMs']['p95'] <= 100
contracts = []
for name in ('N08-BROWSER-MESSAGE-DESERIALIZATION', 'N08-BROWSER-MESSAGE-REBUILD'):
    path = root/'docs/development/contracts'/f'{name}.json'
    spec = bound(path)
    rows = spec['sources']
    if isinstance(rows, list):
        for row in rows:
            bind(row['path'], row['sha256'])
    else:
        for source, digest in rows.items():
            bind(source, digest)
    contracts.append(str(path))
helper = root/'scripts/engine-product/browser-message-trace-observer.mjs'
original = root/'scripts/engine-product/browser-task-trace-observer.mjs'
assert helper.read_text(encoding='utf-8') == original.read_text(encoding='utf-8').replace(
    "['toplevel','devtools.timeline','v8.execute','blink.user_timing']",
    "['toplevel','devtools.timeline','v8.execute','blink.user_timing','blink','blink.bindings']")
for pattern in ('browser-message-*.log',):
    for path in base.glob(pattern):
        # The recorder's own active log is intentionally excluded.
        if 'record' not in path.name:
            bind(path)
# Preserve the sampled helper and record the inherited lint finding explicitly.
# The new observer differs from the original only in the two enabled categories.
lint = (base/'browser-message-lint.log').read_text(encoding='utf-8-sig').strip()
baseline_lint = (base/'browser-message-original-helper-lint.log').read_text(encoding='utf-8-sig').strip()
assert lint.split(': error ', 1)[1] == baseline_lint.split(': error ', 1)[1]
assert baseline_lint.count('error ') == 1 and 'eslint(prefer-const)' in baseline_lint
bind(__file__)
record = dict(identity='n08-browser-message-deserialization-progress/1',
    createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    status='DIRECT_BLINK_DESERIALIZATION_MEASURED_NOT_DOMINANT_IN_SEALED_COHORT',
    qualification='NOT_RUN', productionChanged=False, previous=str(previous), contracts=contracts,
    gate=str(gate_path), raw=str(folder/'result.json'), input=latency,
    nativeAnalysis=str(folder/'browser-message-deserialization-analysis.json'),
    nativeDeserialize=native['nativeDeserialize'], cycles=native['cycles'], cycleTotalMs=native['cycleTotalMs'],
    exclusiveMs=totals, exclusivePercent=percent, phases=native['phases'],
    negativeControls=dict(input=5, scalar=6, scheduling=8, instance=10, browser=9, nativePhase=7),
    sourceContext=dict(url='https://chromium.googlesource.com/chromium/src/+/refs/heads/main/third_party/blink/renderer/bindings/core/v8/serialization/serialized_script_value_factory.cc',
                       purpose='Confirms trace-name meaning in upstream source, not release-source parity. Actual installed binary hash and observed blink-category event names are bound to this capture.'),
    failures=[dict(kind='MISSING_PREPARED_RECEIPT_ARGUMENT', log=str(base/'browser-message-deserialization-capture.log'),
                   resolution='Used actual prepared.json; no window launched before failing preflight.'),
              dict(kind='OLD_PREPARED_HELPER_HASH_MISMATCH', log=str(base/'browser-message-deserialization-capture-prepared.log'),
                   resolution='Fresh current-source diagnostic build ezKtEO; old receipt and original assertions preserved.'),
              dict(kind='INHERITED_DIAGNOSTIC_HELPER_LINT', log=str(base/'browser-message-lint.log'),
                   baselineLog=str(base/'browser-message-original-helper-lint.log'),
                   status='ONE_PREFER_CONST_FINDING_PRESERVED_NOT_CLAIMED_PASS')],
    limitations=[
      '401deserialization spans/39.742ms gross belong to entire first20input window; 97completecycles contain37.321ms exclusive deserialization. Different denominators must not be mixed.',
      'Observed Blink deserialization is not every native message/IPC decode, sender serialization, scheduling, driver or GPU execution. No missing-event-as-zero inference.',
      'GC takes priority over deserialize/serialize/script/layout/otherObserved. Nested browser tasks are not additive self CPU; remaining script is not pureJS.',
      'Diagnostic120input P9595.9442ms is not repeated ordinary qualification and does not replace previous failed112.3356ms sample.',
      'No production optimization or presentation-policy changes. No new temporal flicker, physicalscanout, full16.7msframe, multi-device or60minute acceptance.'
    ], hashes=hashes)
out = pathlib.Path(tempfile.mkdtemp(prefix='browser-message-deserialization-progress-', dir=base))/'result.json'
with out.open('x', encoding='utf-8') as stream:
    json.dump(record, stream, ensure_ascii=False, indent=2)
    stream.write('\n')
plan_path = root/'docs/development/ENGINE-PLAN.json'
plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('启用当前Electron实际可用的blink/blink.bindings后直接捕获反序列化事件：首20输入401次SerializedScriptValueFactory::deserialize总墙钟39.742ms、单次P950.306ms/max0.737ms；97个完整同实例周期2116.8ms内按GC优先去重，反序列化37.321ms占1.763%，GC82.845ms占3.914%，准备活动956.9ms。追踪17.06MB未超原32MiB且无丢失，原5输入/6标量/8调度/10实例/9浏览器及7原生分区负控通过。120输入诊断P9595.9442ms、13进程正常退出；不是普通路径重复达标或新性能优化。错误receipt参数、旧构建helper哈希失败均保留并以当前源码重新构建，无断言绕过。证据排除本窗口Blink反序列化和GC主导，未覆盖时间不归作GPU/空闲，防闪烁设置和生产源码不变。')
task['implementation']['remaining'][0] = '直接原生追踪已量化Blink反序列化：97完整周期仅1.763%，GC3.914%，不支持它们主导当前延迟；不再用未覆盖时间或Script父区间猜测反序列化。同步准备活动仍956.9ms/97周期，结合117/112实例资源诊断优先处理资源/动画5.18ms、主绘制2.47、阴影准备1.88中的重复工作与提交阻塞。框架纯乘法免复制仅4.78%已拒绝；其他原生IPC路径、驱动和浏览器排队仍未独立量化。保持固定呈现器、preserveDrawingBuffer:true、desynchronized:false、RAF发布与0/4ms两次准备，全部准入不变；普通输入重复、完整帧16.7ms/全宿主/60分钟/设备资格待验收。'
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')
print(json.dumps(dict(path=str(out), bindings=len(hashes), cycles=native['cycles'], exclusivePercent=percent)))


