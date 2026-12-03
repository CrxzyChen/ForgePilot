"""Bind GPU intervals and passive control; correct the window-scoped priority."""
from pathlib import Path
import shutil
exec(compile(Path('scripts/engine-product/record-screenshot-observer-control.py').read_text(encoding='utf-8').split('previous=base/')[0], 'record-screenshot-observer-control.py', 'exec'))
archive=Path(tempfile.mkdtemp(prefix='main-frame-gpu-plan-before-',dir=base));aliases={};oldhashes={}
for prefix in ['docs/development','public/engine-product/docs/development']:
    for name in ['ENGINE-DEVELOPMENT.md','ENGINE-CHECKLIST.md','ENGINE-BASELINE.md','ENGINE-BASELINE.json','ENGINE-PLAN.json','RESET-RECORD.md']:
        p=(root/prefix/name).resolve();s=archive/prefix/name;s.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(p,s)
        aliases[str(p)]=str(s);oldhashes[str(p)]=hashlib.sha256(s.read_bytes()).hexdigest()
original_bind=bind
def bind(path,expected=None):
    key=str(Path(path).resolve())
    return original_bind(aliases[key]if key in aliases and expected==oldhashes[key]else path,expected)
previouspath=base/'cadence-final-verification.json';previous=bound(previouspath)
assert previous['status']=='PENDING_MAIN_FRAME_WAIT_LOCALIZED_WITH_BROWSER_SPANS'
contracts=[]
for name in ['N08-MAIN-FRAME-GPU','N08-MAIN-FRAME-GPU-ANALYSIS','N08-CADENCE-PASSIVE']:
    p=root/'docs/development/contracts'/(name+'.json');c=bound(p);contracts.append(str(p))
    for key in ['preCollectionCorrection','stripModeCorrection']:
        if key in c:
            for path,digest in c[key]['before'].items():bind(path,digest)
            bind(c[key]['failedLog'])
observerpath=root/'artifacts/engine-functional/N08/main-frame-gpu-observer/run-E0JoiU/result.json';observer=bound(observerpath)
assert observer['status']=='PASS'and len(observer['cases'])==2 and all(c['status']=='PASS'for c in observer['cases'])
assert not observer['failures']and not observer['skips']and not observer['changedInputs']
assert observer['cases'][0]['details']==dict(frames=2,intervals=8,readsBeforeAvailable=0,ownedAfter=0)
assert len(observer['cases'][1]['details']['faults'])==10 and observer['cases'][1]['details']['ownedAfter']==0
gpugate=root/'artifacts/engine-functional/N08/main-frame-gpu-window/run-aBtiR9/result.json';gate(gpugate)
passivegate=root/'artifacts/engine-functional/N08/cadence-passive-window/run-Y4CNR0/result.json';gate(passivegate)
gpufolder=base/'studio-engine-profile-prepared-H0fT7e/capture-WwxURn'
passivefolder=base/'studio-engine-profile-prepared-gvLuZW/capture-I54Uuw'
for folder in [gpufolder,passivefolder]:
    r=bound(folder/'result.json')
    assert r['status']=='PASS'and r['exit']==dict(code=0,signal=None)and not r.get('forcedCleanup')
    assert r['retirement']==dict(checked=13,alive=[])and len(r['runningProcesses']['processes'])==13
    assert len(r['negativeControls'])==12 and r['measurement']['drawCallbacks']==4200
    assert r['rendererHardware']['attributes']['preserveDrawingBuffer']and not r['rendererHardware']['attributes']['desynchronized']
gpu=bound(gpufolder/'main-frame-gpu-analysis.json');bound(gpufolder/'main-frame-gpu.json')
assert gpu['status']=='ALL128_MAIN_FRAMES_FOUR_GPU_INTERVALS_MATCH_ACTUAL_DRAWS'
assert gpu['frames']==128 and gpu['intervals']==512 and len(gpu['negativeControls'])==8
passive=bound(passivefolder/'cadence-passive-analysis.json');bound(passivefolder/'cadence-passive-result.json')
assert passive['status']=='PASSIVE256RAF_EXACT_FENCE_CLASSIFICATION_NO_BROWSER_OR_GPU_QUERY'
assert len(passive['negativeControls'])==8 and passive['normalRetirements']==13
assert passive['drawResults']=={'draw-success':204,'draw-pending':52}
assert passive['fences']['counts']=={'previous-main-frame-pending':0,'animation-output-pending':47,'new-animation-output-submitted':5,'unclassified':0}
owner=bound(passivefolder/'animation-submission-owner-analysis.json')
assert owner['status']=='EXACT_PASSIVE_ANIMATION_SUBMISSION_OWNER_ATTRIBUTION'and len(owner['samples'])==51 and len(owner['negativeControls'])==8
assert {k:v['n']for k,v in owner['byOwner'].items()}=={'raf:0':5,'task:0':10,'task:4':36}
for pattern in ['*main-frame-gpu*.mjs','*main-frame-gpu*.ts','*main-frame-gpu*.py','*cadence-passive*.mjs','*cadence-passive*.py']:
    for p in(root/'scripts/engine-product').glob(pattern):bind(p)
for p in base.glob('main-frame-gpu-*.log'):
    if not any(x in p.name for x in ['record','sync','planning','verification']):bind(p)
record=dict(identity='n08-main-frame-gpu-progress/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    status='GPU_STAGES_MEASURED_PASSIVE_ANIMATION_WAIT_PRIORITY',productionChanged=False,qualification='NOT_RUN',
    previousVerification=str(previouspath),historicalSourceBindings=aliases,contracts=contracts,
    gates=[str(observerpath),str(gpugate),str(passivegate)],
    gpuAnalysis=str(gpufolder/'main-frame-gpu-analysis.json'),passiveAnalysis=str(passivefolder/'cadence-passive-analysis.json'),
    ownerAnalysis=str(passivefolder/'animation-submission-owner-analysis.json'),
    validation=dict(observerCases=2,observerFaults=10,gpuFrames=128,gpuIntervals=512,passiveRAFs=256,longWindowCallbacks=8400,normalRetirements=26,negativeControlExecutions=48),
    gpu={k:gpu[k]for k in ['gpuStages','gpuStageTotalShare','totalGpu','cpuSubmissionSpan','observedFenceReady']},
    passive={k:passive[k]for k in ['windowMs','drawResults','rafCadence','successfulDrawGaps','longGaps','longWithPending']},
    pendingCounts=passive['fences']['counts'],observedReadiness=passive['fences']['observedReadiness'],
    submissionOwner=dict(metrics=owner['metrics'],byOwner=owner['byOwner']),
    correction='Prior tracedwindow83/119mainwait doesnotgeneralize: passivewindow0/52mainwait,47animationwait+5animationnewsubmission. Separatewindows,notcontrolledcausalobserver-overheadmeasurement. Practicalpriority is animation preparation/submission/observation,not blindlymainGPUshaderwork.',
    failuresPreserved=['Pre-capture TS2345 literalunion typecheck failure and Node strip-only parameter-property failure retained with original bytes. Both fixed before capture; no timing resampling.','Prior32MiBbrowsertrace failure,wrong13ownercensus assertion,all rejected optimization candidates and qualification failures remain bound.'],
    limitations=['GPUelapsedinterval mayincludeGPUidle betweencommands; cannot subtract from observedfencewait to inventdriverqueue. NoGPUhardwareutilization/OSpresentation/photons.','PassiveotherOwnerWall mean6.8667ms is synchronouscallbackelapsed,notpureCPUtime. No browser/GC trace enabled inpassivewindow.','First128GPUframes and256passiveRAFs are diagnostic,notsteady-stateperformancequalification. No newinputlatencysamples orhumanflickeracceptance.','Productionblock128/RAF-only/preserveDrawingBuffertrue/desynchronizedfalse/0and4msmax2tasks/oneinputreplacement unchanged.','N08A1/A2/A3NOT_RUN; hearingdeferred,heapprivilege absent,131Rustignores retained.'],
    next='Split animation preparation ownerStart-to-fenceSubmit (mean7.633ms; mainready getError0.767ms; other6.867ms) into existing validation/material/resource/animation submission calls.36/51submissions occur insecond4mstask; measure actualwork before altering scheduling. Keep mainbarrier,checks,boundedtasks andno-flicker settings.',hashes=hashes)
out=Path(tempfile.mkdtemp(prefix='main-frame-gpu-progress-',dir=base))/'result.json'
out.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
planpath=root/'docs/development/ENGINE-PLAN.json';plan=read(planpath)
task=next(t for m in plan['milestones']for t in m['tasks']if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING'and all(a['status']=='NOT_RUN'for a in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('主帧四阶段GPU诊断128帧/512查询全部与实际绘制身份和Tick匹配，查询正常回收；GPU区间合计均值2.909ms/P95 4.539ms，主绘制均值2.018ms约69.38%，阴影0.450ms、设置0.217ms、覆盖合成0.223ms。独立关闭浏览器跟踪和GPU查询的256RAF被动窗口204成功/52待完成，其中47动画输出等待、5新动画提交、0上一主帧背压；修正上一跟踪窗口83/119主帧等待不能推广到普通运行。51次动画提交中36次位于第二个4ms任务、10次首任务、5次RAF；回调开始到提交均值7.633ms，上一主帧getError均值0.767ms，其他同步回调耗时6.867ms，尚不能当作纯CPU/驱动时间。两轮各4200回调、各12原负控、共26出生身份进程正常退出；两个观测器用例含10故障、8GPU分析负控、8被动分析负控、8提交归属负控通过。类型检查和Node strip模式初次失败保留、采集前修复。未更改生产路径、未复测输入P95，资格NOT_RUN。')
task['implementation']['remaining'][0]='以无浏览器跟踪/GPU查询的被动窗口为下一诊断依据：52待完成全部动画输出路径，上一跟踪窗口主帧83/119只能描述其自身。优先细分51次动画提交回调中的7.633ms（主帧getError0.767ms之外6.867ms），定位验证/材质/资源/动画提交具体重复工作；36/51发生在第二个4ms任务，先量实际耗时再决定优化。四阶段主帧GPU总均值2.909ms不等于驱动排队；独立窗口不是因果ABBA，不推算浏览器跟踪开销百分比或新输入延迟。保留主帧屏障、数值检查、固定Tick、RAF-only、preserveDrawingBuffer=true、desynchronized=false、0/4ms最大两任务、一次输入替换和取消缓存复用。N08A1/A2/A3、长时/设备资格仍NOT_RUN，听音/堆特权/131Rust忽略/全部失败基线保留。'
planpath.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(path=str(out),bindings=len(hashes),status=record['status'])))
