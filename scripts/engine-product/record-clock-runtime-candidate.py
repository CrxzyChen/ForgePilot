"""Promote only the measured two-file candidate, retaining every failed gate."""
from pathlib import Path
import shutil,sys,re
exec(compile(Path('scripts/engine-product/record-screenshot-observer-control.py').read_text(encoding='utf-8').split('previous=base/')[0],
             'record-screenshot-observer-control.py','exec'))
previous=base/'world-commit-final-verification.json';prior=read(bind(previous))
old=read(bind(prior['progress'],prior['hashes'][prior['progress']]))
production=dict(old['productionSources'])
for p,h in production.items():bind(p,h)
contract=bound(root/'docs/development/contracts/N08-CLOCK-CANDIDATE-RUNTIME.json')
buildpath=base/'clock-candidate-runtime-ceqeva8t/result.json';built=bound(buildpath)
assert built['status']=='PASS'and not built['productionChanged']
assert [len(r['cases'])for r in built['runs']]==[44,23,0]
for run in built['runs']:
    assert run['status']=='PASS'and run['exit']==0
    bind(run['log'],run['logHash'])
for p,h in built['binaries'].items():bind(p,h)
method=bound(buildpath.parent/'method.json')
for p,h in method['candidateHashes'].items():bind(p,h)
correction=bound(buildpath.parent/'coverage-correction.json')
assert len(correction['expectedNames'])==44
failed=read(bind(buildpath.parent/'runs.json'))
assert len(failed)==1 and failed[0]['status']=='FAIL'and failed[0]['exit']==0
nativepath=root/'artifacts/engine-functional/N08/clock-candidate-runtime/run-SdwMaK/result.json'
native=gate(nativepath);details=native['cases'][0]['details']
assert details['decision']=='PROCEED_TO_ORDINARY_INPUT'and details['ticks']==1200
assert details['retiredSessions']==2 and details['completePresentationAndPhysicsEqual']
assert details['summary']['all']['nativeReduction']>=.01
assert all(details['summary'][k]['nativeReduction']>0 for k in ['baselineFirst','candidateFirst'])
comparisonpath=Path(sys.argv[1]).resolve();comparison=bound(comparisonpath)
assert comparison['status']=='FOUR_ORDINARY_WINDOWS_VERIFIED'and comparison['retiredProcesses']==52
assert len(comparison['windows'])==4
for window in comparison['windows']:
    pixel=bound(window['pixel']);pub=bound(window['publication'])
    assert len(pixel['negativeControls'])==5 and len(pub['negativeControls'])==8
    log=Path(window['log']).read_text(encoding='utf-8')
    gpath=Path(re.search(r'cases; (.+)',log).group(1).strip())/'result.json'
    gate(gpath)
for pattern in ['*clock*candidate*.py','*clock*candidate*.mjs','*clock*comparison*.py']:
    for p in(root/'scripts/engine-product').glob(pattern):bind(p)
bind(root/'scripts/engine-product/clock-candidate-studio.mjs')
for p in base.glob('clock-*.log'):
    if not any(word in p.name for word in ['-record','-sync','-planning','-verification']):bind(p)
for pattern in ['clock-runtime-parity-adapter-*','clock-studio-*-adapter-*']:
    for folder in base.glob(pattern):
        for p in folder.iterdir():
            if p.is_file():bind(p)
archive=Path(tempfile.mkdtemp(prefix='clock-runtime-before-',dir=base));aliases=[]
def snapshot(p):
    q=archive/p.relative_to(root);q.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(p,q)
    aliases.append(dict(path=str(p),snapshot=str(q),expectedSha256=hashes[str(bind(q))]))
for prefix in ['docs/development','public/engine-product/docs/development']:
    for name in ['ENGINE-DEVELOPMENT.md','ENGINE-CHECKLIST.md','ENGINE-BASELINE.md','ENGINE-BASELINE.json','ENGINE-PLAN.json','RESET-RECORD.md']:
        snapshot(root/prefix/name)
promoted=comparison['decision']=='PROMOTION_SUPPORTED';changes=[]
for relative in method['changes']:
    p=root/relative;q=buildpath.parent/'isolated-root'/relative
    original=method['sources'][str(p)]
    bind(p,original);bind(q,method['candidateHashes'][str(q)])
    snapshot(p)
    if promoted:
        shutil.copyfile(q,p)
        assert bind(p,hashes[str(q)])
    production[str(p)]=hashes[str(p)]
    changes.append(dict(path=str(p),before=original,after=hashes[str(p)],testedSource=str(q),testedSha256=hashes[str(q)]))
summary=(
    '类型化动画时间转换已在隔离完整运行时验证：44项原动画/嵌套compound及23项会话测试通过；'
    '首次覆盖检查漏计嵌套4项而失败，Cargo实际44项全过，保留原日志并复用结果，未重跑计时。'
    '中立夹具双会话交替执行1200Tick，前600预热、后600计时；完整组件/渲染姿态/物理/音频/UI/存档对照通过，两个会话正常关闭。'
    f"原生Tick均值{details['summary']['all']['nativeMeanMs'][0]:.6f}→{details['summary']['all']['nativeMeanMs'][1]:.6f}ms，"
    f"请求均值{details['summary']['all']['requestMeanMs'][0]:.6f}→{details['summary']['all']['requestMeanMs'][1]:.6f}ms；"
    '两种先后顺序均改善，未启用原生诊断输出。'
    '普通窗口按基线/候选/候选/基线执行，每轮120输入，P95上界依次为'
    +'/'.join(f"{w['input']['p95UpperBoundMs']:.4f}"for w in comparison['windows'])+'ms；'
    '每轮5像素负控及8发布负控通过，52个受测进程正常退出，保留独立100ms预算结果'
    +'/'.join(comparison['budgets'])+'。'
    +('满足预先冻结的增量采用条件，将且仅将两个已测Rust文件合入普通源码。'if promoted else'未满足预先冻结的增量采用条件，保留隔离候选，不合入生产。')
    +'原Clock严格解码、时间/精度检查、固定Tick及失败恢复保持；Studio绘制、GC策略、防闪烁设置均未修改。'
    '普通输入计时包含PNG观察成本，不是物理输入到光子；本轮不完成N08整帧/60Hz/设备资格。')
nextwork=(
    ('当前普通源码已去掉动画时间的重复JSON转换；后续构建应使用该源码，当前用户客户端及普通Release二进制未替换。'if promoted else'该局部候选不进入生产，不重复计时挑选有利结果。')
    +'原生完整Tick的绝对收益约0.235ms，不能解释全部输入延迟；后续针对剩余主项继续测量，沿用已有GC/反序列化/浏览器任务证据及同一输入身份链。'
    '保留固定Tick与防闪烁路径，不重做已解释的通用JSON/管道普查。N08三项验收仍NOT_RUN，历史预算失败、131Rust忽略、听音待验收及堆权限条件全部保留。')
report=dict(identity='n08-clock-runtime-progress/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    status='TYPED_CLOCK_PROMOTED'if promoted else'TYPED_CLOCK_ORDINARY_REJECTED',productionChanged=promoted,qualification='NOT_RUN',
    previousVerification=str(previous),previousVerifiedBindings=prior['bindings'],productionSources=production,
    historicalSourceBindings=aliases,changes=changes,build=str(buildpath),nativeGate=str(nativepath),ordinaryComparison=str(comparisonpath),
    validation=dict(runtimeTests=67,completeStateTicks=1200,measuredTicks=600,ordinaryInputs=480,pixelControls=20,publicationControls=32,retiredProcesses=52),
    nativeSummary=details['summary'],ordinaryMeanP95Ms=comparison['meanP95Ms'],budgets=comparison['budgets'],
    findings=summary,next=nextwork,hashes=hashes)
out=Path(tempfile.mkdtemp(prefix='clock-runtime-progress-',dir=base))/'result.json'
out.write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
planpath=root/'docs/development/ENGINE-PLAN.json';plan=read(planpath)
task=next(t for m in plan['milestones']for t in m['tasks']if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING'and all(a['status']=='NOT_RUN'for a in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append(summary);task['implementation']['remaining'][0]=nextwork
planpath.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(path=str(out),status=report['status'],bindings=len(hashes))))
