"""Bind measured cancellation work, exact candidate gates and ordinary production."""
from pathlib import Path
import shutil
exec(compile(Path('scripts/engine-product/record-screenshot-observer-control.py').read_text(encoding='utf-8').split('previous=base/')[0], 'record-screenshot-observer-control.py', 'exec'))
promotionpath=base/'cancel-numeric-promotion-mfy00zp3/result.json';promotion=read(promotionpath)
archive=Path(tempfile.mkdtemp(prefix='cancel-numeric-plan-before-',dir=base));aliases={};oldhashes={}
for prefix in ['docs/development','public/engine-product/docs/development']:
    for name in ['ENGINE-DEVELOPMENT.md','ENGINE-CHECKLIST.md','ENGINE-BASELINE.md','ENGINE-BASELINE.json','ENGINE-PLAN.json','RESET-RECORD.md']:
        source=(root/prefix/name).resolve();target=archive/prefix/name;target.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(source,target);aliases[str(source)]=str(target);oldhashes[str(source)]=hashlib.sha256(target.read_bytes()).hexdigest()
for row in promotion['changes']:aliases[row['path']]=row['before'];oldhashes[row['path']]=row['beforeSha256']
ordinary_bind=bind
def bind(path,expected=None):
    key=str(Path(path).resolve())
    return ordinary_bind(aliases[key] if key in aliases and expected==oldhashes[key] else path,expected)
previous=bound(base/'target-preparation-final-verification.json');bound(promotionpath)
for row in promotion['changes']:
    bind(row['before'],row['beforeSha256']);ordinary_bind(row['path'],row['sha256']);bind(row['candidate'],row['candidateSha256']);assert row['sha256']==row['candidateSha256']
contracts=[]
for name in ['N08-TARGET-RESOURCE-PARTS.json','N08-TARGET-RESOURCE-ANALYSIS.json','N08-CANCEL-NUMERIC-CACHE.json','N08-CANCEL-NUMERIC-PRODUCTION.json']:
    p=root/'docs/development/contracts'/name;c=bound(p)
    for row in c['sources']:bind(row['path'],row['sha256'])
    for key in ['preCollectionCorrection','preWindowCorrection']:
        if key in c:bind(c[key]['previous'],c[key]['sha256'])
    if 'correction'in c:
        x=c['correction'];bind(x['previous'],x['previousSha256']);bind(x['previousSource'],x['previousSourceSha256']);bind(x['failure'])
    contracts.append(str(p))
def capture(gatepath,rawpath,parts):
    g=gate(gatepath);raw=bound(rawpath);folder=Path(rawpath).parent
    assert raw['status']=='PASS' and len(raw['inputs'])==120 and raw['retirement']==dict(checked=13,alive=[]) and raw['exit']==dict(code=0,signal=None) and not raw.get('forcedCleanup')
    assert raw['webglContext']['preserveDrawingBuffer'] and not raw['webglContext']['desynchronized'] and raw['inputSummary']['budget']=='PASS'
    names=[('input-latency-analysis',5),('input-publication-gate-analysis',8)]
    if parts:names += [('current-presentation-queue-analysis',6),('presentation-instances-analysis',10),('target-resource-analysis',10)]
    reports={}
    for name,count in names:
        p=folder/(name+'.json');a=bound(p);assert len(a['negativeControls'])==count;reports[name]=str(p)
    if parts:
        assert len(read(reports['current-presentation-queue-analysis'])['queueNegativeControls'])==8
        a=read(reports['target-resource-analysis']);assert a['status']=='ALL20_EXACT_INSTANCE_RESOURCE_PARTITION' and a['matched']==20 and not a['unmatched']
    return dict(gate=str(gatepath),raw=str(rawpath),input=raw['inputSummary'],analyses=reports)
firstfolder=base/'input-capture-page-prepared-HjP9Me/capture-CI5fXj'
first=capture(root/'artifacts/engine-functional/N08/target-resource-parts/run-ErDlOj/result.json',firstfolder/'result.json',True)
a=read(firstfolder/'target-resource-analysis.json');instances=read(firstfolder/'presentation-instances-analysis.json');canceled={f['id']for f in instances['canceledFrames']}
heavy=[r for r in a['rows']if r['work']['model_matrices_prepared']==1152]
assert len(heavy)==6 and all(r['instance']-1 in canceled for r in heavy)
assert all(r['work']['model_matrices_prepared']<=128 for r in a['rows']if r not in heavy)
assert len(a['retainedCostRows'])==8
unitpath=root/'artifacts/engine-functional/N08/cancel-numeric-cache/run-KAnkcz/result.json';unit=bound(unitpath)
assert unit['status']=='PASS' and len(unit['cases'])==4 and all(c['status']=='PASS'for c in unit['cases']) and not unit['failures'] and not unit['skips'] and not unit['changedInputs']
assert unit['cases'][0]['details']['avoidedMatrixPreparations']==23040
gpupath=root/'artifacts/engine-functional/N08/cancel-numeric-gpu/run-UsRj6F/result.json';gpu=gate(gpupath);detail=gpu['cases'][0]['details']
assert detail['actualPngEqual'] and detail['devicePngEqual'] and detail['ownedAfterClose']==0 and detail['syncsRetired']==17 and detail['forcedGpuPendingCancellation']
comparisonpath=base/'cancel-numeric-windows-v6jh36wr/result.json';comparison=bound(comparisonpath)
assert comparison['decision']=='CANDIDATE_MEETS_WINDOW_GUARDS' and all(comparison['checks'].values()) and len(comparison['captures'])==3
windows=[]
for c in comparison['captures']:windows.append(capture(Path(c['gate']),Path(c['raw']),True))
for run in comparison['runs']:assert run['exit']==0;bind(run['log'],run['sha256'])
bind(comparisonpath.parent/'method.json')
ordinaryfolder=base/'input-capture-page-prepared-vIa5Tl/capture-zSoXsy'
ordinary=capture(root/'artifacts/engine-functional/N08/cancel-numeric-production/run-hdOg09/result.json',ordinaryfolder/'result.json',False)
raw=read(ordinaryfolder/'result.json');assert raw['optionalDiagnostics']==dict(fence='undefined',gpu='undefined',schedule='undefined',drawControl='undefined') and raw['optionalStageReports']=='NOT_ENABLED'
typespath=base/'pending-input-types-Yt3bJa/result.json';types=bound(typespath);assert types['status']=='PASS' and not types['diagnostics']
for pattern in ['*target-resource*.mjs','*target-resource*.py','*cancel-numeric*.mjs','*cancel-numeric*.py']:
    for p in (root/'scripts/engine-product').glob(pattern):bind(p)
for prefix in ['target-resource','cancel-numeric']:
    for p in base.glob(prefix+'-*.log'):
        if not any(x in p.name for x in ['record','sync','planning','verification']):bind(p)
bind(__file__)
before=(comparison['captures'][0]['targetMeanMs']+comparison['captures'][2]['targetMeanMs'])/2;after=comparison['captures'][1]['targetMeanMs']
matrixbefore=(comparison['captures'][0]['matrixMeanMs']+comparison['captures'][2]['matrixMeanMs'])/2;matrixafter=comparison['captures'][1]['matrixMeanMs']
record=dict(identity='n08-cancel-numeric-production-progress/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),status='BENIGN_CANCELLATION_REUSE_PROMOTED_ORDINARY_INPUT_VERIFIED',productionChanged=True,qualification='NOT_RUN',previousVerification=str(base/'target-preparation-final-verification.json'),historicalSourceBindings=aliases,contracts=contracts,
    promotion=str(promotionpath),changed=promotion['changes'],resourceMeasurement=first,resourceParts=a['summary'],heavyTargetAssociation=dict(targets=20,fullRebuildTargets=6,allImmediatelyAfterCancel=True,retainedPictureRows=8),
    unit=str(unitpath),gpu=str(gpupath),comparison=str(comparisonpath),windows=windows,ordinary=ordinary,typecheck=str(typespath),
    measured=dict(baselineMeanTargetPreparationMs=before,candidateTargetPreparationMs=after,reductionFraction=1-after/before,baselineMeanMatrixMs=matrixbefore,candidateMatrixMs=matrixafter,baselineMeanInputP95Ms=comparison['baselineMeanP95Ms'],candidateInputP95Ms=comparison['candidateP95Ms']),
    validation=dict(currentTurnRealInputs=600,normalRetirements=65,negativeCheckExecutions=201,numericCases=4,actualGpuCases=1,ordinaryTypeDiagnostics=0),
    findings=['Exact20 presentation instances locate resource mean6.425ms: animation_prepare2.505,demand_and_cadence2.425,actor_controls0.965ms. Initial analyser rejected eight retained_picture rows withID0; they are in-run retained pixel paths, not pretrace rows. Corrected recorded interpretation, all20 target identities still required.',
      'All6 full1152matrix rebuild target frames immediately followed canceled candidate. Other14 targets prepared120–128matrices. Renderer finally cleared all numerical caches on ordinary iterator.return as well as exception.',
      'Production cancellation now retires current matrix/frustum visit stamps while preserving valid exact bounded numerical rows. Any caught exception still clears. Controller bounds, GPU cleanup, source/generation replacement and disposal unchanged.',
      'Three full120windows baseline/candidate/baseline P95=88.2825/86.4015/84.3265ms. Candidate vs baselineaverage+0.097ms, effectively unchanged; no end-to-end gain claimed. Target preparation mean16.1625→12.625ms(~21.9% reduction), matrix subcost3.755→1.615ms. Cohorts differ in cancellation frequency; exact unit work and8actual candidate replaced targets confirm no fullrebuild.',
      'Ordinary production120inputP9583.1375ms,max106.6456ms,13normalretirements; alloptionaldiagnostics absent. This standalone result is not a paired ordinary speedup or physical input-to-photon qualification.'],
    retainedToolFailures=['Initial resource-builder allowance anchor matched main and resource paths; failed build retained then exact resource anchor used.','prefer-const and isolated local module-name lint failures retained, corrected lint passed.','Initial resource analyser assumed every completed record owned a new instance; eight retained_picture rows explicit, zero cost, original data unchanged; frozen correction and failed log retained.'],
    limitations=['No new human flicker acceptance; preserved buffer,synchronized context,RAF-only and one-input replacement unchanged.','N08-02 A1/A2/A3,full16.7msframe/60Hz/60minute/multidevice qualification remain NOT_RUN.','Prior76negativeCPUdelta failure,131Rustignores,listening and privilegedheap deferrals remain retained.','Input long tail remains; maximum106.6456ms ordinary. Next investigate controller demand and output acquisition with exact frame identity rather than changing fixedTick eligibility.'],hashes=hashes)
out=Path(tempfile.mkdtemp(prefix='cancel-numeric-production-progress-',dir=base))/'result.json'
with out.open('x',encoding='utf-8')as f:json.dump(record,f,ensure_ascii=False,indent=2);f.write('\n')
planpath=root/'docs/development/ENGINE-PLAN.json';plan=read(planpath);task=next(t for m in plan['milestones']for t in m['tasks']if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN'for a in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('完成资源阶段20目标实例精确关联与取消后数值缓存复用生产修复：资源均值6.425ms细分为动画准备2.505、需求/节奏2.425、角色控制0.965ms；8条ID0为运行中的retained_picture零成本路径，初次分析错误及修正保留，不冒称预追踪记录。6个1152矩阵全量重建目标均紧接取消，其他14目标120–128。生产正常iterator.return仅退休矩阵/视锥visit版本、保留精确有界数值行，异常仍clear，GPU/RAF/控制器bounds及代际/释放路径不变。4数值案例含20轮1152行位值/可见性一致、减少23040次准备和9000取消容量边界；真实GPU最新整图/缩放/设备恢复一致、17同步对象退休、关闭持有0。三窗360输入P95=88.2825/86.4015/84.3265ms，候选较基线平均+0.097ms基本持平；目标准备16.1625→12.625ms约降21.9%，矩阵3.755→1.615ms，8实际替换目标仅120–128矩阵。接入生产后无可选诊断120输入P95=83.1375ms/max=106.6456ms、13进程正常退出，类型检查0诊断及定向lint通过。本轮共600输入/65进程退休/201负控执行，未宣称端到端输入改善或完整性能资格。')
task['implementation']['remaining'][0]='取消后数值缓存复用已进入普通生产并通过实际输入/像素/生命周期验证；输入P95对照基本持平，不能把准备成本降低当端到端改善。继续定位控制器需求/节奏约2.425ms与动画输出获取约1.84ms的重复工作或驱动等待，保留精确呈现实例ID、GC/原生/浏览器边界与失败证据；可结合当前生产路径验证整帧预算/长尾，普通输入max106.6456ms仍保留。保持正常取消版本退休、异常clear、固定Tick/RAF-only、preserveDrawingBuffer=true、desynchronized=false及一次替换；N08-02 A1/A2/A3、完整长时/设备资格仍NOT_RUN，试听/管理员堆采样边界及131Rust忽略不变。'
planpath.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(path=str(out),bindings=len(hashes),status=record['status'])))
