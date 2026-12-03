"""Bind stateless pose layout delivery to current functional and ordinary-window evidence."""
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
window_gate, studio_build, player_build = sys.argv[2:5]
hashes = {}

def include(p):
    hashes[str(p)] = sha(p)

def bind(mapping):
    for p, expected in mapping.items():
        assert sha(p) == expected, p
        include(p)

def gate(p, count, expected='PASS'):
    result = load(p)
    assert result['status'] == expected and len(result['cases']) == count
    assert result['changedInputs'] == result['skips'] == []
    assert len(result['failures']) == (1 if expected == 'FAIL' else 0)
    assert all(c['status'] == expected for c in result['cases'])
    bind(result['hashes']); bind(result.get('artifactHashes', {})); include(p)
    return result

decoder_path = 'artifacts/engine-functional/N08/native-pose-layout-decoder/run-ol4suC/result.json'
delivery_path = 'artifacts/engine-functional/N08/native-pose-layout-delivery/run-zeRrYc/result.json'
decoder = gate(decoder_path, 3)
delivery = gate(delivery_path, 3)
assert decoder['cases'][2]['details']['negativeControls'] == 43
assert delivery['cases'][1]['details']['negativeControls'] == 8
original_delivery = 'artifacts/engine-functional/N08/advance-controller-delivery/run-wv13IU/result.json'
original_process = 'artifacts/engine-functional/N08/advance-controller-process/run-kbLIo2/result.json'
gate(original_delivery, 3); gate(original_process, 1)
gate('artifacts/r10-architecture/P68-01/run-g13KCh/result.json', 4)
gate('artifacts/r10-architecture/P66-01/run-Ro8cWQ/result.json', 4)
composition_path = 'artifacts/r10-architecture/P67-03/run-T03gHD/result.json'
gate(composition_path, 4)

build_tests = []
for p in [studio_build, player_build]:
    build = load(p)
    assert build['status'] == 'PASS' and build['changedInputs'] == []
    bind(build['hashes']); bind(build['binaries']); include(p)
    for run in build['runs']:
        assert run['status'] == 'PASS' and run['exit'] == 0
        assert sha(run['log']) == run['logHash']
        include(run['log'])
        build_tests.extend(re.findall(r'test result: ok\. (\d+) passed; 0 failed; 0 ignored;', pathlib.Path(run['log']).read_text(encoding='utf8')))
assert build_tests == ['23', '5']
for name, count in [('session-tests',23), ('process-tests',16)]:
    p = root / f'artifacts/engine-product/N08/native-pose-layout-{name}.log'
    assert re.findall(r'test result: ok\. (\d+) passed; 0 failed; 0 ignored;', p.read_text(encoding='utf8')) == [str(count)]
    include(p)
for name in ['typecheck-final','decoder-lint-final','integration-lint','delivery-lint-final','guard','host','debug-build',
             'decoder-current-tests','delivery-current-tests','original-compound-current-tests','original-process-current-negative',
             'host-current','composition-current','rust-current']:
    include(root / f'artifacts/engine-product/N08/native-pose-layout-{name}.log')

contract_path = 'docs/development/contracts/N08-NATIVE-POSE-LAYOUT.json'
contract = load(contract_path); before = load(contract['before'])
snapshots = {str(pathlib.Path(r['source']).resolve()).lower(): r for r in before['sources']}
for row in before['sources']:
    assert sha(row['snapshot']) == row['sha256']; include(row['snapshot'])
include(contract_path); include(contract['before']); include(before['probe'])
baseline_path = pathlib.Path(contract['before']).parent / 'rust-baseline.json'
baseline = load(baseline_path)
assert sha(baseline['report']) == baseline['sha256']
assert baseline['counts'] == dict(passed=1060,failed=0,ignored=131,filtered=0)
assert len(baseline['ignored']) == 131 and baseline['originalLibraryCoverage'] == 261
for row in baseline['snapshots']:
    assert sha(row['snapshot']) == row['sha256']; include(row['snapshot'])
for p, expected in load(baseline['report'])['hashes'].items():
    if sha(p) == expected:
        include(p)
    else:
        row = snapshots[str(pathlib.Path(p).resolve()).lower()]
        assert row['sha256'] == expected
include(baseline_path); include(baseline['report'])
for name in ['decoder-first.ts','decoder-check-first.mjs']:
    include(pathlib.Path(contract['before']).parent / name)

rust_path = 'artifacts/r10-architecture/rust-regression/run-fIxbXM/result.json'
rust = load(rust_path)
assert rust['status'] == 'PASS' and rust['changedInputs'] == []
bind(rust['hashes']); bind(rust['binaries']); include(rust_path)
counts = {k:sum(s[k] for r in rust['runs'] for s in r['summaries']) for k in ['passed','failed','ignored','filtered']}
assert counts == dict(passed=1063,failed=0,ignored=131,filtered=0)
assert len(rust['ignored']) == 131 and all(r['exit'] == 0 for r in rust['runs'])
assert len(rust['baselineCoverage']) == 261 and all(c['status']=='PASS' for c in rust['baselineCoverage'])
for run in rust['runs']: include(run['log'])
initial_composition_path = 'artifacts/r10-architecture/P67-03/run-qsoJwC/result.json'
initial_composition = load(initial_composition_path)
assert initial_composition['status'] == 'FAIL' and len(initial_composition['failures']) == 2
assert initial_composition['skips'] == initial_composition['changedInputs'] == []
assert [c['status'] for c in initial_composition['cases']] == ['PASS','FAIL','FAIL','PASS']
assert all('Rust regression inputs changed' in c['error'] for c in initial_composition['cases'] if c['status']=='FAIL')
archived_binaries = {}
for name in ['verified-layout-game-runtime.exe','baseline-ai-game-player.exe']:
    p = pathlib.Path(contract['before']).parent / (name+'.json'); row=load(p)
    assert sha(row['snapshot']) == row['sha256']; include(p); include(row['snapshot'])
    archived_binaries[str(pathlib.Path(row['source']).resolve()).lower()] = row
for p, expected in initial_composition['hashes'].items():
    if sha(p) == expected: include(p)
    else: assert archived_binaries[str(pathlib.Path(p).resolve()).lower()]['sha256'] == expected
include(initial_composition_path)
include('artifacts/engine-product/N08/native-pose-layout-composition.log')
readiness_contract_path = 'docs/development/contracts/N08-WINDOW-METADATA-READINESS.json'
readiness_contract = load(readiness_contract_path); readiness_before = load(readiness_contract['before'])
old_collector = {}
for row in readiness_before['sources']:
    assert sha(row['snapshot']) == row['sha256']; include(row['snapshot'])
    old_collector[str(pathlib.Path(row['source']).resolve()).lower()] = row
startup_gate = load(readiness_before['failedGate'])
assert startup_gate['status'] == 'FAIL' and len(startup_gate['failures']) == 1
assert startup_gate['skips'] == startup_gate['changedInputs'] == []
for p, expected in startup_gate['hashes'].items():
    if sha(p) == expected: include(p)
    else: assert old_collector[str(pathlib.Path(p).resolve()).lower()]['sha256'] == expected
bind(startup_gate['artifactHashes'])
for p in [readiness_contract_path,readiness_contract['before'],readiness_before['failedGate'],readiness_before['capture']]: include(p)
startup_raw = load(readiness_before['capture'])
assert 'ENOENT' in startup_raw['error'] and 'geometry.json' in startup_raw['error'] and 'initial' not in startup_raw
assert startup_raw['cleanupExit'] == dict(code=0,signal=None)

def stats(values):
    values = sorted(values)
    assert values
    return dict(count=len(values),minimum=min(values),p50=values[math.ceil(len(values)*.5)-1],
                p95=values[math.ceil(len(values)*.95)-1],maximum=max(values))

rows = delivery['cases'][0]['details']['rows']
assert len(rows) == 64 and [r['tick'] for r in rows] == list(range(1,65))
assert all(r['formatOnlyRetryPreservesExactAdvance'] for r in rows)
assert {r['nativeV1CompoundBytes']-r['nativeV2CompoundBytes'] for r in rows} == {101815}
wire = dict(scope='Actual native pipe receivedBytes deltas, including framing. Version1 is a format-only retry of the same committed request; exact advance receipt and numerical bytes preserved.',
            version1=stats(r['nativeV1CompoundBytes'] for r in rows),version2=stats(r['nativeV2CompoundBytes'] for r in rows),
            savedPerReply=101815,relativeReductionAtMedian=101815/stats(r['nativeV1CompoundBytes'] for r in rows)['p50'])
raw = load(folder/'result.json')
gate(window_gate, 1, raw['status'])
assert not raw['metadataReadiness']['terminal'] and all(f['exists'] for f in raw['metadataReadiness']['files'])
ledger = load(folder/'ledger.json')['report']
assert ledger['status'] == ledger['completionClock']['status'] == 'COMPLETE'
assert ledger['omitted'] == ledger['completionClock']['omitted'] == 0
assert raw['cleanupExit'] == dict(code=0,signal=None) and not raw.get('forcedCleanup')
clock = {c['tick']:int(c['completedAtNs']) for c in ledger['completionClock']['commits']}
last_tick = max(clock)
assert sorted(clock) == list(range(1,last_tick+1))
assert last_tick > 2
playback = dict(firstTick=2,lastTick=last_tick,intervals=last_tick-2,elapsedMs=(clock[last_tick]-clock[2])/1e6,
                hertz=(last_tick-2)*1e9/(clock[last_tick]-clock[2]),
                intervalsMs=stats((clock[t]-clock[t-1])/1e6 for t in range(3,last_tick+1)),
                simulationMs=stats(c['simulationMs'] for c in ledger['commits'] if c['tick']>=2),
                scope='Exclude paused bootstrapTick1. Native completion cadence is not simulation CPU or displayed frames.')
for p in [__file__,folder/'result.json',folder/'ledger.json',folder.parent/'prepared.json']:
    include(p)
if raw['status'] == 'FAIL': include(folder/'failure.png')
scene_path = folder.parent/'fixture/mixed/scenes/main.game.json'
scene = load(scene_path)
assert len(scene['objects']) == 1198
for kind in ['animation:controller','animation:action-state','animation:deformation-parameters']:
    components = [c for o in scene['objects'] for c in o['components'] if c['type'] == kind]
    assert len(components) == 32 and all(c['enabled'] for c in components)
include(scene_path)
record = dict(identity='n08-native-pose-layout-progress/1',status='STATELESS_LAYOUT_DELIVERY_VERIFIED',qualification='NOT_RUN',
    implementation='Explicit version2 combined pose delivery factors exact static metadata once per packet-local semantic layout. Native compares borrowed keys before cloning; TS copies and hashes bounded metadata then runs original complete numeric/catalog/identity admission. Original SDK/manifest/authoritative receipt, cold and separate version1 delivery, failure and retry semantics retained. No persistent cache or fallback.',
    wire=wire,
    verification=dict(decoder=decoder_path,delivery=delivery_path,originalDelivery=original_delivery,originalProcess=original_process,
        rustBefore=dict(passed=1060,failed=0,ignored=131,originalLibraryCoverage=261,scope='Before implementation only; explicit ignored device cases remain unaccepted.'),
        currentRust=dict(report=rust_path,**counts,originalLibraryCoverage=261),composition=composition_path,
        currentNativeSessionTests=23,currentProcessTests=16,currentPlayerLedgerTests=5,decoderNegativeControls=43,realLayoutNegativeControls=8,
        equality='64Ticks32actors versus frozen prechange process, full render/audio/UI and complete physical saves; explicit1/2 complete numerical bytes and headers equal. Original Worker64Tick comparison and11 malformed compound controls retained.'),
    window=dict(gate=window_gate,status=raw['status'],progress=raw.get('progress'),overload=raw.get('failedRuntime',{}).get('hostScheduleOverload'),
        ledgerStatus=ledger['status'],commits=len(ledger['commits']),omitted=ledger['omitted'],cleanup=raw['cleanupExit']),
    playback=playback,
    visualInspection='Actual failure.png inspected: complete neutral grid and blue actors, Combined151 atTick152, paused; no missing-resource placeholder.',
    originalFailure=dict(report=initial_composition_path,passed=2,failed=2,reason='Two cases rejected stale prechange Rust evidence. Current full Rust receipt and subsequent4/4 composition check pass; original rejection retained.'),
    startupFailure=dict(report=readiness_before['failedGate'],reason='Collector read geometry before ready-to-show output. No runtime.start or performance samples. Bounded cold metadata wait added; original geometry/ownership assertions retained.',currentReadiness=raw['metadataReadiness']),
    limitations=['Wire size and functional checks do not establish timing or allocator qualification.',
        'Ordinary window uses unchanged workload,60Hz/100ms protection and existing commit/draw collectors; no native cost tracing. One window is not repeated workload/DPI/GPU/input/long-run acceptance.',
        'Hearing remains deferred; heap sampling awaits an actual elevated terminal; previous memory failure and device holds remain.'],hashes=hashes)
if raw['status']=='FAIL':
    record['limitations'].append('Ordinary window failed before final PID-birth retirement and12 negative controls; cleanup exit0 is not full lifecycle acceptance.')
out = pathlib.Path(tempfile.mkdtemp(prefix='native-pose-layout-progress-',dir=root/'artifacts/engine-product/N08'))/'result.json'
plan_path = root/'docs/development/ENGINE-PLAN.json'; plan = load(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
assert not any('native-pose-layout-progress-' in p for p in task['evidence'])
out.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('普通合并请求显式采用逐包姿态布局去重：32角色64Tick实际管道每份回执减少101815字节（中位158605降至56790），完整数值、呈现、物理保存及同提交回执的格式重试一致。43项解码负例、8项真实回执损坏、原有Worker/提交后编码失败回归、23项会话/16项进程/5项Player账本通过。原有全量数值与身份校验保持，无跨包缓存或静默回退；当前普通窗口结果见绑定回执，字节数不代替性能验收。')
task['implementation']['remaining'][0] = '依据最新普通入口窗口继续定位持续积压与呈现/主进程停顿；布局去重的实际传输量下降不等于性能资格。保持60Hz/100ms保护，完成全部负载/DPI/三次重复/真实呈现/输入/持续档案，保留原有失败和外部设备待验收。'
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(out),status=record['status'],wire=wire,window=record['window'],playback=playback),ensure_ascii=True))
