"""Retain the overloaded window and its earlier complete passive phase cohort."""
from pathlib import Path
import shutil
exec(compile(Path('scripts/engine-product/record-screenshot-observer-control.py').read_text(encoding='utf-8').split('previous=base/')[0],
             'record-screenshot-observer-control.py','exec'))
previous=base/'clock-promoted-window-final-verification.json';prior=read(bind(previous))
old=read(bind(prior['progress'],prior['hashes'][prior['progress']]))
production=old['productionSources']
for p,h in production.items():bind(p,h)
gpath=root/'artifacts/engine-functional/N08/preparation-work/run-N6dDJ9/result.json';g=bound(gpath)
assert g['status']=='FAIL'and len(g['cases'])==len(g['failures'])==1 and not g['skips']and not g['changedInputs']
folder=base/'studio-engine-profile-prepared-qcvZPh/capture-iyyUmi'
raw=bound(folder/'result.json');retirement=bound(folder/'failed-retirement.json')
assert raw['status']=='FAIL'and raw['cleanupExit']==dict(code=0,signal=None)and not raw.get('forcedCleanup')
assert retirement['checked']==13 and retirement['alive']==[]
bind(folder/'result.json',retirement['rawSha256'])
assert raw['failedRuntime']['hostScheduleOverload']==dict(version='engine-host-schedule/1',initialDebtNs=190910615,tick=2056)
analysis=bound(folder/'preparation-work-analysis.json')
assert analysis['status']=='PRE_FAILURE_BOUNDED_PREPARATION_PHASES_MEASURED'
assert analysis['wholeWindow']=='FAIL_HOST_SCHEDULE_OVERLOAD'and analysis['originalPostWindowControls']=='NOT_RUN'
assert len(analysis['negativeControls'])==7 and len(analysis['summary']['samples'])==51
probe=bound(folder/'preparation-work.json')
assert probe['status']=='CAPTURED'and probe['frames']==256 and probe['overflow']==0
assert sum(r[0]=='work-start'for r in probe['rows'])==204
assert sum(r[0]=='output-start'for r in probe['rows'])==51
assert raw['preparationStart']['frames']>=600
for p in folder.iterdir():
    if p.is_file():bind(p)
for name in ['N08-PREPARATION-WORK','N08-PREPARATION-WORK-PARTIAL']:
    c=bound(root/'docs/development/contracts'/f'{name}.json')
    for p,h in c.get('sources',{}).items():bind(p,h)
failure=bound(base/'preparation-count-before-lqw8a8ol/failure.json')
for r in failure['sources']:bind(r['snapshot'],r['sha256'])
for p in base.glob('preparation-work-*.log'):
    if not any(x in p.name for x in ['-record','-sync','-planning','-verification']):bind(p)
for pattern in ['preparation-work-prepare-*','preparation-work-capture-*']:
    for d in base.glob(pattern):
        for p in d.iterdir():
            if p.is_file():bind(p)
for name in ['preparation-work.mjs','analyze-preparation-work.py','record-preparation-work.py']:bind(root/'scripts/engine-product'/name)
ledger=read(folder/'ledger.json')['report']
native=dict(lastTick=ledger['commits'][-1],maxSimulationMs=max(r['simulationMs']for r in ledger['commits']))
assert native['lastTick']['tick']==2056
archive=Path(tempfile.mkdtemp(prefix='preparation-work-plan-before-',dir=base));aliases=[]
for prefix in ['docs/development','public/engine-product/docs/development']:
    for name in ['ENGINE-DEVELOPMENT.md','ENGINE-CHECKLIST.md','ENGINE-BASELINE.md','ENGINE-BASELINE.json','ENGINE-PLAN.json','RESET-RECORD.md']:
        p=root/prefix/name;q=archive/prefix/name;q.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(p,q);bind(q)
        aliases.append(dict(path=str(p),snapshot=str(q),expectedSha256=hashes[str(q)]))
s=analysis['summary']
summary=(
    '复用既有被动scheduler/fence事件，预热后记录256RAF并增加提交前阶段标记；保留原轮询、0/4ms两任务及RAF发布屏障。'
    '随后整窗在Tick2056因190.910615ms宿主欠账按原规则暂停，4200窗口失败，不重跑挑值、不调整100ms欠账阈值。'
    f"该Tick模拟{native['lastTick']['simulationMs']:.4f}ms，全段模拟最大{native['maxSimulationMs']:.4f}ms；缺乏停顿归因，不能把欠账称为原生模拟计算超时。"
    '原整窗末尾12负控未执行，cleanupExit0且13原PID/创建时刻全部退出，原失败回执保留。'
    '暂停前256RAF已完整采集，无溢出；204个准备事务中51次新变形输出、153次复用，51新提交同owner相位及完成观察全部匹配，7分析负控通过。'
    f"任务开始到fence提交均值{s['metrics']['ownerStartToSubmitMs']['mean']:.6f}ms，"
    +', '.join(f"{k} {s['phases'][k]['mean']:.6f}ms"for k in ['outputSubmission','demand','resourcesCameraRequests','skinPlans','materials'])+'；'
    f"提交到观察就绪均值{s['metrics']['observedReadyMs']['mean']:.6f}ms，包含调度/队列/驱动，不能称作GPU计算时间。"
    '51次新提交由39次第二个4ms任务、8次首个0ms任务、4次RAF发起。'
    '保留分析器误假设至少100新提交、负控误选复用事务两次工具失败；更正后仅分析同一次原始捕获，没有重新计时。'
    '生产源和防闪烁设置未改变，局部诊断成功不覆盖整窗失败。')
nextwork=(
    '优先细分并优化新输出提交2.643ms及demand1.965ms的实际重复工作，材料校验仅0.037ms且已有不可变对象缓存，不作为主因。'
    '输出提交应区分CPU准入、变形命令、证书命令和驱动读取；demand应区分palette.prepare、关节bounds、可见性回调。'
    '沿用51次完整fresh候选而非把153次复用混进同一组，测完再选实现，不能仅凭fence等待改掉主屏障。'
    '保留本次Tick2056宿主欠账失败及未知停顿来源，候选最终仍须普通4200持续窗口和输入对照；'
    '不能根据局部样本宣称60Hz/整帧资格。N08三项验收NOT_RUN，131Rust忽略、历史预算失败、听音及堆权限条件保持。')
report=dict(identity='n08-preparation-work-progress/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    status='PREPARATION_PHASES_MEASURED_WINDOW_OVERLOAD_RETAINED',productionChanged=False,qualification='NOT_RUN',
    previousVerification=str(previous),previousVerifiedBindings=prior['bindings'],productionSources=production,historicalSourceBindings=aliases,
    failedGate=str(gpath),analysis=str(folder/'preparation-work-analysis.json'),retirement=str(folder/'failed-retirement.json'),
    validation=dict(passiveRafs=256,freshSubmissions=51,analysisNegativeControls=7,originalPostWindowControls='NOT_RUN',retiredProcesses=13,wholeWindow='FAIL'),
    phaseSummary={k:v for k,v in s.items()if k!='samples'},nativeFailureContext=native,findings=summary,next=nextwork,hashes=hashes)
out=Path(tempfile.mkdtemp(prefix='preparation-work-progress-',dir=base))/'result.json'
out.write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
planpath=root/'docs/development/ENGINE-PLAN.json';plan=read(planpath)
task=next(t for m in plan['milestones']for t in m['tasks']if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING'and all(a['status']=='NOT_RUN'for a in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix());task['implementation']['completed'].append(summary);task['implementation']['remaining'][0]=nextwork
planpath.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(path=str(out),status=report['status'],bindings=len(hashes))))
