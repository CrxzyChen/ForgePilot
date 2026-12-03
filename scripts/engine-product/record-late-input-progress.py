"""Adopt late input sampling only with native, lifecycle and ordinary evidence."""
from pathlib import Path
import datetime, hashlib, json, shutil, sys, tempfile
root=Path.cwd();base=root/'artifacts/engine-product/N08'
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8-sig'))
cache={}
def sha(p):
    p=Path(p).resolve();key=(str(p),p.stat().st_size,p.stat().st_mtime_ns)
    if key not in cache:cache[key]=hashlib.sha256(p.read_bytes()).hexdigest()
    return cache[key]
if len(sys.argv)==3 and sys.argv[1]=='verify':
    path=Path(sys.argv[2]).resolve();r=read(path)
    aliases={(s['original'],s['sha256']):s['snapshot'] for s in r['planSnapshots']}
    for p,h in r['hashes'].items():assert sha(aliases.get((p,h),p))==h,p
    text=(base/'late-input-planning.log').read_text(encoding='utf-8-sig')
    planning=json.JSONDecoder().raw_decode(text[text.index('{'):])[0]
    assert planning['status']=='PASS_PLAN_AND_ISOLATION'
    assert (planning['tasks'],planning['acceptance'],planning['accepted'])==(27,81,20)
    final=dict(identity='n08-late-input-final-verification/1',status=r['status'],progress=str(path),
        progressSha256=sha(path),verifiedBindings=len(r['hashes']),productionChanged=True,productionAdopted=True,
        currentRuntime=r['runtime'],ordinaryPrepared=r['prepared'],qualification='NOT_RUN',planning=planning,
        currentPlanSha256=sha(root/'docs/development/ENGINE-PLAN.json'),remaining=r['next'])
    target=base/'late-input-final-verification.json'
    target.write_text(json.dumps(final,ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps(dict(result=str(target),bindings=len(r['hashes']))));sys.exit(0)
assert len(sys.argv)==4,'Pass ordinary input, ordinary full window and prepared receipt.'
hashes={};aliases={}
def bind(p):
    p=Path(p).resolve();h=sha(p);assert str(p) not in hashes or hashes[str(p)]==h
    hashes[str(p)]=h;return p
def bound(p):return read(bind(p))
def verify(entries, historical=False):
    for p,h in entries.items():
        target=p
        if historical and sha(p)!=h:target=aliases[(str(Path(p).resolve()),h)]
        assert sha(target)==h,p;bind(target)
def gate(task,run,count):
    path=root/f'artifacts/engine-functional/N08/{task}/run-{run}/result.json'
    g=bound(path);assert g['status']=='PASS' and len(g['cases'])==count
    assert all(c['status']=='PASS' for c in g['cases'])
    assert not g['failures'] and not g['skips'] and not g['changedInputs']
    verify(g['hashes']);verify(g['artifactHashes'])
    return dict(path=str(path),cases=count)
previous_path=base/'runtime-owner-timeline-final-verification.json';previous=bound(previous_path)
assert sha(previous['progress'])==previous['progressSha256'];bound(previous['progress'])
adoption=bound(previous['productionAdoption']);assert sha(adoption['progress'])==adoption['progressSha256']
baseline=bound(adoption['progress'])
for name in ['N08-LATE-INPUT-ADMISSION.json','N08-LATE-INPUT-IDLE-PUBLICATION.json','N08-LATE-INPUT-PERSISTENCE-COVERAGE.json','N08-LATE-INPUT-ATOMIC-WAIT.json','N08-LATE-INPUT-PERSISTENCE-FAULT-COVERAGE.json']:
    c=bound(root/'docs/development/contracts'/name)
    for row in c['snapshots']:
        assert sha(row['snapshot'])==row['sha256'];bind(row['snapshot'])
        aliases[(row['source'],row['sha256'])]=row['snapshot']
    verify(c.get('evidence',{}))
build_path=base/'late-input-build-99i9tl5t/result.json';build=bound(build_path)
assert build['status']=='PASS' and not build['changedInputs']
verify(build['hashes']);verify(build['binaries'])
assert len(build['runs'])==3
for i,run in enumerate(build['runs']):
    assert run['status']=='PASS' and run['exit']==0 and sha(run['log'])==run['logHash']
    bind(run['log'])
    if i<2:
        assert len(run['cases'])==[24,22][i] and all(c[1]=='ok' for c in run['cases'])
assert any('wake_hint_is_bounded_relative_and_never_admits_a_tick' in c[0] for c in build['runs'][1]['cases'])
binary=next(p for p in build['binaries'] if p.endswith('game-runtime.exe'))
runtime=dict(path=binary,sha256=sha(binary),buildReceipt=str(build_path))
gates={}
selected=bound(base/'late-input-final-gates.json')
for name,task,count in [('owner','session-schedule-owner',9),('native','session-schedule-native',4),
    ('worker','runtime-owner-lifecycle',11),('render','session-schedule-render-lifecycle',6),
    ('persistence','session-schedule-persistence-lifecycle',6)]:
    gates[name]=gate(task,selected[name],count)
failure_path=root/'artifacts/engine-functional/N08/session-schedule-persistence-lifecycle/run-N0SVIh/result.json'
failure=bound(failure_path)
assert failure['status']=='FAIL' and len(failure['cases'])==6 and len(failure['failures'])==1
assert sum(c['status']=='PASS' for c in failure['cases'])==5
verify(failure['hashes'],True);verify(failure['artifactHashes'],True)
fault_failure_path=root/'artifacts/engine-functional/N08/session-schedule-persistence-lifecycle/run-7wQBT5/result.json'
fault_failure=bound(fault_failure_path)
assert fault_failure['status']=='FAIL' and len(fault_failure['cases'])==6 and len(fault_failure['failures'])==1
verify(fault_failure['hashes'],True);verify(fault_failure['artifactHashes'],True)
input_path,window_path,prepared_path=[Path(p).resolve() for p in sys.argv[1:]]
inputs,window=bound(input_path),bound(window_path)
for name,task,path,value in [('input','block128-production',input_path,inputs),('window','session-schedule-window',window_path,window)]:
    assert value['status']=='PASS' and value['exit']==dict(code=0,signal=None)
    assert not value.get('forcedCleanup') and not value.get('logOverflow')
    census=bound(path.parent/'owned.json')
    assert census and len(census)==len({(p['pid'],p['birth']) for p in census})
    assert value['retirement']==dict(checked=len(census),alive=[])
    report=value['ledger']['report']
    assert report['status']=='COMPLETE' and report['closed'] and report['omitted']==0
    natives=value['runningProcesses']['nativeIdentities']
    assert len(natives)==1 and '--host-schedule' not in natives[0]['args']
    matches=[]
    for p in (root/f'artifacts/engine-functional/N08/{task}').glob('run-*/result.json'):
        if str(path) in {str(Path(k).resolve()) for k in read(p).get('artifactHashes',{})}:matches.append(p)
    assert len(matches)==1
    gates[name]=gate(task,matches[0].parent.name.removeprefix('run-'),1)
assert window['measurement']['drawCallbacks']==4200 and len(window['negativeControls'])==12
im=inputs['measurement']['input']
assert im['samples']==120 and im['budget']=='PASS' and im['p95UpperBoundMs']<=100
assert inputs['negativeControls']==[]
assert inputs['webglContext']['preserveDrawingBuffer'] is True and inputs['webglContext']['desynchronized'] is False
boundaries=bound(input_path.parent/'runtime-owner-input-boundaries.json')
assert boundaries['captureSha256']==sha(input_path) and boundaries['samples']==120
assert boundaries['analysisSha256']==sha(root/'scripts/engine-product/analyze-runtime-owner-input.py')
bind(root/'scripts/engine-product/analyze-runtime-owner-input.py')
for p in {prepared_path,input_path.parent.parent/'prepared.json',window_path.parent.parent/'prepared.json'}:
    prepared=bound(p)
    for key in ['sourceHashes','artifactHashes','projectHashes']:verify(prepared[key])
    assert prepared['runtime']['sha256']==runtime['sha256']
architecture_path=base/'late-input-architecture-receipt.json'
architecture=bound(bound(architecture_path)['result'])
assert architecture['status']=='PASS' and len(architecture['cases'])==4
assert all(c['status']=='PASS' for c in architecture['cases'])
assert not architecture['failures'] and not architecture['skips'] and not architecture['changedInputs']
verify(architecture['hashes'])
bind(__file__);bind(root/'docs/ENGINE-FRAMEWORK-WORKFLOW.md')
for name in ['late-input-build.log','late-input-owner-sealed.log','late-input-native.log','late-input-lifecycle.log',
    'late-input-render-lifecycle.log','late-input-persistence-lifecycle.log','late-input-persistence-both-branches.log',
    'late-input-typecheck-final.log','late-input-lint.log','late-input-window-build.log','late-input-capture.log','late-input-full-window.log']:
    bind(base/name)
for name in ['late-input-atomic-owner.log','late-input-atomic-native.log','late-input-atomic-lifecycle.log',
    'late-input-atomic-render.log','late-input-atomic-persistence.log','late-input-atomic-persistence-both-branches.log','late-input-atomic-typecheck.log',
    'late-input-atomic-lint.log','late-input-atomic-build.log','late-input-atomic-window.log','late-input-atomic-input.log']:
    bind(base/name)
timer_window=bound(base/'studio-engine-profile-prepared-tqV5FJ/capture-2DM3Je/result.json')
timer_input=bound(base/'input-capture-page-prepared-II981W/capture-CXyHqN/result.json')
wake=bound(base/'studio-engine-profile-prepared-oEP8fE/capture-nzU1kx/late-input-wake-analysis.json')
assert wake['status']=='VALIDATED_DIAGNOSTIC' and len(wake['negativeControls'])==6
verify(wake['hashes'])
w=window['measurement']
p95_direction='下降' if im['p95UpperBoundMs']<baseline['input']['p95UpperBoundMs'] else '上升'
max_direction='低于' if im['maxUpperBoundMs']<baseline['input']['maxUpperBoundMs'] else '高于'
summary=(
    "普通Studio采用engine-session-schedule/2：在现有resume回执携带有界相对截止提示，Worker以发出控制前本地时间建立保守采样时刻，"
    "累积固定周期；到采样时刻才封装输入，原生HostSchedule仍负责最终准入、补偿、让出与100ms欠账。"
    "每Tick仍一次请求，无新增往返；旧版本与畸形提示拒绝，暂停/重置/关闭/失败取消未派发唤醒，旧完成不能推进新锚点。"
    "等待期间发布上一已提交帧；已逾期仍保留先派发再发布重叠。原setTimeout候选的输入P95下降，"
    "但Tick间隔P95升至22.6409ms，未采用；诊断277/277个>25ms间隔伴随>5ms晚醒，晚醒P95约11.97ms。"
    "最终改为复用私有四字节缓冲区的可取消Atomics.waitAsync，不阻塞输入、不忙等、不新增线程或更改系统计时设置。"
    "9调度、4真实协议、11Worker生命周期、6展示、6存档场景通过；"
    "Rust24会话与22进程适配测试通过，包含新增提示不授予执行权限断言。存档原5/6失败保留，原断言未删除；"
    "显式25ms停顿覆盖逾期分支，另断言空闲发布分支后6/6通过。"
    f"普通4200绘制窗：Tick平均{w['commitWindow']['commitsPerSecond']:.6f}Hz，间隔P95={w['commitWindow']['gapP95Ms']:.4f}ms/"
    f"max={w['commitWindow']['gapMaxMs']:.4f}ms；绘制间隔P95={w['drawWindow']['startCadenceP95Ms']:.2f}ms。"
    f"120输入均值{boundaries['summary']['total']['mean']:.4f}ms，P95上界{im['p95UpperBoundMs']:.4f}ms，100ms预算通过，"
    f"较前次P95={baseline['input']['p95UpperBoundMs']:.4f}ms{p95_direction}；max={im['maxUpperBoundMs']:.4f}ms{max_direction}前次"
    f"{baseline['input']['maxUpperBoundMs']:.4f}ms。独立窗口对比不代表所有设备或长时间尾部资格。保持防闪烁设置，无安装或发布，完整60Hz资格仍NOT_RUN。"
)
remaining=(
    "继续定位剩余输入尾部与画面绘制间隔。按本次实际分位数和最大值对比，不得用P95预算通过掩盖尾部回归；"
    "需区分渲染队列、发布、合成截图观测与真实执行等待，不能用平均60Hz替代完整帧资格。"
    "保留迟采样取消屏障、原生准入/100ms欠账与失败会话规则及防闪烁配置。"
    "N08-02仍IMPLEMENTING；Player性能资格、N06实际听音与N08管理员堆采样待验收不变。"
)
out=Path(tempfile.mkdtemp(prefix='late-input-progress-',dir=base));snapshots=[]
for parent in ['docs/development','public/engine-product/docs/development']:
    for name in ['ENGINE-PLAN.json','ENGINE-DEVELOPMENT.md','ENGINE-CHECKLIST.md','ENGINE-BASELINE.md','ENGINE-BASELINE.json','RESET-RECORD.md']:
        p=root/parent/name
        if p.exists():
            q=out/'before'/parent/name;q.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(p,q)
            snapshots.append(dict(original=str(p),snapshot=str(q),sha256=sha(q)))
r=dict(identity='n08-late-input-progress/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    status='LATE_INPUT_SAMPLING_ADOPTED_QUALIFICATION_NOT_RUN',productionChanged=True,productionAdopted=True,
    previous=str(previous_path),previousSha256=sha(previous_path),runtime=runtime,prepared=str(prepared_path),
    qualification='NOT_RUN',summary=summary,next=remaining,gates=gates,
    failureBaselines=[str(failure_path),str(fault_failure_path)],
    window=w,input=im,inputBoundaries=boundaries['summary'],baselineInput=baseline['input'],
    rejectedTimerCandidate=dict(window=timer_window['measurement'],input=timer_input['measurement']['input']),
    wakeDiagnostic=wake['summary'],
    hashes=hashes,planSnapshots=snapshots)
result=out/'result.json';result.write_text(json.dumps(r,ensure_ascii=False,indent=2),encoding='utf-8')
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path)
task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
task['evidence'].append(result.relative_to(root).as_posix())
task['implementation']['completed'].append(summary);task['implementation']['remaining'][0]=remaining
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(result=str(result),bindings=len(hashes))))
