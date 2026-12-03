"""Record cache-free scalar revision trial, actual input regression and exact restoration."""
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
            assert str(path) == selection['source'] and expected == selection['candidateSha256'], (str(path), expected, memo[key])
            bind(selection['candidate'], expected)
            aliases[str(path)] = dict(candidate=selection['candidate'], testedSha256=expected, restoredCurrentSha256=memo[key], selection=str(selection_path))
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
    assert result['status'] == 'PASS' and result['cases'] and all(c['status'] == 'PASS' for c in result['cases'])
    assert not result['failures'] and not result['skips'] and not result['changedInputs']
    return result



selection_path = base/'actor-scalar-revision-selection.json'
selection = read(bind(selection_path))
assert selection['decision'] == 'REJECT_FIRST_ORDINARY_REGRESSION_EARLY_STOP'
assert selection['candidateTwo'] == 'NOT_RUN_FIRST_REQUIRED_CANDIDATE_ALREADY_FAILED'
bind(selection['source'], selection['restoredSha256'])
bind(selection['candidate'], selection['candidateSha256'])
bind(selection['restoredSnapshot'], selection['restoredSha256'])
previous = base/'browser-message-deserialization-progress-zsy0wuv5/result.json'
receipt = read(bind(base/'browser-message-final-verification.json'))
bind(previous, receipt['hashes'][str(previous)])
bound(previous)
contract_path = root/'docs/development/contracts/N08-ACTOR-SCALAR-REVISION.json'
contract = bound(contract_path)
for row in contract['sources']:
    bind(row['path'], row['sha256'])
    bind(row['snapshot'], row['sha256'])
checks = []
for name, run, count in [('actor-scalar-revision', 'run-ZIjKg7', 6),
                         ('actor-control-reuse', 'run-UUDm99', 4),
                         ('render-worker-picture-window', 'run-ng4RRA', 2)]:
    path = root/'artifacts/engine-functional/N08'/name/run/'result.json'
    result = gate(path)
    assert len(result['cases']) == count
    checks.append(dict(gate=str(path), cases=result['cases']))
local = checks[0]['cases'][-1]['details']
assert len(local['pairs']) == 40 and local['reduction'] >= .10
assert local['decision'] == 'ELIGIBLE_FOR_ORDINARY_TRIAL'
work = checks[0]['cases'][0]['details']
assert work['snapshots'] == 137 and work['actors'] == 4384 and work['hostClosed']
assert checks[0]['cases'][4]['details']['prototypeHooks'] == 2
gpu = checks[2]['cases'][0]['details']
assert gpu['actualPngEqual'] and gpu['pointerEqual'] and gpu['devicePngEqual']
assert gpu['ownedAfterClose'] == 0 and gpu['asyncProbe']['readbacksBeforeReady'] == 0
assert gpu['asyncProbe']['blockingWaits'] == 0 and not gpu['asyncProbe']['errors']
captures = []
for name, run in [('control', 'run-hzyJ8W'), ('candidateOne', 'run-QpuNIO')]:
    path = root/'artifacts/engine-functional/N08/input-diagnostics-off'/run/'result.json'
    result = gate(path)
    assert len(result['cases']) == 1
    folder = pathlib.Path(result['cases'][0]['details']['raw']).parent
    raw = bound(folder/'result.json')
    analysis = bound(folder/'input-latency-analysis.json')
    assert raw['status'] == 'PASS' and len(raw['inputs']) == 120
    assert raw['exit'] == dict(code=0, signal=None) and raw['retirement'] == dict(checked=13, alive=[])
    assert raw['webglContext']['preserveDrawingBuffer'] and not raw['webglContext']['desynchronized']
    assert len(analysis['negativeControls']) == 5
    captures.append(dict(name=name, gate=str(path), raw=str(folder/'result.json'),
                         analysis=str(folder/'input-latency-analysis.json'), input=raw['measurement']['input'],
                         retirement=raw['retirement'], negativeControls=analysis['negativeControls']))
a, b = [r['input']['p95UpperBoundMs'] for r in captures]
assert a == selection['controlP95Ms'] and b == selection['candidateOneP95Ms']
assert b > a+5
for suffix in ('types', 'lint'):
    assert (base/f'actor-scalar-revision-{suffix}.log').read_text(encoding='utf-8-sig').strip() == ''
for path in base.glob('actor-scalar-revision-*.log'):
    if 'record' not in path.name:
        bind(path)
bind(__file__)
record = dict(identity='n08-actor-scalar-revision-progress/1',
    createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    status='LOCAL_CPU_BENEFIT_ORDINARY_REGRESSION_REJECTED_SOURCE_RESTORED', qualification='NOT_RUN',
    previous=str(previous), contract=str(contract_path), selection=selection,
    productionChanged=False, checks=checks, captures=captures,
    sourceSnapshotAliases=aliases,
    findings=[
      'Cache-free string-array revision serialization preserves actual137snapshots/4384actor outputs and all4original actorcontrol cases. Added12field and2prototype-hook cases preserve original outputs/errors.',
      '40alternating complete200call pairs:34.14095ms baseline vs24.02665ms candidate,29.6251percent local median reduction. No new cache or retention policy.',
      'Ordinary120input controlP9591.3005ms vs candidate99.2566ms. Both below100ms, but candidate+7.9561ms violates predeclared+5msnonregression gate. No causal claim about variance.',
      'Second candidate capture NOT_RUN: first required candidate already fails the two-pass retention condition. Early rejection cannot become acceptance from a later favorable sample.',
      'Exact original selected-animation-actors.ts restored; candidate source and complete passing/failing evidence retained. Fixedpresenter/preservedcanvas/RAF/scheduler policies unchanged.'
    ],
    verification=dict(nativeCases=6, originalActorCases=4, actualGpuCases=2, inputNegativeControls=10,
                      ownedProcessesRetired=26, types='PASS', targetedLint='PASS',
                      visual='Viewed actual after-device PNG; complete neutral geometry. Pixel equality and forced-wait unchanged composed frames passed; singlePNG is not temporal no-flicker qualification.'),
    limitations=['No retained production optimization; fullframe16.7ms, repeatedpreset/device/60minute qualification still NOT_RUN.',
                 'Local CPU and whole input samples measure different boundaries. This result does not establish why input varied.',
                 'Earlier Blink deserialization1.76percent/GC3.91percent remain evidence from their own sealed cohort.'], hashes=hashes)
out = pathlib.Path(tempfile.mkdtemp(prefix='actor-scalar-revision-progress-', dir=base))/'result.json'
with out.open('x', encoding='utf-8') as stream:
    json.dump(record, stream, ensure_ascii=False, indent=2)
    stream.write('\n')
plan_path = root/'docs/development/ENGINE-PLAN.json'
plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('完成并拒绝无缓存的角色版本字符串标量序列化试验：137真实Native私有快照/4384角色结果一致，原4项控制检查、12字段变异及2个原型toJSON钩子保留原输出/错误。完整角色准备40组交替200次调用中位34.14095→24.02665ms（-29.63%）；Game/Scene像素/拾取/设备恢复/强制GPU等待/零资源退出2用例和类型/lint通过。普通120输入冻结对照P9591.3005ms、候选99.2566ms，虽均低于100ms但候选增加7.9561ms，违反预定+5ms非回归门槛；第二候选提前停止并明确NOT_RUN，不能用后续较低样本补救两轮皆通过的条件。10输入负控/26进程退休通过，保留候选并精确恢复唯一生产文件，防闪烁路径不变，性能资格未提升。')
task['implementation']['remaining'][0] = '原生追踪已测Blink反序列化1.763%、GC3.914%；准备活动仍占完整周期45.2%。无缓存标量版本序列化局部29.63%收益仍未通过普通输入+5ms非回归门槛（91.30→99.26ms），已恢复，避免继续以小函数微基准推断整帧/输入收益。下一步针对较大准备/绘制提交区间区分CPU执行与浏览器/驱动阻塞；现有blink.bindings追踪未输出WebGL逐调用事件，不据其缺失判零。保留固定NativeUI2、preserveDrawingBuffer:true/desynchronized:false、RAF-only和0/4ms两次准备及全部准入；普通输入重复、整帧16.7ms/全宿主/60分钟/设备验收仍未完成。'
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')
print(json.dumps(dict(path=str(out), bindings=len(hashes), aliases=len(aliases), decision=selection['decision'])))

