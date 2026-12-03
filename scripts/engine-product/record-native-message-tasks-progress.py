"""Native message/GC/browser attribution; retain both rejected experiments."""
import datetime,hashlib,json,pathlib,re,tempfile
root=pathlib.Path.cwd();base=root/'artifacts/engine-product/N08';read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'));sha=lambda p:hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
contractNames=['N08-NATIVE-MESSAGE-TASKS.json','N08-UI-LEAF-CONTAINMENT.json','N08-PREPARATION-GEOMETRY.json','N08-PREPARATION-GEOMETRY-TRACE.json'];contracts=[root/'docs/development/contracts'/n for n in contractNames];snapshots=[]
for p in contracts:snapshots.extend(read(p)['sources'])
restorePaths=[base/'ui-leaf-contain-rejected-ix4tex6q/restoration.json',base/'preparation-geometry-rejected-1qnqmf_3/restoration.json'];restorations=[read(p) for p in restorePaths]
for r in restorations:snapshots.append(dict(path=r['source'],snapshot=r['rejectedSnapshot'],sha256=r['rejectedSha256']))
snapshots.extend(read(base/'native-work-analysis-before-boundaries-b3se_a8a/snapshots.json'))
hashes={};substitutions=[];seen=set()
def bind(p,expected=None):
 p=pathlib.Path(p).resolve();actual=sha(p)
 if expected and expected!=actual:
  row=next((r for r in snapshots if pathlib.Path(r['path']).resolve()==p and r['sha256']==expected and r.get('snapshot')),None);assert row,(str(p),expected,actual)
  substitutions.append(dict(source=str(p),snapshot=row['snapshot'],sha256=expected));p=pathlib.Path(row['snapshot']);actual=sha(p)
 assert expected is None or actual==expected
 hashes[str(p)]=actual;return p

def bound(p):
 p=bind(p);r=read(p)
 if p in seen:return r
 seen.add(p)
 for field in ['hashes','sourceHashes','artifactHashes','projectHashes']:
  for source,h in r.get(field,{}).items():
   actual=bind(source,h)
   if actual.name=='prepared.json':bound(actual)
 return r
for p in contracts:
 c=bound(p)
 for row in c['sources']:bind(row['path'],row['sha256'])
for p,r in zip(restorePaths,restorations):
 bind(p);bind(r['rejectedSnapshot'],r['rejectedSha256']);assert sha(r['source'])==r['restoredSha256']
gates=[]
for name,expected in [('native-message-tasks-capture.log','PASS'),('ui-leaf-candidate-trace.log','FAIL'),('ui-leaf-candidate-trace-final.log','PASS'),('preparation-geometry-window.log','PASS'),('preparation-geometry-trace-capture.log','PASS')]:
 lines=bind(base/name).read_text(encoding='utf8').splitlines();line=next(s for s in lines if s.startswith(expected+' '));path=pathlib.Path(line.split('; ')[-1])/'result.json';g=bound(path)
 assert g['status']==expected
 if expected=='PASS':assert all(c['status']=='PASS' for c in g['cases'])
 else:assert len(g['cases'])==1 and g['cases'][0]['status']=='FAIL'
 gates.append(dict(path=str(path),status=expected,cases=g['cases']))
assert sum(len(g['cases']) for g in gates if g['status']=='PASS')==5
priorFolder=base/'input-capture-page-prepared-1ExaaM/capture-zA3lPe';prior=bound(priorFolder/'native-cache-work-analysis.json');assert abs(prior['programSamples']['totalMs']-280.632)<.001 and len(prior['negativeControls'])==1 and len(prior['algorithmChecks'])==6
samples=[]
for role,rel in [('baseline','input-capture-page-prepared-1ExaaM/capture-SMHxRv'),('containment','input-capture-page-prepared-6UZCLB/capture-jwGhQM'),('geometry','input-capture-page-prepared-qSwyRk/capture-4UmMRe')]:
 folder=base/rel;r=read(bind(folder/'result.json'));assert r['status']=='PASS' and len(r['inputs'])==120 and r['retirement']==dict(checked=13,alive=[])
 assert r['webglContext']['preserveDrawingBuffer'] is True and r['webglContext']['desynchronized'] is False
 a=bound(folder/'fence-callback-analysis.json');b=bound(folder/'native-message-tasks-analysis.json');assert len(a['negativeControls'])==9 and len(b['negativeControls'])==5
 if (folder/'native-invalidation-call-sites.json').exists():bound(folder/'native-invalidation-call-sites.json')
 samples.append(dict(role=role,raw=str(folder/'result.json'),input=r['inputSummary'],nativeAnalysis=str(folder/'fence-callback-analysis.json'),messageAnalysis=str(folder/'native-message-tasks-analysis.json'),work=b))
control,css,geometry=[s['work'] for s in samples];containmentReduction=100*(1-css['browserMsPerLayerize']/control['browserMsPerLayerize']);layoutBase=control['browserPhases']['Layout']['totalMs']/control['layerizeCount'];layoutCandidate=geometry['browserPhases']['Layout']['totalMs']/geometry['layerizeCount'];geometryReduction=100*(1-layoutCandidate/layoutBase)
assert containmentReduction<25 and geometryReduction<20
mapping=read(base/'input-capture-page-prepared-qSwyRk/capture-4UmMRe/native-invalidation-call-sites.json');assert all('const rectangle = canvas.getBoundingClientRect();' not in ''.join(r['original'].get('excerpt',[])) or 'if (nativeImages.error)' in ''.join(r['original'].get('excerpt',[])) for r in mapping['rows'] if r['original'].get('source','').endswith('/EngineViewport.tsx'))
failed=read(bind(base/'input-capture-page-prepared-XLffps/capture-ib2ulU/result.json'));assert failed['status']=='FAIL' and 'begin' in failed['error']
retired=read(bind(base/'native-message-failed-capture-retirement.json'));assert retired['checked']==13 and all(not r['sameProcessAlive'] for r in retired['rows']);bind(retired['raw'],retired['rawSha256'])
for directory in ['native-work-analysis-before-boundaries-b3se_a8a','native-message-analysis-h1hyunoh','preparation-geometry-before-hrk8afb7']:
 for p in (base/directory).iterdir():
  if p.is_file():bind(p)
for row in snapshots:
 if row.get('snapshot'):bind(row['snapshot'],row['sha256'])
for pattern in ['native-message-*.log','native-cache-work-*.log','native-invalidation-*.log','ui-leaf-*.log','preparation-geometry-*.log']:
 for p in base.glob(pattern):
  if 'record' not in p.name:bind(p)
for name in ['capture-native-message-tasks.mjs','analyze-native-cache-work.py','analyze-native-message-tasks.py','map-native-invalidation-call-sites.mjs','map-geometry-invalidation-call-sites.mjs','capture-geometry-trace.mjs','prepare-geometry-trace.mjs']:bind(root/'scripts/engine-product'/name)
bind(pathlib.Path(__file__))
record=dict(identity='n08-native-message-tasks-progress/1',status='NATIVE_WORK_PARTITIONED_BOTH_RENDERER_TRIALS_REJECTED',qualification='NOT_RUN',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),previous='artifacts/engine-product/N08/cache-task-cpu-progress-k_3zeizd/result.json',gates=gates,diagnosticSamples=samples,programAttribution=prior['programSamples'],experiments=dict(containment=dict(retained=False,reductionPercent=containmentReduction,requiredPercent=25),geometry=dict(retained=False,layoutMsPerLayerizeBefore=layoutBase,layoutMsPerLayerizeCandidate=layoutCandidate,reductionPercent=geometryReduction,requiredPercent=20),ordinaryInputComparisons='NOT_RUN_BOTH_FAILED_CAUSAL_WORK_FILTER'),restorations=restorations,failedCaptureRetirement=retired,
 findings=[
 'Original280.632ms program sample weight overlaps101.073ms browserlayout/paint,85.052ms JS-callback native work,37.901ms browser-task residual,25.467ms handlewatcher,7.708ms GC including6.028ms cppgc sweeper,6.582msGPUclientother,6.184ms mojodispatchresidual,6.284msuntraced and4.381msother. Exclusive trace partition, notnative instruction attribution.',
 'Whole previous trace has238.131ms renderer GPUcommand synchronouswait,threadCPU18.725ms; only0.201ms overlapsselectedcachewait andnone overlapsselectedprogramsamples. Largewholewindow wait doesnot establish cause of thiscachewait cohort, norphysicalGPUelapsed.',
 'Fresh baseline1015.9ms window:76unique ordered private-port getterreads total34ms,mean0.4474/P950.7ms. ExplicitGC overlap0.558ms leaves33.442ms getterwallotherwork; getter duration remains native-data-read upperbound, notpuredeserializerCPU. Exact nativegetterdescriptor restored.',
 'Baseline complete-window mainthreadGCunion60.584ms andbrowserphaseunion67.653ms; browsercost1.10907ms per61Layerizeevents. Fieldsnotadditive acrossGC/browser/message categories. Fivegetter corruptioncontrols andninenative mark/clockcontrols pass pertrace;boundary/incompleteB/E events explicitlyexcluded.',
 'NativeUI canvas swap source native-ui-surface-v2.ts294/295 causes60removal+60additionlayoutinvalidations and61styleinsertions.58Reacttextchanges alsoinvalidate.36canvas additions flush atEngineViewport prepare getBoundingClientRect1073 and25atRAFdraw875; nativebrowserrendering is a concrete remaining work source.',
 'Containmenttrial changedonlyoneCSSrule, butbrowserwork1.10907to1.20222ms perLayerize worsened8.40%; fails25%filter, exactCSSrestored. Noordinaryinputgainclaim despite140.6774baseline/106.6605candidate diagnosticP95.',
 'Distinctgeometrytrial reuseslastRAFsize forspeculativepreparation, preservesfreshRAFmeasurement/invalidation/DPRchecks andexistingfullpixel/lifecycle gate. Types and2GameScene checks pass. Source mappingconfirms preparation readremoved;canvas additionsnowflush atRAF. Layout0.23803to0.25867ms perLayerize worsened8.67%; workmovedratherthanremoved. Fails20%filter, exactEngineViewportrestored; diagnostic104.1199msFAIL isnotordinarybenefit.',
 'Allthreevalidcapturesretain360totalinput samples,identitycheckedcomposedPNG,ledger/audio and13processretirementeach. Bothproductionfilesrestored byte-for-byte. Nochanges to synchronized preservedcontext,RAF-onlypublication,0/4mschecks,workload,quality or100ms/16.7msbudgets. No freshhumanflickeracceptanceclaimed.',
 ],failedAttempts=[
 'Exploratory source lookup guessed missing gpu-service-trace.mjs; correct observer found. Windows rg literalwildcard/defaultGBK reads failed; finalpaths/UTF8 explicit. No resulting data accepted.',
 'Containmenttrace firstused ordinarybuildwithoutoptional fenceobserver; failedatundefinedbegin beforecollection. OriginalFAILgate/rawretained; correctedsource-bounddiagnosticbuild used.13ownedfailedcaptureprocessesverifiedgone byPID+birth.',
 'Old genericdiagnosticbuilder rejectedstalewebglsourcehash. Reused hash-verified currentpublication-waits specialization, thenfreshcandidate-boundcontract forgeometry. Neverbypassed hashfailure.',
 'Initialattribution treatedcppgc sweeper asbrowsertask andcountedphaseevents beyondexplicitwindow. Preservedinitialsources/outputs; finalrecognizesGCtask andexcludesboundary/incompleteevents. Fivegetternegativecontrols added, classifiertests labeled6algorithmchecks and1actualnegativecontrol.',
 ],checks=dict(typescriptExit=0,targetedOxlintExit=0,pythonCompileExit=0,passedGateCases=5,failedGateCases=1,analysisNegativeControls=43,algorithmChecks=6,currentProductionRestored=True),
 next=[
 'Reduce actualcanvas/statusDOMmutation andallocation whilepreservingexistingdetachedstaging/failed-publicationatomicity; do notjustmoveforcedlayout oraddcontainment. Bothtrialfiltersfailed,ordinarycandidatecomparisonnotrun.',
 'Messagegetter cost ismeasured upperbound; unknownnativeunderReact/receive andwatcher scopes remain. Correlate callsites/native allocations before attributing them todeserializationorhardware.',
 'N08-02 remainsIMPLEMENTING/allacceptanceNOT_RUN. Fullinput100ms/frame16.7ms,sustained/preset/DPIqualification andpriorlistening/privilegedheapdeferrals unchanged. No install/publication.',
 ],sourceSubstitutions=substitutions,hashes=hashes)
out=pathlib.Path(tempfile.mkdtemp(prefix='native-message-tasks-progress-',dir=base))/'result.json';out.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
p=root/'docs/development/ENGINE-PLAN.json';plan=read(p);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02');assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance']);task['evidence'].append(out.relative_to(root).as_posix());task['implementation']['completed'].append('原生耗时进一步分解：旧280.632ms program采样中101.073ms属于布局/绘制，7.708ms为GC（含cppgc清扫）；大额GPU同步等待仅0.201ms与缓存等待区间重合。新约1秒诊断测得76次私有消息首次读取34ms、P950.7ms，扣明确GC后33.442ms；主线程GC60.584ms、浏览器阶段67.653ms，保留重合与未知边界。源码映射定位UI画布交换60次增删及58次React文字更新，36次布局刷新由准备任务尺寸读取触发。节点containment使每图层浏览器成本1.109→1.202ms；尺寸复用虽通过types及2项Game/Scene像素/输入/设备/回收并消除准备读取，但布局只是移到RAF，0.238→0.259ms。两项均未过预设工作量门槛，已逐字节撤回，未运行或主张普通输入收益。保留3轮360输入、43分析负控、1个钩子缺失失败及13进程回收核验，当前无闪烁设置不变。');task['implementation']['remaining'][0]='继续解决100ms输入/16.7ms整帧预算，保持同步保留画布和RAF-only。原生未知采样已拆出浏览器绘制、GC/清扫和消息读取上界；当前约1秒76消息读取34ms/P950.7ms，不是唯一主耗时。实际重复工作来自NativeUiSurfaceV2画布增删和React文字更新；containment及准备尺寸复用均未减少总工作，已否决，不重复调整。下一步若减少DOM交换/分配，必须保留现有离屏准备和失败发布原子性，用实际像素/生命周期及普通输入验证；仍需区分React/接收函数内部原生执行和watcher残余，不能称为驱动时间。所有诊断P95仍FAIL且含追踪开销，不冒充性能验收；持续负载/DPI/其他剖面与听音/管理员堆采样暂缓保留。';p.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8');print(json.dumps(dict(result=str(out),bindings=len(hashes),passedCases=5,failedCases=1,containmentReduction=containmentReduction,geometryReduction=geometryReduction)))
