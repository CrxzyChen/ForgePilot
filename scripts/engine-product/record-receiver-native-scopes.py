"""Seal current attribution and rejected visual trial without claiming qualification."""
import datetime, hashlib, json, pathlib, tempfile
root=pathlib.Path.cwd();base=root/'artifacts/engine-product/N08';hashes={};memo={};seen=set()
def read(p):return json.loads(pathlib.Path(p).read_text(encoding='utf8'))
def sha(p):
 p=pathlib.Path(p).resolve();st=p.stat();key=(str(p),st.st_size,st.st_mtime_ns)
 if key not in memo:
  with p.open('rb')as f:memo[key]=hashlib.file_digest(f,'sha256').hexdigest()
  after=p.stat();assert(st.st_size,st.st_mtime_ns)==(after.st_size,after.st_mtime_ns)
 return memo[key]
def bind(p,expected=None):
 p=pathlib.Path(p).resolve();h=sha(p);assert expected is None or h==expected,(str(p),expected,h);hashes[str(p)]=h;return p
def bound(p):
 p=bind(p);r=read(p)
 if p in seen:return r
 seen.add(p)
 for key in ('hashes','sourceHashes','artifactHashes','projectHashes'):
  for name,h in r.get(key,{}).items():bind(name,h)
 return r
contract=bound(root/'docs/development/contracts/N08-RECEIVER-NATIVE-SCOPES.json')
for r in contract['sources']:bind(r['path'],r['sha256'])
observer_path=root/'artifacts/engine-functional/N08/receiver-native-scopes-observer/run-mXtkNQ/result.json';observer=bound(observer_path)
assert observer['status']=='PASS' and len(observer['cases'])==2 and not observer['failures'] and not observer['skips']
prepared=base/'input-capture-page-prepared-0rStZ0';bound(prepared/'prepared.json');runs=[]
for capture,gate_name in [('capture-dqdFKU','run-iZbOjD'),('capture-fseC1A','run-aYQ58R')]:
 folder=prepared/capture;gp=root/'artifacts/engine-functional/N08/receiver-native-scopes'/gate_name/'result.json';g=bound(gp)
 assert g['status']=='PASS' and len(g['cases'])==1 and not g['failures'] and not g['skips'] and not g['changedInputs']
 raw=bound(folder/'result.json');a=bound(folder/'receiver-native-scopes-analysis.json');f=bound(folder/'fence-callback-analysis.json');n=bound(folder/'native-message-tasks-analysis.json');i=bound(folder/'input-latency-analysis.json')
 assert len(raw['inputs'])==120 and raw['retirement']==dict(checked=13,alive=[])
 assert [len(r['negativeControls'])for r in (i,f,n,a)]==[5,9,5,6]
 assert raw['presentationInputTrace']['overflow']==0 and len(raw['presentationInputTrace']['rows'])<=32768
 runs.append(dict(raw=str(folder/'result.json'),gate=str(gp),analysis=str(folder/'receiver-native-scopes-analysis.json'),windowMs=a['windowMs'],cacheWait=a['cacheWait'],callScopes=a['calls'],input=raw['measurement']['input'],negativeControls={k:r['negativeControls']for k,r in [('input',i),('fence',f),('message',n),('scopes',a)]},excludedFences=a['excludedFences'],unassociatedNativeTasks=a['unassociatedNativeTasks'],retirement=raw['retirement']))
mapped=bound(prepared/'capture-dqdFKU/native-wait-callback-map.json');owners=bound(prepared/'capture-fseC1A/browser-layout-owners-analysis.json')
assert owners['invalidations']==owners['statusBarTickInvalidations']==49 and owners['missingNodes']==0
trial_path=base/'status-text-containment-trial-If7dF7/result.json';trial=bound(trial_path)
assert trial['status']=='REJECTED_VISUAL_OR_GEOMETRY_CHANGE' and trial['cases']==len(trial['failures'])==48 and not trial['productionChanged']
visual_contract=bound(root/'docs/development/contracts/N08-STATUS-TEXT-CONTAINMENT-TRIAL.json')
for p,h in visual_contract['sources'].items():bind(p,h)
for p in (base/'receiver-native-scopes-analysis-wk6yggm6').iterdir():
 if p.is_file():bind(p)
scripts=['receiver-native-scopes.mjs','prepare-receiver-native-scopes.mjs','capture-receiver-native-scopes.mjs','check-receiver-native-scopes.mjs','analyze-receiver-native-scopes.py','capture-receiver-layout-owners.mjs','check-status-text-containment.mjs','record-receiver-native-scopes.py']
for name in scripts:bind(root/'scripts/engine-product'/name)
for pattern in ('receiver-native-scopes-*.log','receiver-layout-owners-*.log','status-text-containment-*.log'):
 for p in base.glob(pattern):
  if not any(x in p.name for x in ('record','final','sync','planning')):bind(p)
bind(base/'receiver-scopes-builder-before-module-extraction.mjs')
previous=base/'current-fence-stages-progress-pxny8ewf/result.json';bind(previous)
record=dict(identity='n08-receiver-native-scopes-progress/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),status='CURRENT_NATIVE_BROWSER_PARTITION_AND_REJECTED_STATUS_LAYOUT_TRIAL',qualification='NOT_RUN',previous=str(previous),runs=runs,callbackAttribution=mapped['rows'],layoutOwnership=dict(path=str(prepared/'capture-fseC1A/browser-layout-owners-analysis.json'),invalidations=49,statusBarTickInvalidations=49,missingNodes=0,measurement=owners['measurement']),trial=dict(path=str(trial_path),status=trial['status'],cases=48,failures=48,productionChanged=False),retainedProductionChange=False,observerCases=observer['cases'],findings=[
 'Current first trace875.2ms: cache waitunion140.321ms contains explicit decode13.918ms,GC2.670ms,layout/paint26.909ms,otherbrowser19.609ms and residualcallbacks33.772ms. These cumulative wall scopes are not oneinput latency or exactCPUself.',
 'Sameclock receiver69messages: patch53calls mean0.345ms/P950.401ms; controllerunpack mean0.136ms; delta validation0.102ms. Callback remainder after namedcalls maps17.545ms to React root microtask,7.094ms toviewport RAF,2.444ms toportreceiver. GCnotdominant cacheblocker.',
 'Separate layoutstack+DOMsnapshot capture has49layoutinvalidations,all exactbackendnodes joinfooterstatus Ticktext. No missingnodes. This identifies invalidationwriter,not all downstreambrowserwork as counterfactual savings.',
 'Current120input diagnostic P9594.8825/94.4996ms,each5input/9fence/5message/6scope controls and13process retirement. NoCPUprofilerstartup. One ambiguousfence excluded pertrace and2/3unassociatednative tasks remain explicit.',
 'Candidate samefrequency status text chwidth+size/layout/paint containment rejected before production:48/48 realElectron status/digit/100-125-150percent cases changegeometry orpixels. First widthdifference0.03125px and246changedpixels. No precisionconstant workaround,layerpromotion orrefreshthrottling retained.'
 ],failures=[dict(kind='first_build_outdated_epoch_anchor',log=str(base/'receiver-native-scopes-build.log'),resolution='Adapted checkpoint to preserve current presentationEpoch; later current build passed.'),dict(kind='historical_analyzer_scope_mismatch',logs=[str(base/'receiver-native-scopes-fence-analysis.log'),str(base/'receiver-native-scopes-input-analysis.log')],resolution='Use already validated message-mark fence adapter; current input adapter requires exact currentqueue/1 declared32768capacity and keeps all120pixel/5negativeassertions.'),dict(kind='visual_candidate_rejected',evidence=str(trial_path))],visual=dict(path=str(prepared/'capture-fseC1A/ready-workbench.png'),inspection='Complete Studio shell and neutral mixed scene visible. Static image cannot establish temporal flicker absence.'),next=['Prioritize status text invalidation and React update scopes with appearance-preserving ownership/measurement; do not retain chwidth containment or repeat rejected hidden-panel/layerpromotion trials unchanged.','Native self inside remaining callback scopes is still unknown; do not label all residual as GC,deserialize ordriver. Keep concretecall andsamecohort attribution.','Production candidate requires correctness/lifecycle and ordinarycontrol-candidate-repeat evidence; fullN08qualification remains pending.'],invariants=contract['invariants'],hashes=hashes)
out=pathlib.Path(tempfile.mkdtemp(prefix='receiver-native-scopes-progress-',dir=base))/'result.json';out.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path);task=next(t for m in plan['milestones']for t in m['tasks']if t['id']=='N08-02');assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN'for a in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('当前源码新增消息接收原生/浏览器同钟分段，无CPU采样启动：875.2ms窗口缓存等待并集140.321ms中解码13.918ms、GC2.670ms、布局绘制26.909ms、其他浏览器19.609ms；69消息的补丁应用均值0.345/P950.401ms，具名调用外回调映射React17.545ms、RAF7.094ms、接收2.444ms。第二轮栈+DOM身份关联49布局失效全部来自状态栏Tick文本，未知节点0；两轮各120输入诊断P9594.8825/94.4996ms，各5输入/9栅栏/5消息/6分段负控与13进程回收通过，各1歧义栅栏及2/3未关联原生任务保留。状态文本ch尺寸+contain局部候选48组真实Electron几何/像素均失败，首例0.03125px差/246像素改变，未进入生产或普通性能试验。未改生产、防闪烁调度和验收状态。')
task['implementation']['remaining'][0]='优先继续定位状态栏Tick文本失效与React更新范围，保持原外观/逐帧状态语义/当前不闪烁路径。当前显式GC和反序列化不是最大缓存阻塞项；具名补丁应用P950.401ms，剩余原生自耗时仍未完整归因。ch固定尺寸contain因48/48几何像素失败已排除，不得重试不变候选；任何新方案先证明减少实际工作且无外观回归，再做普通输入对照/候选/复测。既有提交前细分仍是证据输入，完整N08资格不变。'
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(out),bindings=len(hashes),productionChanged=False,inputs=[r['input']['p95UpperBoundMs']for r in runs])))
