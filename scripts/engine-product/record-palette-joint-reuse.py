"""Bind exact reuse, real ordinary promotion and retained preflight/lint failures."""
from pathlib import Path
import shutil
exec(compile(Path('scripts/engine-product/record-screenshot-observer-control.py').read_text(encoding='utf-8').split('previous=base/')[0], 'record-screenshot-observer-control.py', 'exec'))
aliases={};original_bind=bind
def alias(path,snapshot,digest):
    original_bind(snapshot,digest);aliases[(str(Path(path).resolve()),digest)]=str(Path(snapshot).resolve())
archive=Path(tempfile.mkdtemp(prefix='palette-joint-plan-before-',dir=base))
for prefix in ['docs/development','public/engine-product/docs/development']:
    for name in ['ENGINE-DEVELOPMENT.md','ENGINE-CHECKLIST.md','ENGINE-BASELINE.md','ENGINE-BASELINE.json','ENGINE-PLAN.json','RESET-RECORD.md']:
        p=root/prefix/name;s=archive/prefix/name;s.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(p,s);alias(p,s,hashlib.sha256(s.read_bytes()).hexdigest())
contractpath=root/'docs/development/contracts/N08-PALETTE-JOINT-REUSE.json';contract=read(contractpath)
alias(contract['source'],contract['snapshot'],contract['sourceSha256'])
promotionpath=base/'palette-joint-promotion-t75cd352/result.json';promotion=read(promotionpath)
for row in promotion['sources']:alias(row['path'],row['candidate'],row['sha256'])
correctionpath=base/'palette-joint-lint-repair-em21g9ud/correction.json';correction=read(correctionpath)
for snapshot,digest in correction['before'].items():
    path=root/('studio/animation/native-controller-palette.ts'if snapshot.endswith('native-controller-palette.ts')else'scripts/engine-product/palette-joint-promoted.mjs')
    alias(path,snapshot,digest)
def bind(path,expected=None):
    return original_bind(aliases.get((str(Path(path).resolve()),expected),path),expected)
previouspath=base/'animation-submit-stages-final-verification.json';previous=bound(previouspath)
assert previous['status']=='ANIMATION_SYNCHRONOUS_SUBMISSION_FULLY_PARTITIONED'
contracts=[]
for name in ['N08-PALETTE-JOINT-REUSE','N08-PALETTE-JOINT-REUSE-ORDINARY','N08-PALETTE-JOINT-REUSE-ASSEMBLY','N08-PALETTE-JOINT-WINDOW']:
    path=root/'docs/development/contracts'/(name+'.json');bound(path);contracts.append(str(path))
bound(promotionpath);bound(correctionpath)
for p,h in correction['before'].items():bind(p,h)
for p,h in correction['after'].items():bind(p,h)
assert bound(base/'palette-joint-reuse-comment-equivalence.json')['status']=='IDENTICAL_EMITTED_CODE'
def checked(path,count=1):
    r=bound(path);assert r['status']=='PASS'and len(r['cases'])==count and all(c['status']=='PASS'for c in r['cases'])
    assert not r['failures']and not r['skips']and not r['changedInputs'];return r
localpath=root/'artifacts/engine-functional/N08/palette-joint-reuse/run-p1wiml/result.json';local=checked(localpath)['cases'][0]['details']
assert local['decision']=='ELIGIBLE_FOR_ORDINARY_TRIAL'
assert local['verify']['palettePairs']==3200 and local['verify']['invalidPoses']==16 and local['verify']['getterCases']==2
assert len(local['verify']['work'])==40
recorded=[r for r in local['verify']['work']if r['mode']=='recorded'];changed=[r for r in local['verify']['work']if r['mode']=='all-changing']
assert len(recorded)==len(changed)==20
assert all(r['baseline']==1024 and r['candidate']==218 for r in recorded)
assert all(r['baseline']==r['candidate']==1024 for r in changed)
picturepath=root/'artifacts/engine-functional/N08/palette-joint-picture/run-lcgGe8/result.json';pic=checked(picturepath,2)['cases'][0]['details']
assert pic['actualPngEqual']and pic['devicePngEqual']and pic['pointerEqual']and pic['ownedAfterClose']==0
assert pic['asyncProbe']['fences']==pic['asyncProbe']['deleted']==23 and pic['asyncProbe']['ownedSyncs']==0 and pic['asyncProbe']['readbacksBeforeReady']==0
ordinary=[]
for role,task,run,folder in [
 ('control','block128-production','run-sMzoS5','input-capture-page-prepared-fyVvDI/capture-wj2xeD'),
 ('candidate1','block128-production','run-RSfQzB','input-capture-page-prepared-gPZ7tb/capture-eS6JQM'),
 ('candidate2','block128-production','run-tYXeyy','input-capture-page-prepared-gPZ7tb/capture-L3Zf5z'),
 ('promoted','palette-joint-production','run-WygNq5','input-capture-page-prepared-uAA3Sm/capture-yE8L1S')]:
    g=root/'artifacts/engine-functional/N08'/task/run/'result.json';checked(g);folder=base/folder;r=bound(folder/'result.json')
    assert r['status']=='PASS'and len(r['inputs'])==120 and r['retirement']==dict(checked=13,alive=[])and r['exit']==dict(code=0,signal=None)and not r.get('forcedCleanup')
    assert r['optionalStageReports']=='NOT_ENABLED'and all(v=='undefined'for v in r['optionalDiagnostics'].values())
    assert r['webglContext']['preserveDrawingBuffer']and not r['webglContext']['desynchronized']
    for name,n in [('input-latency-analysis',5),('input-publication-gate-analysis',8)]:assert len(bound(folder/(name+'.json'))['negativeControls'])==n
    ordinary.append(dict(role=role,gate=str(g),raw=str(folder/'result.json'),input=r['inputSummary']))
assert all(r['input']['p95UpperBoundMs']<=min(100,ordinary[0]['input']['p95UpperBoundMs']+5)for r in ordinary[1:])
windowlog=(base/'palette-joint-reuse-window.log').read_text(encoding='utf-8-sig').splitlines()
windowresult=json.loads(next(line for line in windowlog if line.startswith('{')))
windowpath=Path(windowresult['raw']);window=bound(windowpath)
windowgate=Path(next(line.split('; ')[-1]for line in windowlog if line.startswith('PASS ')))/'result.json';checked(windowgate)
assert window['status']=='PASS'and window['exit']==dict(code=0,signal=None)and window['retirement']==dict(checked=13,alive=[])and not window.get('forcedCleanup')
assert window['measurement']['drawCallbacks']==4200 and len(window['negativeControls'])==12
assert window['rendererHardware']['attributes']['preserveDrawingBuffer']and not window['rendererHardware']['attributes']['desynchronized']
types=bound(base/'block128-types-Y21Mln/result.json');assert types['status']=='PASS'and not types['diagnostics']
failedgate=bound(root/'artifacts/engine-functional/N08/block128-production/run-5Ff7gU/result.json');assert failedgate['status']=='FAIL'and failedgate['failures']
failed=bound(base/'input-capture-page-prepared-5ygU1P/capture-U7Qsua/result.json');assert failed['status']=='FAIL'and not failed.get('inputs')and failed['cleanupExit']==dict(code=0,signal=None)
assert not bound(base/'palette-joint-reuse-failed-retirement.json')['matchingLiveProcesses']
for pattern in ['*palette-joint*.mjs','*palette-joint*.py']:
    for p in(root/'scripts/engine-product').glob(pattern):bind(p)
for p in base.glob('palette-joint-reuse-*.log'):
    if not any(v in p.name for v in ['record','sync','planning','verification']):bind(p)
current=original_bind(contract['source'])
assert hashes[str(current)]==correction['after'][str(current)]
report=dict(identity='n08-palette-joint-reuse-progress/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),status='PALETTE_JOINT_REUSE_PROMOTED_ORDINARY_VERIFIED',
    productionChanged=True,qualification='NOT_RUN',previousVerification=str(previouspath),
    historicalSourceBindings=[dict(path=p,expectedSha256=h,snapshot=s)for(p,h),s in aliases.items()],
    contracts=contracts,promotion=str(promotionpath),commentCorrection=str(correctionpath),localGate=str(localpath),local=local,
    pictureGate=str(picturepath),picture=pic,ordinary=ordinary,window=dict(gate=str(windowgate),raw=str(windowpath),measurement=window['measurement']),
    validation=dict(realInputs=480,longWindowCallbacks=4200,normalRetirements=65,inputAndWindowNegativeExecutions=64,palettePairs=3200,invalidPoseCases=16,getterCases=2,workComparisonFrames=40,pictureCases=2,retiredSyncs=23),
    findings=['Invocation-local group/bone last-successful exactf64world reuse preservesoriginalinputcopy/inversevalidation andoutputdetachment. Actualrecordedmatrixproducts1024to218perframe;producedjointMatricesreportunchanged. No cross-callstate ornewGPUresources.',
      'Completepalette median1part0.390to0.310ms(20.51percent),4part0.395to0.305ms(22.78percent). All-changingcasehasno productreuseand~4.3percentlocaloverhead; retained,notclaimeduniversalwin.',
      'ControlordinaryP9588.1592ms,candidates78.6641/79.5092ms,currentproduction85.6878ms(max110.9759). All original pixels/publication/lifecycle requirements pass. Separatewindows supportretention/nonregression,notuniversalorphysicalinputspeedup.'],
    failuresPreserved=['Firstcandidateassemblyomittedcomposedmarker;pre-samplingfailurewith0inputs,normalcleanup,no matchinglivepaths butnobirthcensus. Originalfailurebound;correctedexactoriginalpreparationbeforefirsttimingwindow,notperformancefailure retry.','Postpromotionlintrequiredannotations forfixed16slotarrays. Originalfailedlint retained;onlycomments/newlineformattingchanged,emittedcodeidentical,actualsourcebuildandordinarycapture rerun.'],
    limitations=['No newhumanwholeStudioflickeracceptance; contextpreservation,RAF-only,0/4mstasks,mainbarrier unchanged.','N08A1/A2/A3NOT_RUN. Currentinputmax>100msretained;referencequalificationusesP95andisnarrow,notfull60FPS/OSscanout.','Hearingdeferred,heapprivilege absent,131Rustignores andpriorrejectedcandidates preserved.'],
    next='Usecurrentpromotedbaseline forremainingframewaits andperformancequalification. PrioritizemeasuredGPUsubmission/observedcompletion waiting withoutrepeatingalreadycompleted palette/bounds breakdown. Keep noflicker andfullvalidation; noacceptancepromotion untilphasecriteria verified.',hashes=hashes)
out=Path(tempfile.mkdtemp(prefix='palette-joint-reuse-progress-',dir=base))/'result.json';out.write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
planpath=root/'docs/development/ENGINE-PLAN.json';plan=read(planpath);task=next(t for m in plan['milestones']for t in m['tasks']if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING'and all(a['status']=='NOT_RUN'for a in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('已接入单次NativeControllerPalettePlan.prepare内同组/同骨骼精确f64输入的矩阵乘积复用，逐项Object.is保留负零区别，原完整输入复制/逆矩阵校验及独立输出不变，无跨调用缓存和新增GPU资源。32角色实测矩阵乘法1024→218次；完整准备1部件中位0.390→0.310ms（20.51%）、4部件0.395→0.305ms（22.78%），全部输入变化时约4.3%局部开销保留。3200调色板字节对照、16非法姿态、2读取顺序/负零、40帧工作量及持有帧/失败后复用检查通过。普通对照输入P95 88.1592ms、两候选78.6641/79.5092ms，实际生产复验85.6878ms/max110.9759ms，均通过冻结保留门槛；真实场景/指针/设备图像一致、23同步对象回收。另4200回调原生命周期通过；共480输入、65出生身份进程正常退出、64输入及长窗负控执行。首次漏接像素标记的采样前失败及数组lint失败保留；补原步骤、仅注释修复并证实编译输出一致，未重复失败性能样本。生产防闪烁设置未变，N08资格仍NOT_RUN。')
task['implementation']['remaining'][0]='矩阵乘积单次调用精确复用已接入并通过普通输入/画面/生命周期复验。后续基于当前生产基线处理剩余GPU提交与完成观察等待，不重复已完成的需求/骨骼/包围盒分段。不能把局部20%收益或候选78–79ms泛化为端到端保证；生产P95 85.6878ms、max110.9759ms及全变化输入约4.3%局部开销保留。保持完整验证、固定Tick、主帧屏障、RAF-only、preserveDrawingBuffer=true、desynchronized=false、0/4ms最大两任务、一次输入替换。N08A1/A2/A3、长时/设备资格NOT_RUN，听音/堆特权/131Rust忽略/历史失败基线保留。'
planpath.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(path=str(out),bindings=len(hashes),status=report['status'])))
