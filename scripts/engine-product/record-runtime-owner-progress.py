"""Record ordinary Worker ownership, real lifecycle cases and measured limits."""
from pathlib import Path
import datetime, hashlib, json, shutil, sys, tempfile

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
    aliases = {(s['original'], s['sha256']): s['snapshot'] for s in record['planSnapshots']}
    for p, h in record['hashes'].items():
        assert sha(aliases.get((p, h), p)) == h, p
    text = (base/'runtime-owner-planning.log').read_text(encoding='utf-8-sig')
    planning = json.JSONDecoder().raw_decode(text[text.index('{'):])[0]
    assert planning['status'] == 'PASS_PLAN_AND_ISOLATION'
    assert (planning['tasks'], planning['acceptance'], planning['accepted']) == (27, 81, 20)
    result = dict(identity='n08-runtime-owner-final-verification/1', status=record['status'],
        progress=str(path), progressSha256=sha(path), verifiedBindings=len(record['hashes']),
        productionChanged=True, productionAdopted=record['productionAdopted'],
        currentRuntime=record['runtime'], ordinaryPrepared=record['prepared'],
        qualification='NOT_RUN', planning=planning, currentPlanSha256=sha(root/'docs/development/ENGINE-PLAN.json'),
        remaining=record['next'])
    target = base/'runtime-owner-final-verification.json'
    target.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps(dict(result=str(target), bindings=len(record['hashes']), status=result['status'])))
    sys.exit(0)

assert len(sys.argv) == 6, 'Pass lifecycle gate, architecture gate, ordinary window, input capture, and ordinary prepared receipt.'
hashes = {}
def bind(p):
    p = Path(p).resolve()
    h = sha(p)
    assert str(p) not in hashes or hashes[str(p)] == h, p
    hashes[str(p)] = h
    return p
def bound(p):
    return read(bind(p))
def verify(entries):
    for p, h in entries.items():
        assert sha(p) == h, p
        bind(p)
def gate(path, count):
    g = bound(path)
    assert g['status'] == 'PASS' and len(g['cases']) == count
    assert all(c['status'] == 'PASS' for c in g['cases'])
    assert not g.get('failures') and not g.get('skips') and not g.get('changedInputs')
    verify(g.get('hashes', {}))
    verify(g.get('artifactHashes', {}))
    return dict(path=str(Path(path).resolve()), cases=count, status='PASS')

previous_path = base/'session-main-wait-final-verification.json'
previous = bound(previous_path)
assert sha(previous['progress']) == previous['progressSha256']
bound(previous['progress'])
baseline_receipt = bound(base/'session-schedule-final-verification.json')
assert sha(baseline_receipt['progress']) == baseline_receipt['progressSha256']
baseline = bound(baseline_receipt['progress'])
runtime = previous['currentRuntime']
assert sha(runtime['path']) == runtime['sha256']
build = bound(runtime['buildReceipt'])
assert build['status'] == 'PASS' and not build['changedInputs']
verify(build['hashes'])
verify(build['binaries'])
for name in ['N08-RUNTIME-OWNER-WORKER.json', 'N08-RUNTIME-OWNER-RETIREMENT.json',
    'N08-RUNTIME-OWNER-RESTORE-LEDGER.json', 'N08-RUNTIME-OWNER-RELEASE-CREDIT.json']:
    contract = bound(root/'docs/development/contracts'/name)
    for row in contract['snapshots']:
        assert sha(row['snapshot']) == row['sha256']
        bind(row['snapshot'])
    verify(contract.get('evidence', {}))

gates = dict(lifecycle=gate(sys.argv[1], 10), architecture=gate(sys.argv[2], 4))
historical = []
for run, count, failed in [('p5K2oM',4,1), ('OkKiae',7,1), ('CPp3jH',8,1)]:
    path = root/f'artifacts/engine-functional/N08/runtime-owner-lifecycle/run-{run}/result.json'
    g = bound(path)
    assert g['status'] == 'FAIL' and len(g['cases']) == count
    assert sum(c['status'] == 'FAIL' for c in g['cases']) == failed
    historical.append(dict(path=str(path), cases=count, failed=failed,
        scope='Original failure report retained; not reused as current-source acceptance.'))
first_window = bound(base/'studio-engine-profile-prepared-8vjdxO/capture-lYKASV/result.json')
assert first_window['status'] == 'PASS'
historical.append(dict(path=str(base/'studio-engine-profile-prepared-8vjdxO/capture-lYKASV/result.json'),
    scope='Pre-release-credit candidate; current acceptance uses rebuilt ordinary window.'))
invalidated_path = root/'artifacts/r10-architecture/P68-01/run-WAaLEX/result.json'
invalidated = bound(invalidated_path)
assert invalidated['status'] == 'FAIL' and invalidated['changedInputs']
historical.append(dict(path=str(invalidated_path),scope='Source changed during check; invalidated report retained, superseded by final architecture gate.'))

window_path, input_path, prepared_path = [Path(a).resolve() for a in sys.argv[3:]]
window, inputs = bound(window_path), bound(input_path)
for name, task, path, value in [('window','session-schedule-window',window_path,window),
    ('input','block128-production',input_path,inputs)]:
    assert value['status'] == 'PASS' and value['exit'] == dict(code=0, signal=None)
    assert not value.get('forcedCleanup') and not value.get('logOverflow')
    census = bound(path.parent/'owned.json')
    assert len(census) == len({(p['pid'], p['birth']) for p in census}) and census
    assert value['retirement'] == dict(checked=len(census), alive=[])
    ledger = value['ledger']['report']
    assert ledger['status'] == 'COMPLETE' and ledger['closed'] and ledger['omitted'] == 0
    natives = value['runningProcesses']['nativeIdentities']
    assert len(natives) == 1 and '--host-schedule' not in natives[0]['args']
    matches = []
    for p in (root/f'artifacts/engine-functional/N08/{task}').glob('run-*/result.json'):
        if str(path) in {str(Path(k).resolve()) for k in read(p).get('artifactHashes', {})}:
            matches.append(p)
    assert len(matches) == 1, matches
    gates[name] = gate(matches[0], 1)
assert window['measurement']['drawCallbacks'] == 4200 and len(window['negativeControls']) == 12
assert inputs['negativeControls'] == []
im = inputs['measurement']['input']
assert im['samples'] == 120
assert im['budget'] == 'PASS' and im['p95UpperBoundMs'] <= 100
assert inputs['webglContext']['preserveDrawingBuffer'] is True
assert inputs['webglContext']['desynchronized'] is False
boundaries = bound(input_path.parent/'runtime-owner-input-boundaries.json')
assert boundaries['samples'] == 120 and boundaries['captureSha256'] == sha(input_path)
analysis_path = root/'scripts/engine-product/analyze-runtime-owner-input.py'
assert boundaries['analysisSha256'] == sha(analysis_path)
bind(analysis_path)
for p in {prepared_path, window_path.parent.parent/'prepared.json', input_path.parent.parent/'prepared.json'}:
    prepared = bound(p)
    for group in ['sourceHashes','artifactHashes','projectHashes']:
        verify(prepared[group])
marker_path = inputs['inputs'][0]['accepted']['png']  # Pixel evidence is already bound by the input gate.
assert str(Path(marker_path).resolve()) in hashes
for name in ['runtime-owner-typecheck-final.log','runtime-owner-lint-final.log',
    'runtime-owner-release-fixed.log','runtime-owner-final-build.log','runtime-owner-final-window.log',
    'runtime-owner-final-input.log','runtime-owner-architecture-final.log']:
    bind(base/name)
bind(__file__)
bind(root/'docs/ENGINE-FRAMEWORK-WORKFLOW.md')

summary = (
    "普通Electron已安装studio-runtime-owner/1控制Worker，复用原运行控制器，拥有连续Tick、输入准入、记录与生命周期。"
    "主线程不再逐Tick发送下一次推进，实际目标Tick由Worker检查会话代际后分配；每个原生Tick仍保留有序验证与单在途界限。"
    "编辑器主线程受控阻塞180ms时Worker继续推进，输入只应用一次。10项生命周期与4项架构检查通过，"
    "覆盖暂停/步进/重启、旧会话输入、真实UI确认/取消、保存恢复、脚本失败、发布信用耗尽、Worker崩溃和原生退出。"
    "另修复16条普通命令占满时截断松键的问题：物理释放保留256槽位，退休保留1槽位；耗尽失败关闭，不静默丢弃。"
    "恢复旧存档的原连续账本仍为INVALID/WORLD_RESTORED，崩溃账本不可用，均未伪装为完整连续记录。"
    f"最终普通窗4200绘制/600热身/3600测量，12负控、完整账本和正常退休通过；"
    f"120输入P95上界{im['p95UpperBoundMs']:.4f}ms，100ms预算通过。"
    f"但较上一轮P95={baseline['input']['p95UpperBoundMs']:.4f}ms没有改善，最大上界"
    f"{im['maxUpperBoundMs']:.4f}ms也高于上一轮{baseline['input']['maxUpperBoundMs']:.4f}ms，不能宣称输入整体加速。"
    "保持preserveDrawingBuffer=true/desynchronized=false及现有RAF围栏；Tick平均频率不等于完整稳定60FPS资格。"
)
remaining = (
    "Worker已拥有普通Studio连续推进；下一步针对仍超16.67ms的画面发布/绘制间隔测量与优化，"
    "本次同一采集时钟的观测均值为输入确认5.90ms、确认至观察到提交34.73ms、"
    "观察到提交至绘制标记就绪19.01ms、就绪至PNG回读完成14.83ms；"
    "这些包含轮询与截图开销，不能直接当作引擎阶段纯耗时。优先进一步测准前两段边界，"
    "继续降低输入尾延迟并验证长时间和不同负载。不得把Tick平均60Hz或单窗100ms输入预算通过写成完整60FPS资格。"
    "保留可靠事件真实确认、原生100ms欠账保护、失败会话处理及不闪烁配置。"
    "N08-02仍IMPLEMENTING；Player性能资格、N06实际听音与N08管理员堆采样待验收边界不变。"
)
out = Path(tempfile.mkdtemp(prefix='runtime-owner-progress-',dir=base))
snapshots = []
for parent in ['docs/development','public/engine-product/docs/development']:
    for name in ['ENGINE-PLAN.json','ENGINE-DEVELOPMENT.md','ENGINE-CHECKLIST.md','ENGINE-BASELINE.md','ENGINE-BASELINE.json','RESET-RECORD.md']:
        p = root/parent/name
        if p.exists():
            dest = out/'before'/parent/name
            dest.parent.mkdir(parents=True,exist_ok=True)
            shutil.copyfile(p,dest)
            snapshots.append(dict(original=str(p),snapshot=str(dest),sha256=sha(dest)))
record = dict(identity='n08-runtime-owner-progress/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    status='ORDINARY_RUNTIME_WORKER_ADOPTED_QUALIFICATION_NOT_RUN',productionChanged=True,productionAdopted=True,
    previous=str(previous_path),previousSha256=sha(previous_path),runtime=runtime,prepared=str(prepared_path),
    qualification='NOT_RUN',summary=summary,next=remaining,gates=gates,historical=historical,
    window=window['measurement'],input=im,inputBoundaries=boundaries['summary'],
    comparison=dict(previousInput=baseline['input'],previousWindow=baseline['window'],
        limitation='Separate ordinary runs; no confidence interval or universal throughput improvement claimed.'),
    visual=dict(preserveDrawingBuffer=True,desynchronized=False,
        manual='Earlier user no-flicker feedback retained; no additional confirmation for final rebuilt Worker candidate.'),
    hashes=hashes,planSnapshots=snapshots)
result = out/'result.json'
result.write_text(json.dumps(record,ensure_ascii=False,indent=2),encoding='utf-8')
plan_path = root/'docs/development/ENGINE-PLAN.json'
plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
task['evidence'].append(result.relative_to(root).as_posix())
task['implementation']['completed'].append(summary)
task['implementation']['remaining'][0]=remaining
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(result=str(result),bindings=len(hashes),status=record['status'])))
