"""Seal measured resource/native scope attribution without claiming an optimization."""
import datetime,hashlib,json,pathlib,tempfile
root=pathlib.Path.cwd();base=root/'artifacts/engine-product/N08';hashes={};memo={}
def read(p):return json.loads(pathlib.Path(p).read_text(encoding='utf8'))
def sha(p):
 p=pathlib.Path(p).resolve();s=p.stat();key=(str(p),s.st_size,s.st_mtime_ns)
 if key not in memo:
  with p.open('rb')as f:memo[key]=hashlib.file_digest(f,'sha256').hexdigest()
  q=p.stat();assert(s.st_size,s.st_mtime_ns)==(q.st_size,q.st_mtime_ns)
 return memo[key]
def bind(p,expected=None):
 p=pathlib.Path(p).resolve();actual=sha(p)
 if expected is not None:assert actual==expected,(str(p),expected,actual)
 hashes[str(p)]=actual;return p
def bound(p):
 p=bind(p);r=read(p)
 for key in ('hashes','sourceHashes','artifactHashes','projectHashes'):
  for k,h in r.get(key,{}).items():bind(k,h)
 return r
def gate(p,count):
 g=bound(p);assert g['status']=='PASS'and len(g['cases'])==count and all(c['status']=='PASS'for c in g['cases'])and not g['failures']and not g['skips']and not g['changedInputs'];return g
contract=bound(root/'docs/development/contracts/N08-RESOURCE-SERIALIZATION-SCOPES.json')
for row in contract['sources']:bind(row['path'],row['sha256'])
bind(contract['parent']['path'],contract['parent']['sha256'])
folder=base/'input-capture-page-prepared-6WGZpR/capture-ORMrIj'
capture=gate(root/'artifacts/engine-functional/N08/resource-native-scopes/run-8CjLnd/result.json',1)
observer=gate(root/'artifacts/engine-functional/N08/resource-native-scopes-observer/run-y8LSWc/result.json',2)
raw=bound(folder/'result.json')
assert len(raw['inputs'])==120 and raw['retirement']==dict(checked=13,alive=[]) and raw['measurement']['input']['budget']=='FAIL'
assert raw['webglContext']['preserveDrawingBuffer'] and not raw['webglContext']['desynchronized']
reports={n:bound(folder/(n+'.json'))for n in ['fence-callback-analysis','native-message-tasks-analysis','receiver-native-scopes-analysis','cache-task-cpu-analysis','react-stable-cpu-analysis','resource-program-scopes-analysis','resource-stable-wall-analysis','input-latency-analysis']}
assert[len(reports[n]['negativeControls'])for n in ['fence-callback-analysis','native-message-tasks-analysis','receiver-native-scopes-analysis','cache-task-cpu-analysis','input-latency-analysis']]==[9,5,6,4,5]
stable=reports['react-stable-cpu-analysis'];resource=reports['resource-program-scopes-analysis'];wall=reports['resource-stable-wall-analysis'];scope=reports['receiver-native-scopes-analysis'];fence=reports['fence-callback-analysis']
assert stable['samples']==2325 and len(stable['timestampAnomalies'])==4
assert all(len(r['checks'])==6 for r in (stable,resource,wall))
assert len(fence['excludedFences'])==6 and len(fence['unassociatedNativeTasks'])==1
assert all(resource['counts'][n]==62 for n in ['targets.select','targets.serializeAnimations','targets.serializeModels','targets.serializeObjects'])
probes=[]
for name in ['v8-runtime-stat-capability-rTduTv','v8-runtime-stat-flagged-N6RRGd']:
 p=base/name;r=bound(p/'result.json');run=read(p/'process.json');probe=read(p/'probe.json');trace=read(p/'trace.json')
 assert r['status']=='CATEGORY_PRESENT_NO_RUNTIME_COUNTERS_NOT_AVAILABLE'and r['events']==0
 assert run['exit']==0 and not run.get('error') and probe['result']==dict(iterations=400,sum=40000)
 names=[e['name']for e in trace['traceEvents']]
 assert 'v8-probe-start'in names and 'v8-probe-end'in names and 'v8.run'in names
 probes.append(dict(path=str(p/'result.json'),status=r['status'],flag=r.get('isolatedFlag'),versions=r['versions'],rootExit=run['exit'],loopVerified=probe['result'],note='No runtime counters emitted by either isolated installed-binary probe. This is not zero native work or proof of all possible build capabilities. Root exited; descendant retirement was not instrumented in these probes.'))
for name in ['resource-native-scopes.mjs','prepare-resource-native-scopes.mjs','capture-resource-native-scopes.mjs','check-resource-native-scopes.mjs','analyze-resource-program-scopes.py','analyze-resource-stable-wall.py','check-v8-runtime-stat-capability.mjs','check-v8-runtime-stat-flagged.mjs','record-resource-native-scopes.py']:bind(root/'scripts/engine-product'/name)
for pattern in ['resource-native-scopes-*.log','resource-program-scopes-analysis.log','resource-stable-wall-analysis.log','v8-runtime-stat-*.log']:
 for p in base.glob(pattern):
  if not any(n in p.name for n in ('record','sync','planning','final-verification')):bind(p)
previous=base/'react-key-trial-progress-r9l3ofcu/result.json';receipt=base/'react-key-trial-final-verification.json';bind(previous);bind(receipt)
assert sha(previous)==read(receipt)['hashes'][str(previous)]
record=dict(identity='n08-resource-native-scopes-progress/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),status='NATIVE_BROWSER_GC_AND_RESOURCE_SERIALIZATION_SCOPES_MEASURED_NO_PRODUCTION_CHANGE',qualification='NOT_RUN',previous=str(previous),capture=str(folder/'result.json'),observerCases=observer['cases'],collectionCases=capture['cases'],samples=stable['samples'],timestampAnomalies=stable['timestampAnomalies'],excludedFences=fence['excludedFences'],unassociatedNativeTasks=fence['unassociatedNativeTasks'],input=raw['measurement']['input'],retirement=raw['retirement'],webglContext=raw['webglContext'],wall=wall['groups'],sampledProgram=resource['groups'],calls=scope['calls'],probes=probes,production=dict(retainedChange=False,invariants=contract['invariants'],allFrozenSourcesMatch=True),checks={n:r.get('negativeControls',r.get('checks',[]))for n,r in reports.items()},failures=[dict(kind='diagnostic_input_budget',p95Ms=raw['measurement']['input']['p95UpperBoundMs'],budgetMs=100,preserved=True),dict(kind='wrong_linter_entry_not_installed',log=str(base/'resource-native-scopes-lint.log'),correctedUsing='installed oxlint',correctedLog=str(base/'resource-native-scopes-lint-current.log'))],findings=['Stable1069.504ms and cache-wait211.006ms wall cohorts exclude profiler startup/stop; values are accumulated across many frames, never one-input latency.','Cache waits: browser layout/paint38.490ms, other browser26.718ms, deserializer excludingGC23.292ms, explicitGC6.690ms, patch26.130ms, callback residual37.678ms. Other scopes and untraced2.535ms remain explicit; all categories conserve duration.','62resource selections: animation serialization mean0.045032ms; stableReact wall32.038ms includes animation serialization1.857ms, selection excluding nested serialization8.023ms and residual18.701ms. Serialization is not dominant remaining native scope.','ProgramReact estimated samples18.259ms include explicitselection5.602ms, animation serialization1.608ms and residual8.966ms. These are scope overlaps, not exact native self CPU or optimization savings.','InstalledElectron44.1.1/Chrome152 two isolated probes, including runtime-call-stats flag, emitted no native counters despite verified400iterations andv8.run/markers. Capability unavailable in tested configuration, not evidenceofzeroCPU.','No production changes retained; original noflicker configuration andpresenter/scheduler hashes remain. Full120 diagnosticP95115.5298msFAIL100 preserved; this is not ordinary qualification or a new flicker acceptance.'],next=['Focus browser task residual owners and patch/ownership work, keeping React residual explicit; GC is not dominant in measured cache waits.','Do not adopt JSON serialization optimization based on sampledprogram; tiny wholecall cost does not justify correctness risk.','No unchanged rejectedkeymemo, containment orlayerpromotion rerun. Any new candidate needs prior boundary/correctness/lifecycle evidence andordinary control/candidate/repeat; retain100msbudget.'],limitations=wall['limitations']+resource['limitations'],hashes=hashes)
out=pathlib.Path(tempfile.mkdtemp(prefix='resource-native-scopes-progress-',dir=base))/'result.json';out.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path);task=next(t for m in plan['milestones']for t in m['tasks']if t['id']=='N08-02');assert task['status']=='IMPLEMENTING'and all(a['status']=='NOT_RUN'for a in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('新增资源选择/结果序列化精确诊断边界，观察器2用例/17处可逆插入/5模块编译通过；当前真实窗口2325CPU样本保留4时间异常、6歧义fence和1未关联任务。稳定1069.504ms内缓存等待累计211.006ms：布局绘制38.490、其他浏览器26.718、反序列化去GC23.292、GC6.690、patch26.130、回调残余37.678ms；各分区守恒，均非单输入延迟。62次动画目标序列化均值0.045032ms，不是主要剩余原生耗时；React program18.259ms仍有8.966ms残余。普通/开启runtime-call-stats两个隔离V8探针均无计数输出，保留不可用边界。120输入诊断P95115.5298msFAIL100、13进程退出；原输入5负控与同钟归因负控保留。生产呈现/调度源与冻结哈希一致，未采用新优化；验收状态不变。')
task['implementation']['remaining'][0]='保持当前不闪烁生产路径，优先细分浏览器任务残余和patch/ownership重复工作；稳定缓存等待中布局绘制38.490ms、其他浏览器26.718ms、反序列化23.292ms明显高于GC6.690ms。资源结果序列化均值0.045ms不支持盲目优化；V8运行时计数两个当前二进制探针均不可用，不得将program残余归零或称作GC/驱动耗时。保留诊断115.5298ms失败及此前64项键复用131.7718ms/目录身份反例，任何后继候选须通过正确性生命周期与普通对照-候选-复测。完整N08资格和剩余计划未完成。'
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8');print(json.dumps(dict(path=str(out),bindings=len(hashes),productionChanged=False)))
