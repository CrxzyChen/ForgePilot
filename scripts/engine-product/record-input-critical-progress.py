"""Bind both postwarmup input captures, owner-local attribution and failures."""
from pathlib import Path
import shutil
exec(compile(Path('scripts/engine-product/record-screenshot-observer-control.py').read_text(encoding='utf-8').split('previous=base/')[0],
             'record-screenshot-observer-control.py','exec'))
original_bind=bind;aliases=[]
failure_names=[
    'input-critical-browser-before-g8t7nbhz','input-critical-path-before-mmtgzgf6',
    'input-critical-host-preflight-before-h41u6f2q','input-critical-host-builder-before-y1r93q79',
]
for name in failure_names:
    failure=read(original_bind(base/name/'failure.json'))
    for row in failure['sources']:
        original_bind(row['snapshot'],row['sha256'])
        aliases.append(dict(path=row['path'],expectedSha256=row['sha256'],snapshot=row['snapshot']))
def bind(path,expected=None):
    p=Path(path).resolve()
    if expected is not None:
        matches=[a for a in aliases if Path(a['path']).resolve()==p and a['expectedSha256']==expected]
        if matches:
            # Historical evidence retains its exact file; current sources are
            # bound separately, never relabelled with an older expected hash.
            return original_bind(matches[0]['snapshot'],expected)
    return original_bind(p,expected)

previous=base/'layout-invalidation-final-verification.json'
prior=read(bind(previous));oldpath=Path(prior['progress']);old=read(bind(oldpath,prior['hashes'][str(oldpath)]))
assert prior['status']=='CURRENT_LAYOUT_WRITERS_BOUND_INPUT_CRITICAL_PATH_NOT_YET_ATTRIBUTED'
production=old['productionSources']
for p,h in production.items():bind(p,h)
archive=Path(tempfile.mkdtemp(prefix='input-critical-plan-before-',dir=base))
for prefix in ['docs/development','public/engine-product/docs/development']:
    for name in ['ENGINE-DEVELOPMENT.md','ENGINE-CHECKLIST.md','ENGINE-BASELINE.md','ENGINE-BASELINE.json','ENGINE-PLAN.json','RESET-RECORD.md']:
        p=root/prefix/name;s=archive/prefix/name;s.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(p,s);bind(s)
        aliases.append(dict(path=str(p),expectedSha256=hashes[str(s)],snapshot=str(s)))
for name in ['N08-INPUT-CRITICAL-WINDOW','N08-INPUT-CRITICAL-HOST']:
    bound(root/'docs/development/contracts'/f'{name}.json')
captures=[]
for kind,run,relative,tracebytes in [
    ('input-critical-window','run-1PHUxu','input-capture-page-prepared-dV6GnM/capture-E1502C',14905602),
    ('input-critical-host','run-Vu6vj9','input-capture-page-prepared-oKaA1n/capture-1CcbIo',14126226),
]:
    gatepath=root/'artifacts/engine-functional/N08'/kind/run/'result.json';gate(gatepath)
    folder=base/relative;raw=bound(folder/'result.json');bound(folder.parent/'prepared.json')
    seal=bound(folder/'cadence-browser-result.json')
    browser=bound(folder/'layout-invalidation-scopes-analysis.json')
    critical=bound(folder/'input-critical-path-analysis.json')
    pixels=bound(folder/'input-latency-analysis.json');publication=bound(folder/'input-publication-gate-analysis.json')
    assert raw['status']=='PASS' and raw['exit']==dict(code=0,signal=None) and not raw.get('forcedCleanup')
    census=raw['runningProcesses']['processes']
    assert len(census)==len({(p['pid'],p['birth'])for p in census})==14 and all(p['status']=='MEASURED'for p in census)
    assert raw['retirement']==dict(checked=14,alive=[])
    assert len(raw['inputs'])==len(raw['inputRendererTimes'])==120 and raw['warmup']['tick']>=600 and raw['warmup']['drained']
    assert raw['webglContext']['preserveDrawingBuffer'] and not raw['webglContext']['desynchronized']
    assert raw['audioClosed']['liveCursors']==0 and raw['audioClosed']['starts']==raw['audioClosed']['stops']
    assert seal['status']=='SEALED' and seal['bytes']==tracebytes and not seal['dataLossOccurred']
    assert seal['scalar']['frames']==64 and seal['scalar']['overflow']==0
    assert critical['completeInputs']==7 and len(critical['excluded'])==113 and len(critical['negativeControls'])==11
    assert len(browser['negativeControls'])==9 and browser['drawObservation']=='NOT_ENABLED_INPUT_HARNESS'
    assert len(pixels['negativeControls'])==5 and pixels['qualification']=='NOT_RUN_DIAGNOSTIC_TRACE'
    assert len(publication['negativeControls'])==8
    for p in folder.iterdir():
        if p.is_file():bind(p)
    captures.append(dict(gate=str(gatepath),raw=str(folder/'result.json'),critical=str(folder/'input-critical-path-analysis.json'),
                         browser=str(folder/'layout-invalidation-scopes-analysis.json'),completeInputs=7,excludedInputs=113,
                         traceBytes=tracebytes,phaseSummary=critical['summary'],diagnosticInput=raw['inputSummary']))
folder=Path(captures[1]['raw']).parent
host=bound(folder/'input-critical-host-analysis.json');worker=bound(folder/'input-worker-stages-analysis.json')
ledger=bound(folder/'input-critical-ledger-analysis.json')
assert len(host['hostNegativeControls'])==10 and len(worker['negativeControls'])==12 and len(ledger['negativeControls'])==8
assert len(host['joined'])==7 and len(ledger['rows'])==120
assert host['rendererSubset']['host']['queued->request']['mean']>host['rendererSubset']['host']['publishing->published']['mean']
assert abs(ledger['rendererSubset']['simulationWallMs']['mean']-3.6234142857)<1e-6
assert 'assert draws' in (base/'input-critical-browser-analysis.log').read_text(encoding='utf-8-sig')
assert "KeyError: 'start'" in (base/'input-critical-path-analysis.log').read_text(encoding='utf-8-sig')
assert 'ENOENT' in (base/'input-critical-host-publication.log').read_text(encoding='utf-8-sig')
assert 'IndexError' in (base/'input-critical-host-browser.log').read_text(encoding='utf-8-sig')
assert 'eslint.config' in (base/'input-critical-final-lint.log').read_text(encoding='utf-8-sig')
assert 'no-implied-eval' in (base/'input-critical-final-oxlint.log').read_text(encoding='utf-8-sig')
assert not (base/'input-critical-final-oxlint-v2.log').read_text(encoding='utf-8-sig').strip()
assert 'already been declared' in (base/'input-critical-preflight-check.log').read_text(encoding='utf-8-sig')
preflight=read(base/'input-critical-preflight-check-v2.log')
assert preflight['status']=='IDENTICAL_PREFLIGHT_HOOK_AND_EDITS'
bind(preflight['preflightModule'],preflight['sha256'])
for pattern in ['input-critical-*','input-critical-host-*']:
    for directory in base.glob(pattern):
        if directory.is_dir():
            for p in directory.iterdir():
                if p.is_file():bind(p)
for p in base.glob('input-critical*.log'):
    if not any(k in p.name for k in ['-record.log','-sync.log','-planning.log','-verification.log']):bind(p)
for p in(root/'scripts/engine-product').glob('*input-critical*'):
    if p.is_file():bind(p)
summary=(
    '新增600tick预热后原120输入夹具内64RAF跟踪，两窗各7完整输入、113窗外/边界排除；240次实际像素与发布身份检查、'
    '每窗5像素/8发布/9浏览器/11关键路径负控及共28PID身份正常退出通过。首窗输入到应用均值25.24ms、候选准备11.83ms、'
    'ready到绘制提交8.50ms；第二窗加入同输入宿主/worker阶段后分别31.43/9.70/4.33ms，不能把两窗差值称优化效果。'
    '第二窗同7输入宿主排队11.23ms、请求往返11.65ms、发布1.09ms；worker传输及排队余量0.56ms、主进程回复解码0.018ms。'
    '原生请求6.78ms中原生tick壁钟3.62ms、非tick余量3.16ms；全部120输入对应为7.80/4.18/3.62ms。'
    '渲染端输入到应用区间反序列化均值0.627ms、GC均值2.44ms/中位1.249ms/单次最大9.551ms、layout/paint1.237ms、'
    'GPU客户端同步等待3.251ms；脚本包围15.374ms不是原生CPU自身耗时。宿主阶段外余量7.406ms仍合含发送、交付和渲染端排队。'
    '10宿主/12worker/8ledger负控通过；只减各自时钟或同请求完整嵌套时长，不相减原生完成时间与JS时钟。'
    '保留首次分析器draw事件缺失、fence端点KeyError、普通多bundle探针计数预检失败、像素分析依赖未完成/漏gate参数、'
    '误用ESLint配置、预检Function lint及验证wrapper重复变量等失败；更正工具后分析相同capture，未为结果重采。'
    '修复隔离构建器以落盘模块做预检，变更前源码/合同存档，证明hook和全部转换完全相同；当前oxlint通过。'
    '两诊断窗P95上界88.8948/88.1846ms不计普通性能资格；保留最近普通对照127.5045ms失败与被拒候选。'
    '主项现为权威tick前排队和请求处理，不支持将反序列化视为主要瓶颈；GC有偶发长项但没有分配因果。'
    '本轮无生产优化，防闪烁上下文、RAF主帧屏障及0/4ms最多2准备任务不变，N08资格仍NOT_RUN。')
nextwork=(
    '停止宽泛GC/布局/反序列化普查与已拒候选重测。针对第二窗同输入归因的两个明确缺口继续：'
    '宿主queued→request均值11.23ms需区分原生60Hz permit等待、主进程交付和busy；不能用提前执行权威tick换延迟。'
    '原生请求非tick余量3.16ms需在已有NativeRuntimeClient真实请求路径分开JSON编码、管道等待、响应拼装/JSON.parse；'
    '保持有界、输入身份关联、原tick ledger与各时钟归属，避免再开全流程探针。'
    '宿主阶段外7.41ms只能作发送/交付合计，需边界锚点才能归因渲染端阻塞；已有浏览器壁钟包围不代表CPU。'
    '只有测出可避免的主要重复工作再做不同机制候选，验证结果/生命周期/错误传播与普通120输入预算，不跳过断言或重跑选优。'
    '保持不闪烁路径；听音、管理员堆特权、131Rust忽略及不安装发布边界保留。')
report=dict(identity='n08-input-critical-progress/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    status='POSTWARMUP_INPUT_HOST_RPC_NATIVE_TICK_ATTRIBUTED_OPTIMIZATION_PENDING',productionChanged=False,qualification='NOT_RUN',
    previousVerification=str(previous),previousVerifiedBindings=prior['bindings'],historicalSourceBindings=aliases,
    productionSources=production,captures=captures,host=str(folder/'input-critical-host-analysis.json'),ledger=str(folder/'input-critical-ledger-analysis.json'),
    hostAll120=host['all120'],hostRendererSubset=host['rendererSubset'],nativeAll120=ledger['all120'],nativeRendererSubset=ledger['rendererSubset'],
    browserInvocationToApplied=ledger['browserInvocationToApplied'],enclosingDifferenceMs=host['enclosingDifferenceMs'],
    validation=dict(captures=2,inputs=240,completeRendererInputs=14,normalProcessRetirements=28,
                    pixelNegativeControls=10,publicationNegativeControls=16,browserNegativeControls=18,criticalPathNegativeControls=22,
                    hostNegativeControls=10,workerNegativeControls=12,ledgerNegativeControls=8),
    findings=summary,next=nextwork,limitations=host['limitations']+ledger['limitations'],hashes=hashes)
out=Path(tempfile.mkdtemp(prefix='input-critical-progress-',dir=base))/'result.json'
with out.open('x',encoding='utf-8')as stream:json.dump(report,stream,ensure_ascii=False,indent=2);stream.write('\n')
planpath=root/'docs/development/ENGINE-PLAN.json';plan=read(planpath)
task=next(t for m in plan['milestones']for t in m['tasks']if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN'for a in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix());task['implementation']['completed'].append(summary);task['implementation']['remaining'][0]=nextwork
planpath.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(path=str(out),bindings=len(hashes),status=report['status'])))
