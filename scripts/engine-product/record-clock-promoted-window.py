"""Record sustained cadence and the measured pending branch, without acceptance."""
from pathlib import Path
import shutil
exec(compile(Path('scripts/engine-product/record-screenshot-observer-control.py').read_text(encoding='utf-8').split('previous=base/')[0],
             'record-screenshot-observer-control.py','exec'))
previous=base/'clock-runtime-final-verification.json';prior=read(bind(previous))
old=read(bind(prior['progress'],prior['hashes'][prior['progress']]))
production=old['productionSources']
for p,h in production.items():bind(p,h)
gates=[];analyses=[]
for name,run,analysis in [
 ('clock-promoted-window','run-n2orgq','clock-promoted-window-analysis.json'),
 ('presentation-pending-reasons','run-bjEfZ7','pending-reasons-analysis.json')]:
    p=root/'artifacts/engine-functional/N08'/name/run/'result.json';g=gate(p)
    rawpath=Path(g['cases'][0]['details']['raw']);raw=bound(rawpath)
    assert raw['retirement']==dict(checked=13,alive=[])and len(raw['negativeControls'])==12
    assert raw['exit']==dict(code=0,signal=None)and not raw.get('forcedCleanup')
    assert len(raw['draws']['frames'])==4200
    a=bound(rawpath.parent/analysis);assert len(a['negativeControls'])==7
    gates.append(str(p));analyses.append(dict(path=str(rawpath.parent/analysis),summary=a['summary']))
ordinary,reasons=[a['summary']for a in analyses]
assert ordinary['nativeCommitsPerSecond']>59 and ordinary['newTickImageSubmissionsPerSecond']<60
assert reasons['counts']['draw.transaction-pending']>reasons['counts']['draw.previous-pending']
for name in ['N08-CLOCK-PROMOTED-WINDOW','N08-PRESENTATION-PENDING-REASONS']:
    bound(root/'docs/development/contracts'/f'{name}.json')
for name in ['clock-promoted-runtime.log','clock-window-companion.log']:
    receipt=Path(read(bind(base/name))['result']);r=bound(receipt)
    for a in r.get('historicalSourceBindings',[]):bind(a['snapshot'],a['expectedSha256'])
    for p,h in r['binaries'].items():bind(p,h)
for pattern in ['*clock-promoted*.py','*clock-promoted*.mjs','*pending-reasons*.mjs','*pending-reasons*.py','prepare-clock-window-companion.py']:
    for p in(root/'scripts/engine-product').glob(pattern):bind(p)
for pattern in ['clock-promoted*.log','clock-window-companion.log','pending-reasons*.log']:
    for p in base.glob(pattern):
        if not any(x in p.name for x in ['-record','-sync','-planning','-verification']):bind(p)
for pattern in ['clock-promoted-window-adapter-*','pending-reasons-prepare-*','pending-reasons-capture-*']:
    for folder in base.glob(pattern):
        for p in folder.iterdir():
            if p.is_file():bind(p)
archive=Path(tempfile.mkdtemp(prefix='clock-promoted-window-plan-before-',dir=base));aliases=[]
for prefix in ['docs/development','public/engine-product/docs/development']:
    for name in ['ENGINE-DEVELOPMENT.md','ENGINE-CHECKLIST.md','ENGINE-BASELINE.md','ENGINE-BASELINE.json','ENGINE-PLAN.json','RESET-RECORD.md']:
        p=root/prefix/name;q=archive/prefix/name;q.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(p,q);bind(q)
        aliases.append(dict(path=str(p),snapshot=str(q),expectedSha256=hashes[str(q)]))
summary=(
    '在已合入类型化时钟转换的当前源码上复用字节一致的已测Release；544个Rust源文件逐一相同，未替换当前客户端。'
    '附带但未运行的旧Player保留原始两处源码快照；首次构建因其旧源码哈希被拒，失败留存，未将旧Player冒充当前引擎实现。'
    '普通mixed全负载1198对象/32角色、1280x720/DPI1/RTX3060运行4200回调，600预热及3600计量；'
    f"原生提交{ordinary['nativeCommitsPerSecond']:.6f}/s，模拟P95{ordinary['simulationMs']['p95']:.4f}ms，"
    f"CPU回调P95{ordinary['callbackCpuMs']['p95']:.4f}ms，新Tick画面提交{ordinary['newTickImageSubmissionsPerSecond']:.4f}/s，"
    f"新画面提交间隔P95{ordinary['newTickImageSubmissionGapsMs']['p95']:.4f}ms。"
    '因此当前单窗口原生模拟跟上60Hz，整帧/真实呈现尚不达成证明；不得将CPU回调低于16.7ms称作整帧通过。'
    '另一个原负载4200回调窗口只记录既有分支，无新增轮询/任务；3507个成功绘制与标记逐一关联，73个观察末端后的绘制显式排除。'
    f"绘制pending：控制器事务{reasons['counts']['draw.transaction-pending']}次、前主帧{reasons['counts']['draw.previous-pending']}次；"
    f"准备pending：前主帧{reasons['counts']['prepare.previous-pending']}次、控制器事务{reasons['counts']['prepare.transaction-pending']}次。"
    '这些是分支次数及同一渲染器钟的间隔，不是GPU执行时间。两窗口24原负控、14分析负控通过，26进程正常退出，暂停保持和截图检查通过。'
    '生产源、防闪烁设置、主帧屏障、0/4ms两任务限额均不变。')
nextwork=(
    '当前普通mixed窗口原生约60Hz，而新Tick画面提交约47.8/s，优先处理呈现而非继续压缩原生模拟。'
    '绘制pending的888/905来自controllerModelsTransaction尚未就绪；准备任务3260次在前主帧未完成时返回，'
    '但不能据次数断定GPU计算慢或直接移除屏障。下一步对现有准备任务标记第一/第二次任务的实际启动、'
    'controller事务CPU推进开始/结束与现有fence提交/就绪，沿用已测调用分段，不重复通用反序列化普查。'
    '先确认耗时是否在准备内CPU工作还是调度/完成信号，再减少实测重复工作；保持RAF发布和不闪烁。'
    'N08所有三项验收仍NOT_RUN：单mixed窗口不代替全部preset/重复次数、完整GPU/合成呈现或长稳；'
    '历史预算失败、131Rust忽略、听音待验收及堆权限条件继续保留。')
report=dict(identity='n08-clock-promoted-window-progress/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    status='NATIVE_CADENCE_MEASURED_CONTROLLER_PENDING_PRIORITY',productionChanged=False,qualification='NOT_RUN',
    previousVerification=str(previous),previousVerifiedBindings=prior['bindings'],productionSources=production,
    historicalSourceBindings=aliases,gates=gates,analyses=analyses,
    validation=dict(windows=2,callbacks=8400,originalNegativeControls=24,analysisNegativeControls=14,retiredProcesses=26),
    findings=summary,next=nextwork,hashes=hashes)
out=Path(tempfile.mkdtemp(prefix='clock-promoted-window-progress-',dir=base))/'result.json'
out.write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
planpath=root/'docs/development/ENGINE-PLAN.json';plan=read(planpath)
task=next(t for m in plan['milestones']for t in m['tasks']if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING'and all(a['status']=='NOT_RUN'for a in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append(summary);task['implementation']['remaining'][0]=nextwork
planpath.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(path=str(out),status=report['status'],bindings=len(hashes))))
