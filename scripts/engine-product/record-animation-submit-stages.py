"""Bind measured synchronous attribution, failures and unchanged ordinary sources."""
from pathlib import Path
import shutil
exec(compile(Path('scripts/engine-product/record-screenshot-observer-control.py').read_text(encoding='utf-8').split('previous=base/')[0], 'record-screenshot-observer-control.py', 'exec'))
archive=Path(tempfile.mkdtemp(prefix='animation-submit-plan-before-',dir=base));aliases={};oldhashes={}
for prefix in ['docs/development','public/engine-product/docs/development']:
    for name in ['ENGINE-DEVELOPMENT.md','ENGINE-CHECKLIST.md','ENGINE-BASELINE.md','ENGINE-BASELINE.json','ENGINE-PLAN.json','RESET-RECORD.md']:
        p=(root/prefix/name).resolve();s=archive/prefix/name;s.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(p,s)
        aliases[str(p)]=str(s);oldhashes[str(p)]=hashlib.sha256(s.read_bytes()).hexdigest()
original_bind=bind
def bind(path,expected=None):
    key=str(Path(path).resolve())
    return original_bind(aliases[key]if key in aliases and expected==oldhashes[key]else path,expected)
previouspath=base/'main-frame-gpu-final-verification.json';previous=bound(previouspath)
assert previous['status']=='GPU_STAGES_MEASURED_PASSIVE_ANIMATION_WAIT_PRIORITY'
contracts=[]
for name in ['N08-ANIMATION-SUBMIT-STAGES','N08-ANIMATION-DEMAND-STAGES']:
    p=root/'docs/development/contracts'/(name+'.json');c=bound(p);contracts.append(str(p))
    if 'preCaptureCorrection'in c:
        correction=c['preCaptureCorrection']
        for p,h in correction['before'].items():bind(p,h)
        bind(root/correction['failedLog'])
correctionpath=base/'animation-demand-control-repair-r_ol782p/correction.json';correction=bound(correctionpath)
for group in ['before','after']:
    for p,h in correction[group].items():bind(p,h)
bind(correction['failedLog'])
gatepaths=[root/'artifacts/engine-functional/N08/animation-submit-stages/run-0nErnK/result.json',root/'artifacts/engine-functional/N08/animation-demand-stages/run-Mal3Z0/result.json']
folders=[base/'studio-engine-profile-prepared-jm4wu8/capture-j50IHP',base/'studio-engine-profile-prepared-tzMtkW/capture-tjjbJ8']
parents=[];raws=[]
for gatepath,folder in zip(gatepaths,folders):
    gate(gatepath);raw=bound(folder/'result.json');seal=bound(folder/'cadence-passive-result.json');analysis=bound(folder/'animation-submit-stages-analysis.json')
    assert raw['status']=='PASS'and raw['exit']==dict(code=0,signal=None)and not raw.get('forcedCleanup')
    assert raw['retirement']==dict(checked=13,alive=[])and len(raw['runningProcesses']['processes'])==13
    assert raw['measurement']['drawCallbacks']==4200 and len(raw['negativeControls'])==12
    assert raw['rendererHardware']['attributes']['preserveDrawingBuffer']and not raw['rendererHardware']['attributes']['desynchronized']
    assert seal['scalar']['frames']==256 and seal['scalar']['overflow']==0 and seal['browserTrace']==seal['gpuQueries']=='NOT_ENABLED'
    assert analysis['status']=='EXACT_PRE_FENCE_SYNCHRONOUS_WALL_PARTITION'and len(analysis['samples'])==52
    assert not analysis['unpartitionedFences']and len(analysis['negativeControls'])==8
    assert all(abs(sum(s['durations'].values())-s['totalMs'])<.000001 for s in analysis['samples'])
    parents.append(analysis);raws.append(raw)
demand=bound(folders[1]/'animation-demand-stages-analysis.json')
assert demand['status']=='EXACT_REQUEST_DEMAND_SYNCHRONOUS_SUBPARTITION'and len(demand['samples'])==52 and len(demand['negativeControls'])==6
assert [s['fence']for s in demand['samples']]==[s['fence']for s in parents[1]['samples']]
for pattern in ['*animation-submit-stages*.mjs','*animation-demand-stages*.mjs','*animation-submit-stages*.py','*animation-demand-stages*.py']:
    for p in(root/'scripts/engine-product').glob(pattern):bind(p)
for pattern in ['animation-submit-stages-*.log','animation-demand-stages-*.log']:
    for p in base.glob(pattern):
        if not any(v in p.name for v in ['record','sync','planning','verification']):bind(p)
record=dict(identity='n08-animation-submit-stages-progress/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    status='ANIMATION_SYNCHRONOUS_SUBMISSION_FULLY_PARTITIONED',productionChanged=False,qualification='NOT_RUN',
    previousVerification=str(previouspath),historicalSourceBindings=aliases,contracts=contracts,
    gates=[str(p)for p in gatepaths],analyses=[str(p/'animation-submit-stages-analysis.json')for p in folders]+[str(folders[1]/'animation-demand-stages-analysis.json')],
    validation=dict(passiveRAFs=512,partitionedSubmissions=104,longWindowCallbacks=8400,normalRetirements=26,negativeControlExecutions=46),
    firstWindow=dict(total=parents[0]['total'],metrics=parents[0]['metrics'],owners=parents[0]['ownerCounts']),
    refinedWindow=dict(total=parents[1]['total'],metrics=parents[1]['metrics'],owners=parents[1]['ownerCounts'],demand=demand['metrics']),
    findings='Firstwindowrequests-demand2.275ms islargest discretepreparation interval,certificate-submit1.165ms,deformation-submit0.987ms. Refinementwindowdemand2.079ms:palette0.715,bounds0.563,visibility0.573,requestkeys0.123,packet/requests0.071,cadence0.033. No dominant messagevalidation path; costsdistributed amongactualmath andGPUsubmission.',
    failuresPreserved=['Initialprivatebuildfailed LFanchor onCRLFsource; originalscript+contract archived,uniqueassertionsretained,fixedbeforecapture.','Firstanalysisnegativecontrolremoved markeroutsidepartitionednew-fencecohort; failednegativecontrol retained, revisedcontrol corruptsactualfirstanalyzedowner. Samecaptureddata,notresampling.'],
    limitations=['Scalarstagewalltime includes synchronousGLdriver calls andpossibleGC; no claimofpureCPU utilizationor exactdriverqueue.','Twoindependentwindowsare notpairedoptimizationcomparisons. DiagnosticcadenceP9533.2/33.4ms,max50.2/67.3ms retained.','No productionoptimization ornewinputP95thisturn; allno-flicker options unchanged; no newhumanvisualacceptance.','N08A1/A2/A3NOT_RUN; hearingdeferred,heapprivilege absent,131Rustignores andpreviousrejectedcandidates retained.'],
    next='Prioritize measured synchronous work: determine repeated palette/bounds/visibility computations by exactimmutableinputs; profile certificate/deformation submission GL-state/readback boundaries before anychange. Freeze candidate cost/invalidation/semantics anduseordinaryinput/lifecyclecomparison; do notskipchecksorchangeRAF-only/0and4ms/mainbarrier.',
    hashes=hashes)
out=Path(tempfile.mkdtemp(prefix='animation-submit-stages-progress-',dir=base))/'result.json';out.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
planpath=root/'docs/development/ENGINE-PLAN.json';plan=read(planpath);task=next(t for m in plan['milestones']for t in m['tasks']if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING'and all(a['status']=='NOT_RUN'for a in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('新增两轮无浏览器跟踪/无GPU查询的256RAF同步提交分段，104次新动画提交全部完整覆盖，逐样本各段之和等于回调开始至fence提交总时间。首轮均值7.950ms，最大准备段请求/需求2.275ms，证书提交1.165ms、变形提交0.987ms；第二轮总均值7.738ms，需求2.079ms细分为骨骼矩阵准备0.715ms、包围盒0.563ms、可见性0.573ms、资源键0.123ms、消息对象/请求校验0.071ms、更新决策0.033ms。不能把同步GL调用墙钟时间当纯CPU、GPU执行或GC时间，也不能把两独立窗口当性能提升对照。各4200回调、共26出生身份进程正常退出；24原负控、16主分段负控、6子分段负控通过。初次构建CRLF匹配失败及分析负控错选非采样对象失败均保留并修复，未重新采集掩盖失败。生产代码及防闪烁配置未改，未复测输入延迟，资格NOT_RUN。')
task['implementation']['remaining'][0]='同步提交6.87ms未知段已按实际调用分区：需求/可见性、变形提交和证书提交构成主要工作，而非消息对象校验。下一步按精确不可变输入统计骨骼矩阵/包围盒/可见性重复工作，或细分证书及变形提交内GL状态查询/提交等待；只有测出可消除重复工作后才冻结候选、做普通入口输入与生命周期对照。保持主帧完成屏障、数值校验、固定Tick、RAF-only、preserveDrawingBuffer=true、desynchronized=false、0/4ms最大两任务、一次输入替换和取消缓存复用。无新增输入P95或性能资格；N08A1/A2/A3、长时/设备资格NOT_RUN，听音/堆特权/131Rust忽略/全部失败基线保留。'
planpath.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(path=str(out),bindings=len(hashes),status=record['status'])))
