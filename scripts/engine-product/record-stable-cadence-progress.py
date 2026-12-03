"""Current sustained commits and browser feedback, with distinct measurement clocks."""
import collections,datetime,hashlib,json,math,pathlib,statistics,tempfile
root=pathlib.Path.cwd();base=root/'artifacts/engine-product/N08';read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
def sha(p):
 with open(p,'rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
hashes={};seen=set()
def bind(p,expected=None):
 p=pathlib.Path(p).resolve();key=str(p)
 if key not in hashes:hashes[key]=sha(p)
 assert expected is None or hashes[key]==expected,(key,expected,hashes[key])
 return p
def bound(p):
 p=bind(p);r=read(p)
 if p in seen:return r
 seen.add(p)
 for key in ['hashes','sourceHashes','artifactHashes','projectHashes']:
  for f,h in r.get(key,{}).items():
   f=bind(f,h)
   if f.name=='prepared.json':bound(f)
 return r
contract=bound(root/'docs/development/contracts/N08-STABLE-CADENCE-PRESENTATION.json')
gatePath=root/'artifacts/engine-functional/N08/studio-engine-profile-window/run-FZkW6r/result.json';gate=bound(gatePath)
assert gate['status']=='PASS' and len(gate['cases'])==1 and gate['cases'][0]['status']=='PASS' and not gate['failures'] and not gate['skips']
rawPath=base/'studio-engine-profile-prepared-oJwkrH/capture-Yc3xrF/result.json';raw=read(bind(rawPath))
assert raw['status']=='PASS' and raw['retirement']==dict(checked=13,alive=[])
assert len(raw['negativeControls'])==12
m=raw['measurement'];assert m['commits']>=4200 and m['drawCallbacks']==4200 and len(m['segments'])==6
assert m['profile']['objects']==1198 and m['profile']['seed']==1801 and m['profile']['warmup']==600 and m['profile']['measured']==3600
draw=raw['draws'];frames=draw['frames'];assert len(frames)==4200 and draw['attempts']==len(frames)+draw['pending'] and draw['failedDraws']==0
selected=frames[600:];gaps=[f['drawStartMs']-frames[i+599]['drawStartMs'] for i,f in enumerate(selected)];tickSteps=[f['tick']-frames[i+599]['tick'] for i,f in enumerate(selected)]
assert all(g>=0 for g in gaps) and all(s>=0 for s in tickSteps)
duration=sum(gaps);fresh=sum(s>0 for s in tickSteps)
cadence=dict(samples=len(gaps),elapsedMs=duration,meanGapMs=statistics.mean(gaps),successfulCallbacksPerSecond=len(gaps)*1000/duration,newTickCallbacksPerSecond=fresh*1000/duration,newTickCallbacks=fresh,tickStepHistogram=dict(collections.Counter(tickSteps)),attempts=draw['attempts'],pending=draw['pending'],scope='Successful EngineViewport callbacks, including validated reused pictures; newTick counts Tick changes only. Neither is physical display FPS.')
feedbackPath=base/'input-capture-page-prepared-lZs7P3/capture-hNObzJ/browser-frame-feedback-analysis.json';feedback=bound(feedbackPath)
assert len(feedback['frames'])==55 and len(feedback['negativeControls'])==5 and feedback['missingFeedbackControl']
assert feedback['framesWithGamePublication']+feedback['framesWithoutGamePublication']==55
for p in (base/'browser-feedback-before-fix-67d6i9cc').iterdir():bind(p)
bind(base/'ui-stable-presenter-sustained-capture.log');bind(pathlib.Path(__file__))
record=dict(identity='n08-stable-cadence-progress/1',status='NATIVE60HZ_OBSERVED_RENDER_CADENCE_AND_BROWSER_FEEDBACK_SEPARATED',qualification='NOT_RUN',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),previous='artifacts/engine-product/N08/ui-stable-presenter-progress-9a9yzdqg/result.json',gate=str(gatePath),raw=str(rawPath),measurement=m,cadence=cadence,browserFeedback=dict(path=str(feedbackPath),summary=feedback['summary'],cadence=feedback['feedbackCadenceMs'],framesWithGamePublication=feedback['framesWithGamePublication'],framesWithoutGamePublication=feedback['framesWithoutGamePublication'],beginFrameAdvances=feedback['beginFrameAdvances'],missing=feedback['missingFeedback'],boundary=feedback['boundaryFrames'],unassociatedPublications=feedback['unassociatedPublications']),
 checks=dict(currentOrdinaryWindowCases=1,originalClockCorruptionControls=12,browserIdentityNegativeControls=5,missingFeedbackControl=True,ownedProcessesRetired=13,productionChanged=False),
 findings=['Native fixedTick600..4200 completes in60.0001732s,59.9998268Tick/s; each600interval segment59.9924..60.0056Tick/s. Native simulationP954.2367ms. This singlemixedDPI1 run doesnot establishallprofile/repetitionqualification.',
 '4200successfulcallbacks required6106attempts;1906pendingcallbacks are retained. Measured3600successfulcallbacks have49.8msP95startcadence and10.7msP95callbackcost. Average successfulcallbackrate40.9337/s; do notlabel itOSscreenFPS orfullGPUframecost.',
 'Existing~981.2msinstrumented trace has55fullycontained exacttraceID browserframe-feedbackpairs:40includeappGLpublication,15donot. Feedbackcadence mean16.6627ms/P9516.814ms, separatefromsuccessfulgamecallbackcadence.',
 'Same55browserframes: meanpreRender10.1243ms,Render5.7144ms,postRenderfeedback24.3462ms,total40.1849ms. PostRenderP9531.007ms andtotalP9546.428ms; quantiles are not added. PostRender includesbrowser/GPU/compositor/displayfeedbackpipeline, notattributeddriverexecution.',
 'Originalstrictbegin_frame_id equality failed:32callbacktraceIDs carryfeedbacksequenceonehigher;23match. Correctedschema joinsunique capturedtraceID andretainsbothframeIDs/same-source/nonreversedsequence. Preservedinitialanalyzer/contract. This doesnot provegameTickvisible; three missingfeedbacks,oneboundaryframe andthreeunassociatedapppublications retained.',
 'No production changes this turn. Prior fixedUIpresenter andpreserved synchronized WebGL/RAF-only remain. Need reduce missedgameframe readiness/deadline, notincreasealready60Hzauthoritativesimulation orremoveexisting validation.'],
 next=['Profile current game preparation and receive/native allocation work before browser Render deadlines; correlate pending callbacks and one-frame feedback advances without assumingcausality.',
 'Avoid replaying rejected MessageChannel timer, delayedfirstpoll, extra prechecks or two-inflight changes withoutnewcausalevidence. Preserve allold failures andnoshellflicker settings.',
 'N08-02allacceptanceNOT_RUN. Full16.7msframe/input100ms qualification requiresremainingpreset/repetition/actualDPI evidence; mixed120inputP95passes are narrow. N06listening/N08heappermissiondeferrals remain.'],hashes=hashes)
out=pathlib.Path(tempfile.mkdtemp(prefix='stable-cadence-progress-',dir=base))/'result.json';out.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
p=root/'docs/development/ENGINE-PLAN.json';plan=read(p);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02');assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix());task['implementation']['completed'].append('固定画布后完成当前普通混合持续窗口：600预热/3600测量，原生600..4200Tick为59.99983Hz，六段59.9924..60.0056Hz；模拟P954.2367ms。4200成功画面回调需6106尝试/1906pending；回调P9510.7ms，成功间隔P9549.8ms，平均40.9337次/秒，不等于屏幕FPS。原12负控/13进程退休通过。现有981.2ms诊断中55个浏览器帧按traceID配对呈现反馈，40含游戏提交/15无；反馈间隔均值16.6627ms，渲染结束到反馈均值24.3462ms/P9531.007ms，不能当作GPU耗时。保留32个begin_frame编号推进1、3缺反馈/1边界/3未关联提交，修复最初等号假设并保留原分析；5身份负控与缺反馈控制通过。生产/无闪烁设置未变，完整帧和全矩阵资格仍NOT_RUN。')
task['implementation']['remaining'][0]='当前单次混合窗口原生提交已稳定60Hz，成功游戏回调平均40.93次/秒/P95间隔49.8ms，浏览器反馈约60Hz；下一步定位游戏准备/接收/原生分配工作如何错过渲染截止时间及pending尝试，不能把呈现反馈24.35ms残余直接归因驱动。固定UI画布保持，普通120样本输入97.41/99.26ms仅为混合DPI1合成PNG上界；完整16.7ms帧、多剖面/重复/DPI和新增缓冲内存资格待验。没有新因果证据不重复已否决MessageChannel/首轮延时/多预检/双帧在途方案。保留同步保留画布和RAF-only、听音及管理员堆采样暂缓。'
p.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8');print(json.dumps(dict(result=str(out),bindings=len(hashes),cadence=cadence)))
