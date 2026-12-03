"""Bind the co-located schedule candidate, actual failures and unfinished qualification."""
from pathlib import Path
import datetime, hashlib, json, re, shutil, sys, tempfile

root = Path.cwd()
base = root / 'artifacts/engine-product/N08'
read = lambda p: json.loads(Path(p).read_text(encoding='utf-8-sig'))
cache = {}
def sha(p):
    p = Path(p).resolve()
    key = (str(p), p.stat().st_size, p.stat().st_mtime_ns)
    if key not in cache:
        cache[key] = hashlib.sha256(p.read_bytes()).hexdigest()
    return cache[key]

if len(sys.argv) == 3 and sys.argv[1] == 'verify':
    path = Path(sys.argv[2]).resolve()
    record = read(path)
    aliases = {(a['original'], a['sha256']): a['snapshot'] for a in record['planSnapshots']}
    for p, h in record['hashes'].items():
        target = aliases.get((p, h), p)
        assert sha(target) == h, target
    text = (base / 'session-schedule-planning.log').read_text(encoding='utf-8-sig')
    planning = json.JSONDecoder().raw_decode(text[text.index('{'):])[0]
    assert planning['status'] == 'PASS_PLAN_AND_ISOLATION'
    assert (planning['tasks'], planning['acceptance'], planning['accepted']) == (27, 81, 20)
    result = dict(identity='n08-session-schedule-final-verification/1', status=record['status'],
        progress=str(path), progressSha256=sha(path), verifiedBindings=len(record['hashes']),
        productionChanged=True, productionAdopted=True, currentRuntime=record['runtime'],
        qualification='NOT_RUN', planning=planning,
        currentPlanSha256=sha(root/'docs/development/ENGINE-PLAN.json'),
        remaining=record['next'])
    target = base/'session-schedule-final-verification.json'
    target.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps(dict(result=str(target), bindings=len(record['hashes']), status=result['status'])))
    sys.exit(0)

assert len(sys.argv) == 3, 'Pass the completed input and ordinary window capture results.'
hashes, historical = {}, []
def bind(p):
    p = Path(p).resolve()
    h = sha(p)
    assert str(p) not in hashes or hashes[str(p)] == h, p
    hashes[str(p)] = h
    return p
def bound(p):
    return read(bind(p))

contracts = [bound(root/'docs/development/contracts'/name) for name in
    ['N08-SESSION-SCHEDULE.json', 'N08-SESSION-SCHEDULE-RETIREMENT.json',
     'N08-SESSION-SCHEDULE-PACING-DIAGNOSTIC.json']]
aliases = {}
for contract in contracts:
    for row in contract['snapshots']:
        assert sha(row['snapshot']) == row['sha256']
        aliases[(str(Path(row['source']).resolve()), row['sha256'])] = row['snapshot']
        bind(row['snapshot'])
    for p, h in contract.get('evidence', {}).items():
        assert sha(p) == h, p
        bind(p)
def verify(entries):
    for p, h in entries.items():
        original = str(Path(p).resolve())
        target = original if sha(original) == h else aliases.get((original, h))
        assert target and sha(target) == h, original
        bind(target)
        if target != original:
            historical.append(dict(original=original, sha256=h, snapshot=target))
def gate(path, count, status='PASS'):
    value = bound(path)
    assert value['status'] == status and len(value['cases']) == count
    assert value['skips'] == [] and value['changedInputs'] == []
    assert len(value['failures']) == (0 if status == 'PASS' else count)
    assert all(c['status'] == status for c in value['cases'])
    verify(value['hashes'])
    verify(value.get('artifactHashes', {}))
    return dict(path=str(Path(path).resolve()), cases=count, status=status)

spec = contracts[0]
assert sha(spec['previous']) == spec['previousSha256']
previous = bound(spec['previous'])
assert sha(previous['progress']) == previous['progressSha256']
bound(previous['progress'])
assert sha(spec['baselineRuntime']) == spec['baselineRuntimeSha256']
bind(spec['baselineRuntime'])
build_path = base/'session-schedule-build-i7g0p8_7/result.json'
built = bound(build_path)
assert built['status'] == 'PASS' and built['changedInputs'] == []
verify(built['hashes'])
verify(built['binaries'])
for run in built['runs']:
    assert run['status'] == 'PASS' and run['exit'] == 0
    assert sha(run['log']) == run['logHash']
    bind(run['log'])
for name, expected in [('runtime-regression',251), ('shared-core',3)]:
    path = bind(base/f'session-schedule-{name}.log')
    text = path.read_text(encoding='utf-8-sig')
    cases = re.findall(r'^test (\S+) \.\.\. (ok|FAILED|ignored)$', text, re.M)
    assert len(cases) == expected and all(status == 'ok' for _,status in cases)
    assert f'{expected} passed; 0 failed; 0 ignored;' in text

gates = {}
for name, task, run, count in [
    ('owner','session-schedule-owner','jEzCCW',4),
    ('native','session-schedule-native','XST52S',4),
    ('render','session-schedule-render-lifecycle','GTygPx',6),
    ('persistence','session-schedule-persistence-lifecycle','z8ZbQa',6),
]:
    gates[name] = gate(root/f'artifacts/engine-functional/N08/{task}/run-{run}/result.json', count)
for name, task, run, count in [
    ('firstWindow','session-schedule-window','xBomV0',1),
    ('missingInputObserver','block128-production','eF0e9z',1),
]:
    gates[name] = gate(root/f'artifacts/engine-functional/N08/{task}/run-{run}/result.json', count, 'FAIL')

window_path = Path(sys.argv[2]).resolve()
window = bound(window_path)
input_path = Path(sys.argv[1]).resolve()
inputs = bound(input_path)
for raw_path, value in [(window_path, window), (input_path, inputs)]:
    assert value['status'] == 'PASS' and value['exit'] == dict(code=0, signal=None)
    census = bound(raw_path.parent/'owned.json')
    identities = {(p['pid'], p['birth']) for p in census}
    assert len(identities) == len(census) and len(census) > 0
    assert value['retirement'] == dict(checked=len(census), alive=[])
    assert not value.get('forcedCleanup') and not value.get('logOverflow')
    assert value['ledger']['report']['status'] == 'COMPLETE'
    assert value['ledger']['report']['closed'] and value['ledger']['report']['omitted'] == 0
    natives = value['runningProcesses']['nativeIdentities']
    assert len(natives) == 1 and '--host-schedule' not in natives[0]['args']
    assert (natives[0]['pid'], natives[0]['birth']) in identities
assert window['measurement']['drawCallbacks'] == 4200 and len(window['negativeControls']) == 12
assert inputs['negativeControls'] == []
im = inputs['measurement']['input']
assert im['samples'] == 120 and im['budget'] == 'PASS' and im['p95UpperBoundMs'] <= 100
assert inputs['webglContext']['preserveDrawingBuffer'] is True and inputs['webglContext']['desynchronized'] is False
for name, task, raw in [('input', 'block128-production', input_path),
    ('window', 'session-schedule-window', window_path)]:
    matches = []
    for p in (root/f'artifacts/engine-functional/N08/{task}').glob('run-*/result.json'):
        data = read(p)
        if str(raw) in {str(Path(x).resolve()) for x in data.get('artifactHashes', {})}:
            matches.append(p)
    assert len(matches) == 1, (name, matches)
    gates[name] = gate(matches[0], 1)
for name in ['studio-engine-profile-prepared-I0rO5p',
    'input-composed-marker-prepared-9sJPpC', 'input-capture-page-prepared-BNCqXo']:
    prepared = bound(base/name/'prepared.json')
    for group in ['sourceHashes','artifactHashes','projectHashes']:
        verify(prepared[group])
companion = bound(base/'session-schedule-player-companion-tjyajf94/result.json')
verify(companion['hashes'])
verify(companion['binaries'])
guard = bound(root/'artifacts/r10-architecture/P68-01/run-eypfz8/result.json')
assert guard['status'] == 'PASS' and len(guard['cases']) == 4
assert all(c['status'] == 'PASS' for c in guard['cases'])
assert not guard.get('failures') and not guard.get('skips')
verify(guard.get('hashes', {}))
failed_input = bound(base/'input-capture-page-prepared-ryJD2s/capture-u8F4Oa/result.json')
assert failed_input['measurement']['input']['samples'] == 120
assert failed_input['measurement']['input']['budget'] == 'FAIL'
assert failed_input['measurement']['input']['p95UpperBoundMs'] > 100
gates['collectedInputWithFailedBudget'] = gate(
    root/'artifacts/engine-functional/N08/block128-production/run-JNb8r1/result.json', 1)
diagnostics = []
for name, flips, warnings in [('1QHFGt', 116, 79), ('Aem3Lw', 0, 0)]:
    value = bound(base/f'session-schedule-diagnostics-{name}/result.json')
    rows = value['rows']
    assert len(rows) == 180
    assert sum(len(a['codes']) != len(b['codes']) for a,b in zip(rows,rows[1:])) == flips
    assert sum('NATIVE_ADVANCE_OVER_BUDGET' in r['codes'] for r in rows) == warnings
    verify(value.get('hashes', {}))
    diagnostics.append(dict(path=str(base/f'session-schedule-diagnostics-{name}/result.json'),
        ticks=len(rows), countChanges=flips, warningRows=warnings))
phases = bound(base/'session-schedule-input-phases.json')
for capture in phases['captures'].values():
    assert sha(capture['path']) == capture['sha256']
    bind(capture['path'])
for p in base.glob('session-schedule-*.log'):
    if p.name not in ['session-schedule-record.log','session-schedule-sync.log','session-schedule-planning.log','session-schedule-verification.log']:
        bind(p)
for p in [Path(__file__).resolve(), root/'docs/ENGINE-FRAMEWORK-WORKFLOW.md',
    root/'studio/runtime-host/native-session-schedule.ts',
    root/'scripts/engine-product/capture-session-schedule-window.mjs']:
    bind(p)

wm = window['measurement']
summary = (
    "普通Studio已将共享HostSchedule准入、Tick执行和完成记账合并到同一原生会话，显式选择"
    "engine-session-schedule/1，移除独立时钟进程及每Tick许可/complete/ack三次消息交接。"
    "仍为一个在途主线程→Worker请求，不是自主多Tick泵；输入目标Tick、完整准入、"
    "100ms欠账保护、手动偿还和失败会话保持。停止先接收时钟控制及在途Tick，再退休会话。"
    "定时请求的主动等待不再误报为执行超时，180Tick软诊断数量切换从116次降为0；"
    "人工阻塞主线程180ms仍触发欠账暂停，输入保留且单步偿还只应用一次。"
    "runtime库251项、进程21项、控制器4项、原生协议4项、呈现6项、持久化6项通过，无失败/跳过；"
    f"窗口{wm['commits']}提交/4200绘制，12负控、暂停及全部{window['retirement']['checked']}个已观测进程退休通过，"
    f"平均{wm['commitWindow']['commitsPerSecond']:.6f}Hz，提交间隔P95={wm['commitWindow']['gapP95Ms']:.4f}ms/"
    f"max={wm['commitWindow']['gapMaxMs']:.4f}ms，绘制起始间隔P95={wm['drawWindow']['startCadenceP95Ms']:.2f}ms/"
    f"max={wm['drawWindow']['startCadenceMaxMs']:.2f}ms，复用上一帧{wm['reusedPixels']}次。"
    f"120输入P95上界={im['p95UpperBoundMs']:.4f}ms/max={im['maxUpperBoundMs']:.4f}ms，P95预算通过。"
    "输入包含capturePage PNG观察，不是键盘到光子。首轮窗口停止时丢失账本已修复并保留FAIL，"
    "首轮输入因缺少既有观察钩子中止，也保留FAIL，不冒充性能样本。"
    "修复等待误报前120输入虽采集PASS但P95=123.9984ms预算FAIL，该失败单独保留；"
    "提交尾部小于旧版记录，但输入P95高于旧版90.6856ms且画面复用增加；"
    "这些是分开窗口的结果，不是同轮配对因果证明，不声称全面提速。完整帧及长期60Hz资格仍未完成。"
    "防闪烁呈现参数不变，既往用户无闪烁反馈不扩展为新人工验收；原过载失败及设备暂缓保留。"
)
remaining = (
    "普通路径已消去独立时钟进程，后续勿恢复主线程逐Tick许可/完成回执链。"
    "当前仍需主线程发起每个单Tick请求；不是Worker自主连续推进。下一步基于新基线测量残留"
    "主线程→Worker提交边界及绘制33ms尾部，确定有界Worker连续泵所需的输入目标Tick归属、"
    "可靠事件信用和暂停/替换/失败屏障后再实施；不能简单预发多Tick、猜测输入目标或放宽预算。"
    "保留1198对象/32角色、完整校验、100ms保护及防闪烁设置。N08-02仍IMPLEMENTING，"
    "完整帧/长期稳定性/Player资格及N06听音、N08管理员堆待验收保持原边界。"
)
out = Path(tempfile.mkdtemp(prefix='session-schedule-progress-',dir=base))
snapshots = []
for parent in ['docs/development','public/engine-product/docs/development']:
    for name in ['ENGINE-PLAN.json','ENGINE-DEVELOPMENT.md','ENGINE-CHECKLIST.md','ENGINE-BASELINE.md','ENGINE-BASELINE.json','RESET-RECORD.md']:
        p = root/parent/name
        if p.exists():
            dest = out/'before'/parent/name
            dest.parent.mkdir(parents=True,exist_ok=True)
            shutil.copyfile(p,dest)
            snapshots.append(dict(original=str(p), snapshot=str(dest), sha256=sha(dest)))
candidate = next(p for p in built['binaries'] if p.endswith('game-runtime.exe'))
record = dict(identity='n08-session-schedule-progress/1',
    createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    status='RETAINED_COLOCATED_SCHEDULE_60HZ_UNQUALIFIED',productionChanged=True,productionAdopted=True,
    qualification='NOT_RUN',previous=spec['previous'],previousProgress=previous['progress'],
    runtime=dict(path=candidate,sha256=built['binaries'][candidate],buildReceipt=str(build_path)),
    summary=summary,next=remaining,window=wm,input=im,gates=gates,historicalSourceBindings=historical,
    failedPerformanceInput=failed_input['measurement']['input'], diagnosticProbes=diagnostics,
    inputPhaseScope=phases.get('scope'),
    playerScope=companion['scope'],hashes=hashes,planSnapshots=snapshots)
result = out/'result.json'
result.write_text(json.dumps(record,ensure_ascii=False,indent=2),encoding='utf-8')
plan_path = root/'docs/development/ENGINE-PLAN.json'
plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
task['evidence'].append(result.relative_to(root).as_posix())
task['implementation']['completed'].append(summary)
task['implementation']['remaining'][0] = remaining
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(result=str(result), bindings=len(hashes), status=record['status'])))
