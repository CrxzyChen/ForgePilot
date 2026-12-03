"""Bind driver diagnosis and ordinary alpha-location reuse without input acceptance."""
import datetime
import hashlib
import json
import pathlib
import shutil
import tempfile

root = pathlib.Path.cwd()
base = root / 'artifacts/engine-product/N08'
read = lambda p: json.loads(pathlib.Path(p).read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
spec_path = root / 'docs/development/contracts/N08-ALPHA-UNIFORM-LOCATION.json'
spec = read(spec_path)
snapshots = list(spec['sources'])
for source, name in [
    ('scripts/engine-product/input-driver-checks.mjs', 'input-driver-checks-before-hook-syntax-fix.mjs'),
    ('scripts/engine-product/input-driver-checks.mjs', 'input-driver-checks-build-wrapper.mjs'),
    ('scripts/engine-product/input-driver-checks.mjs', 'input-driver-checks-before-transform-return-fix.mjs'),
    ('scripts/engine-product/check-alpha-uniform-location.mjs', 'alpha-location-check-before-pass-count-fix.mjs'),
]:
    p = base / name
    snapshots.append(dict(path=source, snapshot=str(p), sha256=sha(p)))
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
    return dict(path=str(path), status=r['status'], scope=scope, cases=r['cases'])


gates = []
for path, statuses, scope in [
    ('artifacts/engine-functional/N08/input-driver-checks/run-6BACq7/result.json', ['FAIL'], 'BEFORE_PRODUCTION_CHANGE_INCOMPLETE_DIAGNOSTIC'),
    ('artifacts/engine-functional/N08/input-driver-checks/run-U7sQJq/result.json', ['PASS'], 'BEFORE_PRODUCTION_CHANGE_COMPLETE_DIAGNOSTIC'),
    ('artifacts/engine-functional/N08/alpha-uniform-location/run-vtOZmd/result.json', ['FAIL','PASS'], 'CURRENT_PRODUCTION_INITIAL_ANALYZER_ASSUMPTION_FAILURE'),
    ('artifacts/engine-functional/N08/alpha-uniform-location/run-NzXH7z/result.json', ['PASS','PASS'], 'CURRENT_PRODUCTION_ACTUAL_VIEWPORT'),
    ('artifacts/engine-functional/R15/studio-main-draw-state-gpu/run-zJK7Ra/result.json', ['PASS'], 'CURRENT_ORIGINAL_MAIN_STATE_ASSERTIONS'),
    ('artifacts/engine-functional/R15/studio-gl-validation-ledger-gpu/run-Q2qjuK/result.json', ['PASS'], 'CURRENT_ORIGINAL_LEDGER_ASSERTIONS'),
    ('artifacts/r10-architecture/P68-01/run-yOzQun/result.json', ['PASS']*4, 'CURRENT_ARCHITECTURE_GUARD'),
    ('artifacts/engine-functional/N08/input-diagnostics-off/run-e2kITb/result.json', ['PASS'], 'CURRENT_FIRST_INPUT_COLLECTION_BUDGET_FAIL'),
    ('artifacts/engine-functional/N08/input-diagnostics-off/run-pCZBdu/result.json', ['PASS'], 'EXACT_BEFORE_CONTROL_COLLECTION_BUDGET_FAIL'),
    ('artifacts/engine-functional/N08/input-diagnostics-off/run-Apl6dC/result.json', ['PASS'], 'CURRENT_REPEAT_INPUT_COLLECTION_BUDGET_FAIL'),
    ('artifacts/engine-functional/N08/studio-engine-profile-window/run-fDGM2C/result.json', ['PASS'], 'CURRENT_SUSTAINED_NOT_FULL_FRAME_QUALIFICATION'),
]:
    gates.append(gate(path, statuses, scope))
assert len(gates[4]['cases'][0]['details']['cases']) == 16
assert gates[4]['cases'][0]['details']['ownedAfterTeardown'] == gates[5]['cases'][0]['details']['ownedAfterTeardown'] == 0
work = gates[3]['cases'][0]['details']
assert work['warmChecks'] == dict(before=3, current=2, scene=2)
assert work['newWarmAdmissions']['before'] == work['warmPasses']['before']
assert work['newWarmAdmissions']['current'] == work['newWarmAdmissions']['scene'] == 0
assert work['actualPngEqual'] and work['pointerEqual'] and work['devicePngEqual'] and work['ownedAfterClose'] == 0
assert work['asyncProbe']['unchangedComposedFrames'] == 2 and work['asyncProbe']['errors'] == []

for folder in ['studio-engine-profile-prepared-ApSeh3','input-composed-marker-prepared-F5Y12W','input-capture-page-prepared-1cgXqm',
               'studio-engine-profile-prepared-ws2eMZ','input-composed-marker-prepared-V5YsE2','input-capture-page-prepared-XXyB1t',
               'studio-engine-profile-prepared-7A4Bjb','input-composed-marker-prepared-cfjvey','input-capture-page-prepared-Yx0y65','alpha-location-control-uuhx0fr_']:
    p = bind(base / folder / 'prepared.json')
    r = read(p)
    assert r['profile']['objects'] == 1198 and not r['installed'] and not r['activeClientReplaced']
    for key in ['sourceHashes','artifactHashes','projectHashes']:
        for path, h in r[key].items():
            bind(path, h)
diagnostic_base = base / 'input-capture-page-prepared-XXyB1t/capture-KgEEIg'
analyses = {}
for name in ['input-driver-checks-analysis.json','input-renderer-blocks-analysis.json','current-queue-input-validation.json','original-event-projection/current-presentation-queue-analysis.json']:
    p = bind(diagnostic_base / name)
    r = read(p)
    for source, h in r['hashes'].items():
        bind(source, h)
    analyses[name] = r
driver = analyses['input-driver-checks-analysis.json']
assert len(driver['calls']) == 3195 and len(driver['negativeControls']) == 9
assert len(analyses['input-renderer-blocks-analysis.json']['negativeControls']) == 9
assert len(analyses['input-renderer-blocks-analysis.json']['originalNegativeControls']) == 14
assert len(analyses['current-queue-input-validation.json']['negativeControls']) == 5
diag = read(diagnostic_base / 'result.json')
assert diag['retirement'] == dict(checked=13, alive=[]) and diag['exit'] == dict(code=0, signal=None)
failed_path = bind(base / 'input-capture-page-prepared-1cgXqm/capture-fEQpYL/result.json')
failed = read(failed_path)
assert failed['status'] == 'FAIL' and len(failed['inputs']) == 120 and failed['cleanupExit'] == dict(code=0, signal=None)
assert {r[0] for r in failed['driverChecks']['rows']} == {2, 3}
retired = read(bind(failed_path.parent / 'separate-retirement.json'))
bind(retired['source'], retired['sourceSha256'])
assert retired['checked'] == 13 and retired['alive'] == []

inputs = []
for folder, scope in [('input-capture-page-prepared-Yx0y65/capture-yS7Azr','CURRENT_FIRST'),('alpha-location-control-uuhx0fr_/capture-YRjLQ5','EXACT_BEFORE_CONTROL'),('input-capture-page-prepared-Yx0y65/capture-7fINRp','CURRENT_REPEAT')]:
    p = bind(base / folder / 'input-latency-analysis.json')
    r = read(p)
    assert r['status'] == 'COLLECTION_VALIDATED' and r['budget'] == 'FAIL' and r['upperBoundMs']['samples'] == 120 and len(r['negativeControls']) == 5
    for source, h in r['hashes'].items():
        bind(source, h)
    raw = read(bind(base / folder / 'result.json'))
    assert raw['retirement'] == dict(checked=13, alive=[]) and raw['exit'] == dict(code=0, signal=None)
    assert raw['webglContext']['desynchronized'] is False and raw['webglContext']['preserveDrawingBuffer'] is True
    inputs.append(dict(scope=scope, analysis={k:v for k,v in r.items() if k != 'hashes'}))
p95 = [r['analysis']['upperBoundMs']['p95'] for r in inputs]
assert not all(p95[i] >= p95[1]+5 for i in [0, 2])
sustained_base = base / 'studio-engine-profile-prepared-7A4Bjb/capture-tWakRd'
sustained = read(bind(sustained_base / 'result.json'))
assert sustained['status'] == 'PASS' and len(sustained['draws']['frames']) == 4200
assert sustained['pause']['tick'] == sustained['pause']['afterHold']['tick'] == 5767
assert sustained['retirement'] == dict(checked=13, alive=[]) and len(sustained['negativeControls']) == 12
assert sustained['exit'] == dict(code=0, signal=None)
for name in ['ledger.json','workbench.png']:
    bind(sustained_base / name)
checks = read(bind(base / 'alpha-location-checks.json'))
assert checks == dict(types=0, lint=0, guard=0)
contracts = ['docs/development/contracts/N08-INPUT-DRIVER-CHECKS.json',str(spec_path),'docs/development/contracts/N08-ALPHA-LOCATION-ORDINARY-PAIR.json']
for p in contracts + [__file__, 'scripts/engine-product/input-driver-checks.mjs', 'scripts/engine-product/check-alpha-uniform-location.mjs']:
    bind(p)
for p in base.glob('input-driver-checks*.log'):
    bind(p)
for p in base.glob('alpha-location-*.log'):
    if p.name != 'alpha-location-progress.log':
        bind(p)
for row in snapshots:
    bind(row['snapshot'], row['sha256'])
for folder in base.glob('input-driver-checks-adapter-*'):
    for p in folder.iterdir():
        if p.is_file():
            bind(p)
record = dict(
    identity='n08-alpha-uniform-location-progress/1',status='ORDINARY_WARM_SIGNATURE_REUSE_DELIVERED_INPUT_STILL_OVER_BUDGET',qualification='NOT_RUN',
    createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(), previous='artifacts/engine-product/N08/input-renderer-blocks-progress-fa16dcfa/result.json',
    contracts=contracts,gates=gates,driverDiagnostic=driver['summary'],driverNegativeControls=driver['negativeControls'],work=work,inputs=inputs,
    sustained=dict(raw=str(sustained_base / 'result.json'),measurement=sustained['measurement'],pause=sustained['pause'],retirement=sustained['retirement']),checks=checks,
    failures=[
        'Initial driver builder contained a TypeScript type in emitted JavaScript and failed before launching. Exact script and log retained; removed only that type.',
        'First complete120-input driver capture observed only roles2/3 because two transform branches did not return modified code. GateFAIL and all raw samples retained,separate birth-checked13-process retirement. Fixed transform return,rebuilt and reran all roles; no missing calls treated aszero.',
        'Initial alpha-window assertion assumed one draw between snapshots. Actual before3/current2 warm checks already matched,but baseline admission delta was2. PreservedFAIL; added actual completed-pass counter and proved one new admission per original pass versuszero current,without changing production or original pixel/lifecycle assertions.',
        'All three ordinary120-input collections fail100ms:current132.6071,control107.2508,currentrepeat103.2215ms. Do not report latest-only success or causal improvement. Frozen two-round regression condition did not trigger; retain verified redundant-work correction only.',
    ],
    findings=[
        'All3195 existing GL error calls measured:main-state1998 for666frames,main fence666,animation fence177,certificate354. Wall P95 respectively0.4,1.4,1.7,0.2ms. Input commit-to-publication driver occupancy P954ms versus total40ms. Driver calls do not explain the entire waiting interval and cannot be removed indiscriminately.',
        'uAlphaBlend was uniquely queried every pass,creating a fresh location identity and bypassing the existing WeakMap signature ledger. The ordinary renderer now owns its nullable location with the program,matching other uniform fields. Warm Game/Scene checks3to2,new signature admissions1to0 per pass; all numeric/type/program/lifecycle checks remain.',
        'Actual whole-window frozen/current PNG,pointer,Scene picking,5200msidle,device restore,pending whole-picture retention andzeroGPUownership pass. Original main-state16 assertions and original ledger tests pass. Types,lint and architecture4cases pass.',
        'Current mixed sustained window4200callbacks/5767commits,59.9990355Hz,simulationP954.3213ms,CPUcallback10.4ms,startcadence35.8ms. Pause holds5767,12negative controls and13normalretirements pass; complete GPU/compositor frame qualification remains unproven.',
        'Sustained screenshot inspected:Studio shell andneutral mixed scene intact. No static screenshot claim about temporal flicker; preserve user-confirmed synchronized context,preserved buffer,RAF-only publication andtwo0/4mschecks.',
    ],
    next='Continue the unresolved input and complete-frame budgets using the full critical path. The current driver trace bounds direct getError occupancy,so do not equate remaining waits with GPU execution or delete boundary checks. Keep all120 samples per run,actual ordinary-entry workload and no-flicker presentation. N06 listening and N08-01 heap-privilege deferrals remain.',
    sourceSubstitutions=substitutions,hashes=hashes,
)
out = pathlib.Path(tempfile.mkdtemp(prefix='alpha-location-progress-',dir=base)) / 'result.json'
out.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
plan_path = root / 'docs/development/ENGINE-PLAN.json'
plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
assert not any('alpha-location-progress-' in p for p in task['evidence'])
shutil.copyfile(plan_path,out.parent/'ENGINE-PLAN.before.json')
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('测量3195次现有GL校验调用并修正普通uAlphaBlend位置每帧重查导致的准入缓存失效：暖Game/Scene校验3→2次、每pass新增准入1→0，完整像素/输入/静止/设备/回收、原绘制16项和ledger检查及types/lint/架构4项通过。保留诊断脚本语法、未返回两类转换、快照间多pass计数假设三项失败。普通输入当前132.6071ms、相邻原构建107.2508ms、当前复测103.2215ms均FAIL100ms，不宣称延迟改善；未触发预设双轮退化条件，保留实证重复工作修正。当前持续4200回调/5767提交约59.999Hz，CPU回调P95 10.4ms、间隔35.8ms，暂停保持、12负控和13回收通过；N08-02资格仍NOT_RUN。')
task['implementation']['remaining'][0] = '继续解决普通输入与完整帧预算：当前两轮132.6071/103.2215ms、相邻冻结对照107.2508ms均FAIL100ms。已复用uAlphaBlend位置消除每帧额外准入，不能据此宣称延迟改善。驱动诊断显示提交到发布getError占用P95 4ms、整体40ms；继续分析完整关键路径及CPU准备/调度/合成，不能把未观测时间当GPU或删除校验。保持普通负载、原预算、RAF-only和无闪烁配置；全预设/重复/完整帧/设备资格未完成。'
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(out),boundFiles=len(hashes),gates=len(gates),p95=p95,status=record['status'])))
