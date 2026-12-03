"""Preserve the CPU win and failed ordinary experiment without claiming adoption."""
import datetime,hashlib,json,pathlib,tempfile
root=pathlib.Path.cwd();base=root/'artifacts/engine-product/N08';hashes={};seen=set();aliases=[];fixtureReferences=[]
currentPrepared={'studio-engine-profile-prepared-rWYQ7j','studio-engine-profile-prepared-Pbunul',
 'input-composed-marker-prepared-bnCddj','input-composed-marker-prepared-QpzZhn',
 'input-capture-page-prepared-yJ30nT','input-capture-page-prepared-2WItCe'}
read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
selectionPath=base/'actor-revision-rejected-ok6jho4o/result.json';selection=read(selectionPath)
sourceRows={r['path']:r for r in selection['sources']}
def sha(p):
 with pathlib.Path(p).open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def bind(p,expected=None):
 p=pathlib.Path(p).resolve();original=str(p);row=sourceRows.get(original)
 if row and expected==row['candidateSha256']:
  p=pathlib.Path(row['candidate']);alias=dict(original=original,captured=str(p),sha256=expected)
  if alias not in aliases:aliases.append(alias)
 key=str(p)
 if key not in hashes:hashes[key]=sha(p)
 assert expected is None or hashes[key]==expected,(key,expected,hashes[key])
 return p
def bound(p):
 p=bind(p);r=read(p)
 if p in seen:return r
 seen.add(p)
 for kind in ['hashes','sourceHashes','artifactHashes','projectHashes']:
  for path,h in r.get(kind,{}).items():
   path=bind(path,h)
   if path.name=='prepared.json':
    if path.parent.name in currentPrepared:bound(path)
    else:
     # Historical prepared documents identify fixtures/reference bundles, not
     # today's production source. The actual gate binds its current code itself.
     if str(path) not in fixtureReferences:fixtureReferences.append(str(path))
     for f,expected in read(path).get('projectHashes',{}).items():bind(f,expected)
 return r
bind(selectionPath)
for r in selection['sources']:
 bind(r['path'],r['restoredSha256']);bind(r['restoreSource'],r['restoredSha256']);bind(r['candidate'],r['candidateSha256'])
contract=bound(root/'docs/development/contracts/N08-ACTOR-REVISION-REUSE.json')
def gate(name,run,count):
 p=root/'artifacts/engine-functional/N08'/name/run/'result.json';r=bound(p)
 assert r['status']=='PASS' and len(r['cases'])==count and all(c['status']=='PASS' for c in r['cases'])
 assert not r['failures'] and not r['skips']
 return p,r
originalPath,original=gate('actor-control-reuse','run-sWAfuZ',4)
checkPath,check=gate('actor-revision-reuse','run-0Fwert',6)
gpuPath,gpu=gate('render-worker-picture-window','run-Mxchns',2)
work=check['cases'][0]['details'];cpu=check['cases'][-1]['details']
assert work['snapshots']==137 and work['actors']==4384 and work['work']['revisionPrepared']==64 and work['work']['revisionReused']==4320
assert len(cpu['pairs'])==40 and cpu['improvement']>=.10
captures=[]
for name,page,capture,run in [('candidate1','yJ30nT','56UtSj','UAr5kP'),('control','2WItCe','ISiQhi','LNttRQ'),('candidate2','yJ30nT','zesbKE','cLpQgG')]:
 gp,g=gate('input-diagnostics-off','run-'+run,1)
 p=base/('input-capture-page-prepared-'+page)/('capture-'+capture);r=read(bind(p/'result.json'));a=bound(p/'input-latency-analysis.json')
 assert r['status']=='PASS' and len(r['inputs'])==120 and r['retirement']==dict(checked=13,alive=[])
 assert len(a['negativeControls'])==5
 captures.append(dict(name=name,gate=str(gp),raw=str(p/'result.json'),input=r['measurement']['input'],analysis=str(p/'input-latency-analysis.json'),retired=13,negativeControls=5))
one,control,two=[r['input']['p95UpperBoundMs'] for r in captures]
assert one>control and two>control
for name in ['check-actor-revision-reuse.mjs','prepare-actor-revision-control.mjs']:bind(root/'scripts/engine-product'/name)
for p in base.glob('actor-revision-*.log'):bind(p)
stable=bound(root/'docs/development/contracts/N08-STABLE-CADENCE-PRESENTATION.json')
preserved={p:h for p,h in stable['hashes'].items() if '/studio/' in p.replace('\\','/')}
for p,h in preserved.items():bind(p,h)
bind(pathlib.Path(__file__))
report=dict(identity='n08-actor-revision-progress/1',status='LOCAL_CPU_WIN_ORDINARY_INPUT_REJECTED_EXACT_SOURCE_RESTORED',qualification='NOT_RUN',
 createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),previous='artifacts/engine-product/N08/native-steady-progress-issuaxcr/result.json',
 contract=str(root/'docs/development/contracts/N08-ACTOR-REVISION-REUSE.json'),selection=str(selectionPath),
 gates=[str(originalPath),str(checkPath),str(gpuPath)],nativeWork=work,cpu=cpu,captures=captures,
 selectionResult=dict(requiredImprovementMs=3,candidateOneGainMs=control-one,candidateTwoGainMs=control-two,retained=False),
 verification=dict(originalActorCases=4,extendedActorCases=6,actualGpuCases=2,typecheck='PASS',targetedLint='PASS',
  visualReview='Viewed actual game after-device PNG: complete neutral geometry, no blank output. SinglePNG doesnotprove temporal flicker.',restoredSources=selection['sources'],preservedNoFlickerHashes=preserved),
 findings=['Actual137native/privatepublication snapshots yield4384equal actorresults. Candidate builds64revisionstrings and reuses4320, while original rebuilds4384. Parsing,liveTick/camera/distance/playing,duplicates/advancedfeature rejection and fullrevision equality retained.',
  '40alternating completeactor CPU pairs on actual1198drawable privatefixture:200calls median34.12755ms before vs11.7866ms after,65.46309percent reduction. Localpreparation benefit doesnotprove frameorinputbenefit.',
  'Original4actorcases and2newcases pass,including11resource/order/visibility/nonstring mutations, genericfallback,3MiBresourcefield,shared4MiBcap,empty/clear retirement. Game/Scene2cases preservefullPNG/pointer/2Dorder/device/5200msidle andresourcecleanup.',
  'Ordinary120input each: candidate102.6904msFAIL,control96.177msPASS,candidate129.4148msFAIL. Bothmisspredeclared>=3msimprovement; no cherry-pickedqualification orlowerbudget. All15inputnegativecontrols and39ownedprocessretirements pass.',
  'Rejectedcandidate2sources saved then byte-for-byte restored topretrial snapshot. No productionoptimizationretained. PriorfixedNativeUIpresenter andpreserved/synchronizedWebGL/RAF-only settings unchanged. Localtimings do not establishwhat causedthe observedinputvariance.',
  'Initial recorder recursively treated historical fixture prepared.sourceHashes as currentacceptance and rejected oldanimation-math hash. Corrected scope: historical prepared document and actualproject hashes arebound asfixture provenance; currentgateinputs andcurrentcandidate/control prepared source/artifact hashes remainfullyverified. No historical code pass imported.'],
 next=['Do not repeat actorrevisioncache orsharedGLcheckpoint fromlocalCPUprofile alone. Currentinputis sensitive towholeframequeue/deadline waits,not onlyindividualfunctiontime.',
  'Inspect ordinary frame publication routing: WorkbenchRuntimeView usespresentationRAF, EngineViewport publishes props.snapshot inuseLayoutEffect. Determine measuredtime fromadmittedruntime publication toviewportframe notification andwhether directstable subscriptioncanremove anextraReact boundary while preservingresourceversions,callbacks,lifecycle andRAF-onlydrawing. This is a hypothesis,notyetimplemented orproven.',
  'N08-02fullframe/inputpreset/repetition/DPI acceptance remainsNOT_RUN. BroadGoalactive;listeningandprivilegedheapdeferrals remain.'],capturedSourceAliases=aliases,historicalFixtureReferences=fixtureReferences,hashes=hashes)
out=pathlib.Path(tempfile.mkdtemp(prefix='actor-revision-progress-',dir=base))/'result.json';out.write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
p=root/'docs/development/ENGINE-PLAN.json';plan=read(p);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('完成并撤回角色版本字符串缓存试验：137真实Native私有发布/4384角色输出完全一致，重建4384降至64、复用4320；40组交替完整角色准备200次中位34.12755→11.7866ms（-65.46%）。原4+扩展2用例、Game/Scene2用例、类型和lint通过，含共享4MiB上限/脏字段/空帧/生命周期/实际PNG与拾取。普通120输入候选102.6904msFAIL、冻结对照96.177msPASS、复测129.4148msFAIL，均未满足预定至少3ms收益；15负控/39进程退休通过。保存候选源码并精确恢复两处生产文件，未将局部CPU收益冒充输入收益，现有防闪烁路径未变。')
task['implementation']['remaining'][0]='角色版本缓存局部CPU改善65.46%，普通输入102.69/129.41ms劣于冻结对照96.18ms，已准确撤回，不凭局部CPU重复该方案。下一步测定已接纳运行时发布→Workbench presentation RAF→React提交→EngineViewport frame通知的实际等待；评估稳定直接订阅能否减少额外React边界，保留完整资源版本、回调/生命周期及RAF-only画面发布。仍须定位整帧排队/截止时间，原完整帧16.7ms、多剖面/重复/DPI和内存资格未通过；保持同步保留画布及固定UI呈现，听音/管理员堆采样暂缓。'
p.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8');print(json.dumps(dict(result=str(out),bindings=len(hashes),selection=report['selectionResult'])))
