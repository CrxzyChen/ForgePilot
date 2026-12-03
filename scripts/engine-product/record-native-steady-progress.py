"""Retain overhead, exact DOM attribution, negative controls and failures separately."""
import datetime, hashlib, json, pathlib, tempfile
root=pathlib.Path.cwd();base=root/'artifacts/engine-product/N08';hashes={};seen=set()
def read(p):return json.loads(pathlib.Path(p).read_text(encoding='utf8'))
def bind(p,expected=None):
 p=pathlib.Path(p).resolve();key=str(p)
 if key not in hashes:
  with p.open('rb') as f:hashes[key]=hashlib.file_digest(f,'sha256').hexdigest()
 assert expected is None or hashes[key]==expected,(key,expected,hashes[key])
 return p
def bound(p):
 p=bind(p);r=read(p)
 if p in seen:return r
 seen.add(p)
 for kind in ['hashes','sourceHashes','artifactHashes','projectHashes']:
  for path,h in r.get(kind,{}).items():
   path=bind(path,h)
   if path.name=='prepared.json':bound(path)
 return r
def gate(name,run):
 p=root/'artifacts/engine-functional/N08'/name/run/'result.json';r=bound(p)
 assert r['status']=='PASS' and len(r['cases'])==1 and r['cases'][0]['status']=='PASS'
 assert not r['failures'] and not r['skips']
 return str(p)
gates=[gate('cache-task-cpu','run-xzUG6P'),gate('browser-layout-owners','run-Eoak79'),gate('deferred-native-marks','run-lc9tDR')]
folder=base/'input-capture-page-prepared-lZs7P3'
steady=bound(folder/'capture-afAwae/cache-steady-native-analysis.json')
assert abs(steady['excludedSetupTask']['wallMs']-168.078)<.0001
assert len(steady['retainedTimestampAnomalyIndices'])==128
owners=bound(folder/'capture-Y6nA8J/browser-layout-owners-analysis.json')
assert (owners['invalidations'],owners['statusBarTickInvalidations'],owners['missingNodes'])==(51,49,0)
captures=[]
for name in ['capture-Y6nA8J','capture-Y5n8KO']:
 p=folder/name;r=read(bind(p/'result.json'));a=bound(p/'fence-callback-analysis.json');n=bound(p/'native-message-tasks-analysis.json')
 assert r['status']=='PASS' and len(r['inputs'])==120 and r['retirement']==dict(checked=13,alive=[])
 assert len(a['negativeControls'])==9 and len(n['negativeControls'])==5
 captures.append(dict(raw=str(p/'result.json'),input=r['measurement']['input'],windowMs=n['windowMs'],
   getterExcludingGC=n['getterExcludingGC'],mainThreadGCUnionMs=n['mainThreadGCUnionMs'],
   browserPhaseUnionMs=n['browserPhaseUnionMs'],browserMsPerLayerize=n['browserMsPerLayerize'],
   clock=a['clock'],negativeControls=dict(fence=9,message=5),excludedFences=len(a['excludedFences']),
   unassociatedNativeTasks=a['unassociatedNativeTasks']))
frozen=bound(root/'docs/development/contracts/N08-STABLE-CADENCE-PRESENTATION.json')
production={p:h for p,h in frozen['hashes'].items() if '/studio/' in p.replace('\\','/')}
for p,h in production.items():bind(p,h)
for name in ['N08-BROWSER-LAYOUT-OWNERS.json','N08-DEFERRED-NATIVE-MARKS.json']:bind(root/'docs/development/contracts'/name)
for name in ['capture-browser-layout-owners.mjs','analyze-browser-layout-owners.mjs','capture-deferred-native-marks.mjs','analyze-cache-steady-native.py']:bind(root/'scripts/engine-product'/name)
for pattern in ['stable-presenter-cache-*.log','browser-layout-owners-*.log','deferred-native-marks-*.log','native-steady-targeted-lint.log']:
 for p in base.glob(pattern):bind(p)
bind(pathlib.Path(__file__))
record=dict(identity='n08-native-steady-progress/1',status='PROFILER_SETUP_SEPARATED_BROWSER_DOM_OWNERS_AND_DEFERRED_MARKS_VALIDATED',
 qualification='NOT_RUN',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
 previous='artifacts/engine-product/N08/stable-cadence-progress-wpvv66k5/result.json',gates=gates,
 steady=dict(path=str(folder/'capture-afAwae/cache-steady-native-analysis.json'),windowMs=steady['windowMs'],
   excludedSetupTask=steady['excludedSetupTask'],sampledCacheWaitMs=steady['sampledCacheWaitMs'],
   programSamples=steady['programSamples'],timestampAnomalies=128),
 browserOwners=dict(path=str(folder/'capture-Y6nA8J/browser-layout-owners-analysis.json'),invalidations=51,statusBarTick=49,missing=0),
 captures=captures,production=dict(changed=False,preservedHashes=production),
 checks=dict(actualCaptureCases=3,inputsPerCapture=120,retiredPerCapture=13,ownershipMappingChecks=len(owners['checks']),
   steadyChecks=len(steady['checks']),targetedLint='PASS'),
 findings=[
  'Largest168.078ms DevTools native task falls wholly inside profiler-start bracket. It must not be called game deserialization. Steady2546.449ms cohort retains128timestamp anomalies;480.805ms sampled cache waits contain254.085ms program/native samples.',
  'Those254.085ms program samples contain89.415ms browser layout/paint,47.25ms browser-task residual,74.72ms unresolved native inside JS callbacks,4.121ms Mojo residual and2.282ms explicitGC. These are overlapping trace-priority estimates made exclusive, not CPU instruction measurements or per-input latency. Whole sampled GC11.006ms in cache waits is separate from program-onlyGC.',
  'No-CPU946.801ms trace has73message reads,31.73ms excluding explicitGC,mean0.434658ms/P950.7ms;42.91ms mainthreadGC and33.24ms browser layout/paint union,0.583158ms perLayerize. All51layout invalidations join exactframe/backendNodeIDs;49arefooter statusTick,2bottom-dock text. Source maps identifyReact current.nodeValue assignment. Footer alreadyhaslayoutpaintcontainment; no evidence this0.1669msmeanLayout isdominantinputcost.',
  'Moved diagnostic native Performance.mark calls outside sampling window, retaining originalstartTime/details/allmarks/capacity. Unchanged9fenceand5message negativecontrols pass. Deferred trace1027.2ms,77reads mean0.446584ms/P950.7ms excludingGC;69.337msGC and34.25msbrowserunion,0.561475msperLayerize. This optimizes measurement only and doesnotestablish product gain.',
  'Instrumented full120input P95 CPUcapture142.189msFAIL,DOMcapture96.6286msPASS,deferredcapture118.6413msFAIL retained. Functional gatePASS doesnoteraseperformanceFAIL. No new ordinary input or fullframe qualification; earlierordinary97.4068/99.2614ms remain explicitly earliernarrowmixedDPI1evidence.',
  'Initial analysis commands passed a folder where result.json was required; dependent analyzer then lackedinput. Logs retained; correctcommands subsequentlypassed. InitialDOMinspection defaultGBKfailed and wasreplacedbyUTF8; no runtime or assertionfailurehidden.',
 ],
 next=['Attribute remaining queue/deadline waits with a minimal observer; source-mappedReact callback enclosure alone doesnotidentifyunderlying nativecall. Do notinfer decodeorGC dominance from(program), startup, or markselftime.',
  'No new production optimization is justified bythese measurements. Keep fixedUIcanvas andRAF-only no-flickerpath; avoid lowerstatusrefreshornewmain/animationoverlap fromsmalllayoutcost.',
  'Remaining originalfullframe16.7ms/input100ms preset/repetition/DPI andmemoryqualification remainsNOT_RUN; listening andprivilegedheapsamplingdeferrals unchanged.'],hashes=hashes)
out=pathlib.Path(tempfile.mkdtemp(prefix='native-steady-progress-',dir=base))/'result.json'
out.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
p=root/'docs/development/ENGINE-PLAN.json';plan=read(p);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('进一步细分原生残余：168.078ms最大DevTools任务完全位于CPU profiler启动，不能归为游戏解码；启动后2546.449ms保留128时间异常，480.805ms缓存等待采样中program254.085ms，浏览器布局绘制89.415/任务47.25/JS内未归因74.72/Mojo4.121/显式GC2.282ms。无CPU采样按frame+backendNodeID关联全部51布局失效，49来自底部Tick文字、2来自底栏计数，React nodeValue写入；平均Layout0.1669ms，不能解释整个输入延迟。诊断mark原占等待采样59.129ms，改为结束后用原时间写入，原9+5负控通过；73/77消息读取扣GC均0.4347/0.4466ms、P950.7ms，浏览器0.5832/0.5615ms每Layerize。三次各120输入/13进程退休，诊断P95142.189FAIL、96.6286PASS、118.6413FAIL全部保留；不算普通资格，生产及防闪烁配置未改。')
task['implementation']['remaining'][0]='当前原生残余已排除168ms profiler启动误归因；消息读取扣GC约0.44ms/次、浏览器约0.56–0.58ms/Layerize，底部Tick文字布局均0.167ms均非已证明的主要单点瓶颈。继续用降低干扰的观察器定位缓存任务/应用轮询/RAF截止等待，不能将React回调包围区间或Mojo直接当解码，不能把诊断marker改动当产品收益。保留固定UI画布、同步保留WebGL与RAF-only，原普通97.41/99.26ms仅为较早混合DPI1窄证据；完整帧、多剖面/重复/DPI及内存资格仍待验，听音/管理员堆采样暂缓。'
p.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(out),bindings=len(hashes),productionChanged=False)))
