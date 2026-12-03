"""Record exact layout owners and the limit of a startup-window attribution."""
from pathlib import Path
import shutil
exec(compile(Path('scripts/engine-product/record-screenshot-observer-control.py').read_text(encoding='utf-8').split('previous=base/')[0], 'record-screenshot-observer-control.py', 'exec'))
previous=base/'selection-key-final-verification.json'
# Preserve the immutable verified chain by digest. Revalidate current production
# and every new capture dependency; do not rescan all historical binary copies.
prior=read(bind(previous));oldpath=Path(prior['progress']);old=read(bind(oldpath,prior['hashes'][str(oldpath)]))
assert prior['status']=='NATIVE_ATTRIBUTION_REUSED_LOCAL_KEY_COST_REDUCED_ORDINARY_BUDGET_REJECTED'
production=old['productionSources']
for p,h in production.items():bind(p,h)
archive=Path(tempfile.mkdtemp(prefix='layout-invalidation-plan-before-',dir=base));aliases=[]
for prefix in ['docs/development','public/engine-product/docs/development']:
    for name in ['ENGINE-DEVELOPMENT.md','ENGINE-CHECKLIST.md','ENGINE-BASELINE.md','ENGINE-BASELINE.json','ENGINE-PLAN.json','RESET-RECORD.md']:
        p=root/prefix/name;s=archive/prefix/name;s.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(p,s);bind(s)
        aliases.append(dict(path=str(p),expectedSha256=hashes[str(s)],snapshot=str(s)))
contractpath=root/'docs/development/contracts/N08-LAYOUT-INVALIDATION-SCOPES.json';contract=bound(contractpath)
gatepath=root/'artifacts/engine-functional/N08/layout-invalidation-scopes/run-4oMehS/result.json';gate(gatepath)
folder=base/'studio-engine-profile-prepared-MjfUQx/capture-nqbHTA'
raw=bound(folder/'result.json');bound(folder.parent/'prepared.json')
seal=bound(folder/'cadence-browser-result.json')
analysis=bound(folder/'layout-invalidation-scopes-analysis.json');mapped=bound(folder/'layout-writer-source-map.json')
assert raw['status']=='PASS' and raw['exit']==dict(code=0,signal=None) and not raw.get('forcedCleanup')
census=raw['runningProcesses']['processes'];assert len(census)==len({(p['pid'],p['birth'])for p in census})==14
assert all(p['status']=='MEASURED'for p in census) and raw['retirement']==dict(checked=14,alive=[])
assert raw['measurement']['drawCallbacks']==4200 and len(raw['negativeControls'])==12
assert raw['measurement']['drawWindow']['samples']==raw['measurement']['commitWindow']['intervals']==3600
assert raw['rendererHardware']['attributes']['preserveDrawingBuffer'] and not raw['rendererHardware']['attributes']['desynchronized']
assert raw['pause']['afterHold']==dict(tick=raw['pause']['tick'],status='paused')
assert raw['audioClosed']['liveCursors']==0 and raw['audioClosed']['starts']==raw['audioClosed']['stops']
assert seal['status']=='SEALED' and seal['bytes']==26485158 and not seal['dataLossOccurred']
assert seal['scalar']['frames']==64 and seal['scalar']['overflow']==0
assert len(analysis['negativeControls'])==9 and analysis['missingNodes']==1 and analysis['layoutsWithoutRecordedInvalidation']==0
assert analysis['windowMs']==1218.2 and len(analysis['invalidations'])==70
assert mapped['invalidations']==70 and mapped['statusBarInvalidations']==64 and mapped['missingNodes']==1
la=mapped['layoutAssociations'];assert(la['total'],la['onlyStatusBar'],la['other'],la['forcedCallers'])==(66,62,4,3)
assert abs(la['onlyStatusBarWallMs']-9.452)<1e-8 and abs(la['onlyStatusBarCacheWaitOverlapMs']-9.317)<1e-8
assert len(mapped['sourcePositions'])==6 and len(mapped['checks'])==4
f=analysis['fenceAssociation'];assert(f['completeFences'],f['associatedFences'],f['nativeTasks'],f['boundaryClamps'])==(64,64,91,1)
assert len(f['excludedFences'])==2 and not f['unassociatedNativeTasks']
for p in folder.iterdir():
    if p.is_file():bind(p)
failure=bound(base/'layout-invalidation-analyzer-before-oqkvoh13/failure.json')
for row in failure['sources']:bind(row['snapshot'],row['sha256'])
assert 'StopIteration' in(base/'layout-invalidation-analysis.log').read_text(encoding='utf-8-sig')
assert not(base/'layout-invalidation-lint.log').read_text(encoding='utf-8-sig').strip()
for pattern in ['layout-invalidation-build-adapter-*','layout-invalidation-observer-*','layout-invalidation-capture-adapter-*','layout-invalidation-analysis-method-*']:
    for directory in base.glob(pattern):
        for p in directory.iterdir():
            if p.is_file():bind(p)
for p in base.glob('layout-invalidation-*.log'):
    if not any(k in p.name for k in ['-record.log','-sync.log','-planning.log','-verification.log']):bind(p)
for p in(root/'scripts/engine-product').glob('*layout-invalidation*'):
    if p.is_file():bind(p)
summary=(
    '新增当前生产64RAF布局失效/源码栈/后置DOM快照，1218.2ms窗口70次失效中64次映射状态栏文字、3次底部工具计数、'
    '1次Game运行状态、1次UI画布新增、1个已移除节点保留未知。66次Layout均关联到同frame先行失效，62次只含状态栏变化，'
    '累计9.452ms、每次均值0.15245ms，与133.465ms缓存许可等待交集9.317ms占6.981%。'
    '布局+Paint并集21.186ms、等待交集19.747ms；完整layout/paint分类39.951ms还含PrePaint等，不能把所有绘制归给文字更新。'
    '源码位置绑定React nodeValue写入、native-ui-surface首次画布交换，以及EngineViewport尺寸读取和调度器回调；'
    '仅3次Layout处于FunctionCall中，不能把每帧布局称为同步尺寸读阻塞。'
    '64完整fence/91原生缓存任务全部唯一关联，2边界排除、1量化夹取保留；9新负控、4源码映射检查、原4200回调/3600测量/12负控及14PID身份退出通过。'
    'trace26.49MB未溢出；CPU回调P956.8ms、间隔33.4ms不是完整帧或普通输入资格。'
    '首次分析器遗漏父helper收据导致StopIteration，保留失败脚本/日志，补齐hash绑定后分析同一capture，未重采样。'
    '状态栏是当前反复布局的具体触发源，但已测0.15ms/次及7%等待交集不足以认定为此前数十毫秒输入发布延迟主因；'
    '不改文字刷新频率、CSS或原生画布，不重复固定宽度/containment/尺寸读移位。生产哈希及防闪烁路径不变。')
nextwork=(
    '启动期布局来源已定位，停止重复该窗口/宽泛GC/反序列化普查和状态栏微调。当前关键缺口是同一次普通慢输入的完整关键路径：'
    '在600tick预热后、原120输入夹具内，短窗对齐输入派发/回执、私有发布应用、候选提交/ready、实际画面发布与缓存许可任务。'
    '复用保留的精确时钟和像素/发布身份负控；将已有候选排队、主帧屏障、浏览器任务、GPU完成后下一次poll及回读观察成本分开，'
    '不跨窗口相减，不将trace启动期开销或脚本包围壁钟叫原生CPU，不为通过更改100ms预算或重跑选优。'
    '只有输入关键路径中的主要等待有证据时再做不同机制优化；保持当前不闪烁设置、RAF和0/4ms最多2准备任务，生命周期/错误/像素验证及N08全部资格待完成。'
    '听音、管理员堆特权、131Rust忽略、不安装发布边界保留。')
report=dict(identity='n08-layout-invalidation-progress/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    status='CURRENT_LAYOUT_WRITERS_BOUND_INPUT_CRITICAL_PATH_NOT_YET_ATTRIBUTED',productionChanged=False,qualification='NOT_RUN',
    previousVerification=str(previous),previousVerifiedBindings=prior['bindings'],historicalSourceBindings=aliases,productionSources=production,
    contract=str(contractpath),gate=str(gatepath),raw=str(folder/'result.json'),analysis=str(folder/'layout-invalidation-scopes-analysis.json'),mapping=str(folder/'layout-writer-source-map.json'),
    windowMs=analysis['windowMs'],layoutAssociations=la,groups=analysis['groups'],cacheWaitUnion=analysis['cacheWaitUnion'],fenceAssociation=f,
    validation=dict(negativeControls=9,sourceMapChecks=4,callbacks=4200,measured=3600,windowNegativeControls=12,normalProcessRetirements=14),
    findings=summary,next=nextwork,limitations=mapped['limitations']+['No production change, no new ordinary input measurement, no new human flicker acceptance.'],hashes=hashes)
out=Path(tempfile.mkdtemp(prefix='layout-invalidation-progress-',dir=base))/'result.json'
with out.open('x',encoding='utf-8')as stream:json.dump(report,stream,ensure_ascii=False,indent=2);stream.write('\n')
planpath=root/'docs/development/ENGINE-PLAN.json';plan=read(planpath)
task=next(t for m in plan['milestones']for t in m['tasks']if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN'for a in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix());task['implementation']['completed'].append(summary);task['implementation']['remaining'][0]=nextwork
planpath.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(path=str(out),bindings=len(hashes),status=report['status'])))
