"""Bind committed presentation read changes to current tests and actual window evidence."""
import hashlib
import json
import math
import pathlib
import re
import sys
import tempfile

root = pathlib.Path.cwd()
load = lambda p: json.loads(pathlib.Path(p).read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
folder = pathlib.Path(sys.argv[1]).resolve()
window_gate, equivalence_gate, studio_build, player_build = sys.argv[2:6]
hashes = {}
def bind(mapping):
    for p, h in mapping.items():
        assert sha(p) == h, p
        hashes[p] = h
def include(p):
    hashes[str(p)] = sha(p)

for p, expected in [(equivalence_gate, 'PASS'), (window_gate, None)]:
    gate = load(p)
    assert len(gate['cases']) == 1 and gate['changedInputs'] == gate['skips'] == []
    assert gate['status'] == (expected or gate['status'])
    assert gate['status'] in ['PASS', 'FAIL']
    assert len(gate['failures']) == (1 if gate['status'] == 'FAIL' else 0)
    bind(gate['hashes']); bind(gate['artifactHashes']); include(p)
boundary_path = root / 'artifacts/r10-architecture/P64-02/run-YJPXTa/result.json'
boundary = load(boundary_path)
assert boundary['status'] == 'PASS' and len(boundary['cases']) == 3
assert boundary['failures'] == boundary['skips'] == boundary['changedInputs'] == []
bind(boundary['hashes']); include(boundary_path)
guard_path = root / 'artifacts/r10-architecture/P68-01/run-XvDMmb/result.json'
guard = load(guard_path)
assert guard['status'] == 'PASS' and len(guard['cases']) == 4
assert guard['failures'] == guard['skips'] == guard['changedInputs'] == []
bind(guard['hashes']); include(guard_path)
build_tests = []
for p in [studio_build, player_build]:
    build = load(p)
    assert build['status'] == 'PASS' and build['changedInputs'] == []
    bind(build['hashes']); bind(build['binaries']); include(p)
    for run in build['runs']:
        assert run['status'] == 'PASS' and run['exit'] == 0
        assert sha(run['log']) == run['logHash']
        include(run['log'])
        text = pathlib.Path(run['log']).read_text(encoding='utf8')
        build_tests.extend(re.findall(r'test result: ok\. (\d+) passed; 0 failed; 0 ignored;', text))
assert build_tests == ['20', '5']
scene_path = root / 'artifacts/engine-product/N08/studio-engine-profile-prepared-MmMZIP/fixture/mixed/scenes/main.game.json'
scene = load(scene_path)
assert len(scene['objects']) == 1198
for kind in ['animation:controller', 'animation:action-state', 'animation:deformation-parameters']:
    components = [(o, c) for o in scene['objects'] for c in o['components'] if c['type'] == kind]
    assert len(components) == 32 and len({o['id'] for o, _ in components}) == 32
    assert all(c['enabled'] for _, c in components)
include(scene_path)
tests = {}
for name, count in [('world-tests-final',2), ('pose-tests',10), ('deformation-tests',None)]:
    p = root / f'artifacts/engine-product/N08/committed-presentation-borrow-{name}.log'
    text = p.read_text(encoding='utf8')
    result = re.findall(r'test result: ok\. (\d+) passed; 0 failed; 0 ignored;', text)
    assert len(result) == 1 and int(result[0]) > 0
    if count is not None: assert int(result[0]) == count
    tests[name] = int(result[0]); include(p)
contract_path = root / 'docs/development/contracts/N08-COMMITTED-PRESENTATION-BORROW.json'
contract = load(contract_path)
before = load(contract['before'])
for row in before['sources']:
    assert sha(row['snapshot']) == row['sha256']; include(row['snapshot'])
include(contract_path); include(contract['before'])
raw = load(folder / 'result.json')
ledger = load(folder / 'ledger.json')['report']
assert ledger['status'] == ledger['completionClock']['status'] == 'COMPLETE'
assert ledger['omitted'] == ledger['completionClock']['omitted'] == 0
assert raw['cleanupExit'] == dict(code=0, signal=None) and not raw.get('forcedCleanup')
assert raw['status'] == load(window_gate)['status']
clock = {c['tick']: int(c['completedAtNs']) for c in ledger['completionClock']['commits']}
last_tick = max(clock)
assert list(sorted(clock)) == list(range(1,last_tick+1))
def stats(values):
    values = sorted(values)
    return dict(count=len(values), p50=values[math.ceil(len(values)*.5)-1], p95=values[math.ceil(len(values)*.95)-1], maximum=max(values))
playback = dict(firstTick=2,lastTick=last_tick,intervals=last_tick-2,
                elapsedMs=(clock[last_tick]-clock[2])/1e6,hertz=(last_tick-2)*1e9/(clock[last_tick]-clock[2]),
                intervalsMs=stats((clock[t]-clock[t-1])/1e6 for t in range(3,last_tick+1)),
                simulationMs=stats(c['simulationMs'] for c in ledger['commits'] if c['tick']>=2),
                scope='Exclude paused bootstrapTick1; native completion intervals are not simulation CPU or displayed frames.')
for p in [__file__, folder / 'result.json', folder / 'ledger.json', folder.parent / 'prepared.json',
          root / 'artifacts/engine-product/N08/committed-presentation-borrow-lint.log',
          root / 'artifacts/engine-product/N08/committed-presentation-borrow-boundaries.log',
          root / 'artifacts/engine-product/N08/committed-presentation-borrow-world-tests.log',
          root / 'artifacts/engine-product/N08/committed-presentation-borrow-before-a9zr2c5e/first-observation-tests.rs']:
    include(p)
if raw['status'] == 'FAIL': include(folder / 'failure.png')
record = dict(identity='n08-committed-presentation-borrow-progress/1', status='COMMITTED_PRESENTATION_BORROW_VERIFIED', qualification='NOT_RUN',
              implementation='Trusted committed controller/action/deformation reads now borrow immutable Value from addressed world storage. No owned component observation allocation on this path. Public owned observation, active-system inspection, all decoders and failure/scheduler/physical state semantics retained. No persistent cache or extra residency.',
              scope='32configured actors each read3components:96addressed presentation observations perTick now use the borrow path. This count follows actual configured actor/read structure, not an allocation profiler or CPU measurement.',
              verification=dict(targetedTests=tests, nativeSessionTests=20, playerLedgerTests=5, equivalenceGate=equivalence_gate,
                                equality='Frozen prechange Debug versus current:600ticks,601complete render/audio/UI comparisons, complete physical saves at300and600; structuredClone comparisons retain numerical buffers and signed zero.'),
              window=dict(gate=window_gate,status=raw['status'],progress=raw.get('progress'),overload=raw.get('failedRuntime',{}).get('hostScheduleOverload'),
                          ledgerStatus=ledger['status'],commits=len(ledger['commits']),omitted=ledger['omitted'],cleanup=raw['cleanupExit']),
              playback=playback,
              visualInspection='Actual failure.png inspected: full neutral grid and blue actors, Combined142 atTick143, paused, no missing-resource placeholder.',
              initialFailure='New world fixture initially used the existing untyped-only validator with an explicit component type. Its original SDK_SCHEMA_INVALID rejection is preserved; fixture now explicitly admits only its test type. No production validation was loosened.',
              limitations=['Debug equivalence and overlapping builds are semantic checks, not timing qualification.',
                  'The ordinary window keeps the existing bounded commit/frame collector; native compound wall tracing is disabled. One window does not establish repeated workload/DPI/GPU/input/long-run qualification. Keep original60Hz/100ms protection.',
                           'Deferred hearing, elevated-terminal memory diagnostics, original memory failure and other device holds remain.'], hashes=hashes)
if raw['status'] == 'FAIL':
    record['limitations'].append('Current ordinary window failed at143commits/106draws with101.541686ms debt. It did not reach4200draws or final PID-birth/12negative-control acceptance. No comparative speedup is claimed.')
out = pathlib.Path(tempfile.mkdtemp(prefix='committed-presentation-borrow-progress-',dir=root/'artifacts/engine-product/N08'))/'result.json'
out.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
plan_path = root/'docs/development/ENGINE-PLAN.json'
plan = load(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('提交后呈现的控制器/动作/变形参数改为世界层即时只读借用，32角色每Tick的96次组件读取不再生成独立JSON观察副本；对外副本、提交边界、类型/数值校验与失败处理保持。世界借用和原有姿态/变形回归、20项会话/5项Player账本通过；修改前冻结程序与当前程序600Tick、601份完整呈现和Tick300/600完整物理保存一致。当前不开启原生分段计时的普通窗口结果及生命周期见最新绑定回执，保留既有提交/绘制采集，单窗口不计完整性能验收。')
task['implementation']['remaining'][0] = '依据当前普通入口窗口结果继续处理持续积压与呈现/主进程停顿，禁止将独立副本消除等同于性能资格。保持60Hz/100ms保护；完成全部负载/DPI/三次重复/真实呈现/输入/持续档案，保留已有失败和外部设备待验收项。'
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(out),status=record['status'],verification=record['verification'],window=record['window']),ensure_ascii=True))
