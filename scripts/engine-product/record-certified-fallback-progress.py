"""Bind ordinary fallback-work reduction, full fallback oracles and budget failures."""
import datetime
import hashlib
import json
import math
import pathlib
import shutil
import tempfile

root = pathlib.Path.cwd()
base = root / 'artifacts/engine-product/N08'
read = lambda p: json.loads(pathlib.Path(p).read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
contract = root / 'docs/development/contracts/N08-CERTIFIED-FALLBACK-WORK.json'
spec = read(contract)
snapshots = list(spec['sources'])
failed_checker = base / 'check-certified-fallback-work-before-bind-count-fix.mjs'
snapshots.append(dict(path='scripts/engine-product/check-certified-fallback-work.mjs', snapshot=str(failed_checker), sha256=sha(failed_checker)))
hashes, substitutions = {}, []


def bind(path, expected=None):
    path = pathlib.Path(path).resolve()
    actual = sha(path)
    if expected is not None and actual != expected:
        row = next((s for s in snapshots if pathlib.Path(s['path']).resolve() == path and s['sha256'] == expected), None)
        assert row, path
        substitutions.append(dict(source=str(path), snapshot=row['snapshot'], sha256=expected))
        path = pathlib.Path(row['snapshot']).resolve()
        actual = sha(path)
    assert expected is None or actual == expected, path
    hashes[str(path)] = actual
    return path


def gate(path, statuses, scope):
    path = bind(path)
    r = read(path)
    assert [c['status'] for c in r['cases']] == statuses
    assert len(r['failures']) == statuses.count('FAIL') and not r['skips'] and not r['changedInputs']
    assert r['status'] == ('FAIL' if 'FAIL' in statuses else 'PASS')
    for p, h in {**r['hashes'], **r.get('artifactHashes', {})}.items():
        bind(p, h)
    return dict(path=str(path), scope=scope, status=r['status'], cases=r['cases'])


gates = []
for path, statuses, scope in [
    ('artifacts/engine-functional/N08/certified-fallback-work/run-0QoLKS/result.json', ['FAIL']*2, 'INITIAL_COUNTER_ASSERTION_FAILURE_RETAINED'),
    ('artifacts/engine-functional/N08/certified-fallback-work/run-3xuRSG/result.json', ['PASS']*2, 'EXACT_BEFORE_CURRENT_TEN_LIFECYCLE_CASES_EACH'),
    ('artifacts/engine-functional/N08/certified-fallback-window/run-5N5eNC/result.json', ['PASS']*2, 'WHOLE_GAME_SCENE_PIXELS_AND_LIFECYCLE'),
    ('artifacts/engine-functional/N08/certified-fallback-multichunk/run-z6ries/result.json', ['PASS'], 'ORIGINAL_TEN_CASES_WITH_LARGE_CONTIGUOUS_FALLBACK'),
    ('artifacts/r10-architecture/P68-01/run-S2bsWa/result.json', ['PASS']*4, 'ARCHITECTURE_GUARD'),
    ('artifacts/engine-functional/N08/input-diagnostics-off/run-bEAZaz/result.json', ['PASS'], 'CURRENT_FIRST_120INPUT_COLLECTION_BUDGET_FAIL'),
    ('artifacts/engine-functional/N08/input-diagnostics-off/run-YqTv1N/result.json', ['PASS'], 'EXACT_BEFORE_120INPUT_COLLECTION_BUDGET_FAIL'),
    ('artifacts/engine-functional/N08/input-diagnostics-off/run-yTBGNh/result.json', ['PASS'], 'CURRENT_REPEAT_120INPUT_COLLECTION_BUDGET_FAIL'),
    ('artifacts/engine-functional/N08/studio-engine-profile-window/run-TKEcn3/result.json', ['PASS'], 'CURRENT_4200_CALLBACK_WINDOW_NOT_FULL_FRAME_QUALIFICATION'),
    ('artifacts/engine-functional/N08/studio-engine-profile-window/run-O6y7K3/result.json', ['PASS'], 'EXACT_BEFORE_SUSTAINED_CONTROL_AFTER_HIGH_REUSE_OBSERVATION'),
]:
    gates.append(gate(path, statuses, scope))
for case in gates[1]['cases']:
    r = case['details']
    assert len(r['cases']) == 10 and len(r['faults']) == len(r['allocationPattern'])+2
    assert r['allocated'] == r['deleted'] and r['ownedAfterClose'] == 0
before, current = [c['details']['work'] for c in gates[1]['cases']]
assert [r['segments'] for r in before] == [128,256,384,640]
assert [r['segments'] for r in current] == [0,0,128,256]
assert [r['queries'] for r in before] == [2,4,6,10]
assert [r['queries'] for r in current] == [0,0,2,4]
assert [r['binds'] for r in before] == [2,4,7,12]
assert [r['binds'] for r in current] == [0,0,3,6]
quality = gates[2]['cases'][0]['details']
assert quality['actualPngEqual'] and quality['pointerEqual'] and quality['devicePngEqual'] and quality['ownedAfterClose'] == 0
assert quality['asyncProbe']['unchangedComposedFrames'] == 2 and not quality['asyncProbe']['errors']
assert quality['asyncProbe']['readbacksBeforeReady'] == quality['asyncProbe']['blockingWaits'] == quality['asyncProbe']['ownedSyncs'] == 0
multi = gates[3]['cases'][0]['details']
assert len(multi['cases']) == 10 and multi['actualFieldsCompared'] == 3145728 and multi['multichunkFieldsCompared'] == 6291456
assert multi['multiPolls'] >= 2 and multi['ownedAfterClose'] == multi['blockingWaits'] == 0

for name in ['studio-engine-profile-prepared-QloUBW', 'input-composed-marker-prepared-0PDAxi', 'input-capture-page-prepared-ssp4gs', 'certified-fallback-control-kpj_i2dn', 'certified-fallback-sustained-control-fzceg49b']:
    r = read(bind(base/name/'prepared.json'))
    assert r['profile']['objects'] == 1198 and not r['installed'] and not r['activeClientReplaced']
    for key in ['sourceHashes', 'artifactHashes', 'projectHashes']:
        for p,h in r[key].items():
            bind(p,h)

inputs=[]
for name in ['input-capture-page-prepared-ssp4gs/capture-b5fKhp','certified-fallback-control-kpj_i2dn/capture-VZpGhs','input-capture-page-prepared-ssp4gs/capture-KpoStv']:
    folder=base/name
    raw=read(bind(folder/'result.json'))
    a=read(bind(folder/'input-latency-analysis.json'))
    assert a['status']=='COLLECTION_VALIDATED' and a['budget']=='FAIL' and a['upperBoundMs']['samples']==120
    assert len(a['negativeControls'])==5 and raw['retirement']==dict(checked=13,alive=[]) and raw['exit']['code']==0
    assert raw['sourcePreserved'] and raw['webglContext']['desynchronized'] is False and raw['webglContext']['preserveDrawingBuffer'] is True
    for p,h in a['hashes'].items():
        bind(p,h)
    inputs.append(dict(path=str(folder/'result.json'),analysis=a,retirement=raw['retirement']))
p95=[r['analysis']['upperBoundMs']['p95'] for r in inputs]
assert p95[0]<=p95[1]-5 and p95[2]<=p95[1]-5


def sustained(name):
    folder=base/name
    r=read(bind(folder/'result.json'))
    assert len(r['negativeControls'])==12 and r['retirement']==dict(checked=13,alive=[]) and r['exit']['code']==0
    assert r['pause']['afterHold']['tick']==r['pause']['tick'] and r['sourcePreserved']
    d=r['draws'];assert len(d['frames'])==4200 and d['failedDraws']==0
    rows=d['frames'][600:4200];fresh=[v for v in rows if not v['reusedPixels']]
    gaps=sorted(b['drawStartMs']-a['drawStartMs'] for a,b in zip(fresh,fresh[1:]))
    lag=sorted(v['committedThrough']-v['tick'] for v in fresh)
    derived=dict(window='original callbacks601..4200',callbacks=len(rows),nonReusedCallbacks=len(fresh),reusedCallbacks=len(rows)-len(fresh),
        nonReusedCallbackRate=(len(fresh)-1)*1000/(fresh[-1]['drawStartMs']-fresh[0]['drawStartMs']),
        nonReusedCallbackGapP95Ms=gaps[math.ceil(len(gaps)*.95)-1],frontierLagTickP95=lag[math.ceil(len(lag)*.95)-1],
        scope='CPU draw callbacks only, not hardware presents or complete GPU frames')
    bind(folder/'workbench.png')
    return dict(raw=str(folder/'result.json'),measurement=r['measurement'],pause=r['pause'],retirement=r['retirement'],negativeControls=r['negativeControls'],derived=derived)


sustained_current=sustained('studio-engine-profile-prepared-QloUBW/capture-pm2tVa')
sustained_before=sustained('certified-fallback-sustained-control-fzceg49b/capture-HZ6bEw')
checks=read(bind(base/'certified-fallback-checks.json'))
assert all(v==0 for v in checks.values())
diagnosis=read(bind(base/'current-renderer-review-6p7q43i2/result.json'))
for p,h in diagnosis['bindings'].items():
    bind(p,h)
for path in [contract, pathlib.Path(__file__),root/'studio/electron/renderer/selected-skin-output-pool.ts']:
    bind(path)
record=dict(identity='n08-certified-fallback-work-progress/1',status='ORDINARY_FALLBACK_ONLY_WORK_DEFERRED_INPUT_STILL_OVER_BUDGET',qualification='NOT_RUN',
    createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),contract=str(contract),gates=gates,work=dict(before=before,current=current),
    inputP95Ms=p95,inputs=inputs,sustained=dict(current=sustained_current,exactBefore=sustained_before),checks=checks,
    retention='Both current input P95 values exceed original100ms but are at least5ms below adjacent exact-before control, satisfying predeclared retention condition. Retain work reduction without claiming completed latency or complete-frame qualification.',
    failures=['Initial work checker counted only restore binds on CPU fallback and omitted the real arena-read bind. Both cases failed; exact checker and raw results preserved. Corrected observer expectation to include the required extra read binding; production unchanged.'],
    findings=[
        'Contiguous successful certificate path allocates zero CPU fallback segment records instead of128 and avoids two COPY binding queries and two restore binds. No new GL cache or state ownership assumption.',
        'Budget fallback and valid-uncertain certificate retain full CPU readback and exact bounds. Invalid/silent output still rejects. Original10 cases each before/current, foreign non-null COPY binding preservation, original allocation failure set and device rebuild pass.',
        'Large contiguous CPU fallback compares6291456 fields plus3145728 original fields, retains all10 original async cases, yields across chunks without partial publication, and retires all resources.',
        'Game/Scene complete PNG,pointer,5200msidle,pending retained picture,resize/device andzeroGPUowners pass. Current sustained screenshot inspected; static PNG does not establish absence of temporal flicker.',
        'Current sustained raw reused count387 versus original3 prompted extra matched-source control. Warm non-reused CPU callback rates41.08 versus40.09/sec and gaps43.7 versus49.9ms do not show lower fresh callback throughput, but frontier lagP95 is2 versus1 ticks. Preserve all measurements; no full-frame qualification or causal sustained speedup claim.',
    ],next='Continue input100ms and full-frame16.7ms qualification, especially input critical path and publication frontier lag. Keep native60Hz authority, all validation, original workload and stable no-flicker presentation; external listening/heap privilege deferrals remain.',
    sourceSubstitutions=substitutions,hashes=hashes)
out=pathlib.Path(tempfile.mkdtemp(prefix='certified-fallback-progress-',dir=base))/'result.json'
out.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path)
task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
assert not any('certified-fallback-progress-' in p for p in task['evidence'])
shutil.copyfile(plan_path,out.parent/'ENGINE-PLAN.before.json')
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('普通连续动画输出改为仅在CPU回退时构建分块并保存读写绑定：128部件证书成功时分块128→0、查询2→0、恢复绑定2→0。原生产生命周期各10项、非空外部绑定、Game/Scene完整像素/输入/静止/设备/回收通过；大连续缓冲区多块回退6291456字段及原3145728字段一致，10原异步项通过。首次计数断言漏算回退实际读取绑定的失败保留。普通输入候选108.3071ms、相邻原版114.7917ms、候选复测104.5988ms，满足双轮至少5ms收益条件而均FAIL100ms。当前持续5651提交/4200回调约59.9992Hz，回调P95 9.5ms、间隔35ms；复用387次促成原版额外持续对照，暖非复用回调41.08对40.09次/秒，但前沿Tick落后P95为2对1，差异如实保留。暂停、12负控及各13进程回收通过；保持N08-02资格NOT_RUN。')
task['implementation']['remaining'][0]='继续解决普通输入100ms与完整帧16.7ms预算：当前两轮108.3071/104.5988ms、相邻原版114.7917ms仍FAIL。已消除证书成功路径的回退分块与空状态作用域；持续窗非复用回调约41.08Hz，前沿Tick落后P95=2，不等于完整呈现通过。沿输入关键路径/发布前沿继续优化，保持全量校验、普通负载、60Hz权威Tick、RAF-only、两次0/4ms预检和无闪烁配置；全预设/重复/完整帧/设备资格未完成。'
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(out),boundFiles=len(hashes),gates=len(gates),p95=p95,status=record['status'])))
