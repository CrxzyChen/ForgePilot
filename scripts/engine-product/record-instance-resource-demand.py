"""Bind exact-instance resource stages and rejected matrix-copy experiment."""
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


previous = base/'presentation-instances-progress-iwc9iv2b/result.json'
receipt = read(bind(base/'presentation-instances-final-verification.json'))
bind(previous, receipt['hashes'][str(previous)])
prior = bound(previous)
captures = []
for name, run, expected, budget in [
    ('instance-resource-phases', 'run-jWLJu0', 117, 'FAIL'),
    ('instance-demand-stages', 'run-nhJ7f5', 112, 'PASS'),
]:
    gate_path = root/'artifacts/engine-functional/N08'/name/run/'result.json'
    g = gate(gate_path)
    folder = pathlib.Path(g['cases'][0]['details']['raw']).parent
    raw, latency, scalar = capture(folder)
    instances = bound(folder/'presentation-instances-analysis.json')
    resources = bound(folder/'instance-resource-phases-analysis.json')
    assert len(instances['negativeControls']) == 10
    assert len(resources['negativeControls']) == 7
    assert resources['matched'] == expected
    assert expected+len(resources['excluded']) == 128
    assert latency['budget'] == budget
    assert math.isclose(latency['upperBoundMs']['p95'], g['cases'][0]['details']['input']['p95UpperBoundMs'])
    demand = None
    if name == 'instance-demand-stages':
        demand = bound(folder/'instance-demand-stages-analysis.json')
        assert len(demand['negativeControls']) == 3 and demand['matched'] == expected
        assert max(demand['stages'], key=lambda k:demand['stages'][k]['meanMs']) == 'demand_stage_visibility'
    captures.append(dict(gate=str(gate_path), raw=str(folder/'result.json'), input=latency,
                         matched=expected, excluded=len(resources['excluded']),
                         resourcePhases=str(folder/'instance-resource-phases-analysis.json'),
                         phases=resources['phases'], resourceStages=resources['resourceStages'],
                         outsideCpuObserverMs=resources['outsideCpuObserverMs'],
                         demand=demand, normalRetirement=raw['retirement']))
contracts = []
for name in ('N08-INSTANCE-RESOURCE-PHASES', 'N08-INSTANCE-RESOURCE-PHASES-ANCHORS', 'N08-INSTANCE-DEMAND-STAGES'):
    path = root/'docs/development/contracts'/f'{name}.json'
    c = bound(path)
    for row in c['sources']:
        bind(row['path'], row['sha256'])
    if 'priorContract' in c:
        bind(c['priorContract'], c['priorSha256'])
    contracts.append(str(path))
trial_path = root/'artifacts/engine-functional/N08/frustum-trusted-multiply/run-UxLZmA/result.json'
trial = gate(trial_path)['cases'][0]['details']
assert trial['decision'] == 'REJECT_LOCAL_BENEFIT_NOT_ESTABLISHED'
assert trial['reduction'] < .10 and trial['productionChanged'] is False
assert trial['verify']['comparisons'] == 13 and trial['verify']['trustedCopies'] == [2, 0]
assert trial['verify']['staticDrawables'] == 1024 and trial['verify']['animatedDrawables'] == 128
trial_contract = root/'docs/development/contracts/N08-FRUSTUM-TRUSTED-MULTIPLY.json'
spec = bound(trial_contract)
for key, hash_key in [('source', 'sourceSha256'), ('snapshot', 'sourceSha256'), ('rendererSource', 'rendererSourceSha256')]:
    bind(spec[key], spec[hash_key])
# Bundler metadata names original source paths, so bind actual substituted files too.
candidate_dir = pathlib.Path(spec['candidate']).parent
for path in candidate_dir.iterdir():
    if path.is_file():
        bind(path)
original = pathlib.Path(spec['snapshot']).read_text(encoding='utf-8')
candidate = pathlib.Path(spec['candidate']).read_text(encoding='utf-8')
assert candidate == candidate.splitlines()[0]+'\n'+original.replace(
    'this.multiply(left.slice(),right.slice())',
    'this.multiply===multiplyPresentationMatrices?this.multiply(left,right):this.multiply(left.slice(),right.slice())')
renderer = pathlib.Path(spec['rendererSource']).read_text(encoding='utf-8')
renderer_candidate = pathlib.Path(spec['rendererCandidate']).read_text(encoding='utf-8')
helper = (candidate_dir/'multiply.ts').read_text(encoding='utf-8').strip()
body = helper.replace('export function multiplyPresentationMatrices(', 'function multiply(').replace('Float32Array, right: Float32Array): Float32Array', 'Mat4, right: Mat4): Mat4')
assert body in renderer
replacement = next(line for line in renderer_candidate.splitlines() if line.startswith('import {multiplyPresentationMatrices as multiply}'))
assert renderer_candidate.replace(replacement, body) == renderer
for pattern in ('instance-resource-phase*.log', 'instance-demand-stage*.log', 'instance-resource-demand-lint.log', 'frustum-trusted-multiply-local.log'):
    for path in base.glob(pattern):
        bind(path)
assert (base/'instance-resource-demand-lint.log').read_text(encoding='utf-8-sig').strip() == ''
bind(proof_path)
bind(proof['original'], proof['originalSha256'])
bind(proof['current'], proof['currentSha256'])
bind(__file__)
record = dict(identity='n08-instance-resource-demand-progress/1',
    createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    status='RESOURCE_AND_DEMAND_INSTANCE_ATTRIBUTION_COMPLETE_TRUSTED_MULTIPLY_REJECTED',
    qualification='NOT_RUN', previous=str(previous), contracts=contracts+[str(trial_contract)],
    productionChanged=False, captures=captures, optimizationTrial=dict(gate=str(trial_path), **trial),
    priorBrowserEvidence=dict(report=str(previous), cycles=prior['sameCycleBrowser']['cycles'], gc=prior['sameCycleGc']),
    failures=[dict(kind='DIAGNOSTIC_BUILD_ANCHOR', path=str(base/'instance-resource-phases-build.log'),
                   correction='New adapter uses exact CRLF anchors. Original adapter and failure preserved.'),
              dict(kind='DIAGNOSTIC_INPUT_100MS_BUDGET', raw=captures[0]['raw'], p95=captures[0]['input']['upperBoundMs']['p95'],
                   status='FAIL_PRESERVED_NOT_REPLACED_BY_LATER_SAMPLE'),
              dict(kind='OPTIMIZATION_BENEFIT_GATE', gate=str(trial_path), reduction=trial['reduction'], required=.10,
                   status='REJECTED_NO_PRODUCTION_INTEGRATION')],
    sourceSnapshotAliases=aliases,
    limitations=[
      'Two diagnostic120input captures are separate cohorts, not an optimization A/B; failed112.3356ms and passed94.2857ms both retained.',
      'Stage instrumentation is diagnostic build only, terminal128samples; exact117/112matchedinstances, 11/16exclusions preserved.',
      'Stage wall time includes GC/native/driver work. No new direct browser deserialization or GPU execution measurement.',
      'Prior85sealedcycles show GC4.26percent; not a percentage for the two new CPU-stage cohorts. Script parents are not pureJS self CPU; uncovered is not idle/GPU/deserialization.',
      'No new optimization retained. Fixed presenter, preserveDrawingBuffer:true, desynchronized:false, RAF-onlypublication and 0/4msmax2preparation unchanged.',
      'Normal13processretirement checked twice. Not new temporal no-flicker acceptance, physicalscanout, full16.7msframe, device or60minutequalification.'
    ], hashes=hashes)
out = pathlib.Path(tempfile.mkdtemp(prefix='instance-resource-demand-progress-', dir=base))/'result.json'
with out.open('x', encoding='utf-8') as stream:
    json.dump(record, stream, ensure_ascii=False, indent=2)
    stream.write('\n')
plan_path = root/'docs/development/ENGINE-PLAN.json'
plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('同实例资源/需求诊断新增两轮120输入，CPU尾部128样本分别117/112匹配、11/16显式排除；首轮resources_camera均值5.180ms（需求/节奏2.219、动画准备1.597、actor控制0.818）、main_draw2.474、shadow_caster1.878。第二轮需求细分visibility0.833、palette0.696、bounds0.491、admission0.071ms。原5输入/6队列/8调度/10实例与7资源/3需求负控通过，两轮13进程正常退出；首轮诊断输入P95112.3356ms失败保留，次轮94.2857ms不视为优化收益。框架纯矩阵乘法免复制完整流程0.9583→0.9125ms，仅4.78%未达10%门槛，拒绝合入；13差分/自定义回调隔离/2→0复制计数通过。首次CRLF锚点构建失败及修复独立保留，生产源码、防闪烁和准入不变，资格未提升。')
task['implementation']['remaining'][0] = '当前同步准备主耗时已分到资源/动画5.18ms（需求2.22、动画准备1.60）、主绘制2.47、阴影准备1.88；需求内部visibility0.833、palette0.696、bounds0.491ms。纯乘法免复制完整流程仅4.78%未达门槛，保持未合入；后续针对上述主要调用进一步定位重复工作，不能重试已拒绝的bounds端点积/视锥产品复用而不引入新依据。既有85周期GC占4.26%，不是新采样GC比例；浏览器消息反序列化、驱动与未覆盖区间仍未独立量化。保持全部准入、固定呈现器、preserveDrawingBuffer和RAF发布/0、4ms两次准备；输入普通路径重复与完整帧16.7ms/全宿主/60分钟/设备资格仍待验收。'
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')
print(json.dumps(dict(path=str(out), bindings=len(hashes), aliases=len(aliases), productionChanged=False, qualification='NOT_RUN')))


