"""Seal current ordinary patch-stage attribution and unchanged production."""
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
contract=bound(root/'docs/development/contracts/N08-PATCH-INNER-SCOPES.json')
for row in contract['sources']:bind(row['path'],row['sha256'])
bind(contract['parent']['path'],contract['parent']['sha256'])
folder=base/'input-capture-page-prepared-KvvQE2/capture-bkcAS6'
capture=gate(root/'artifacts/engine-functional/N08/patch-inner-scopes/run-PdpqLM/result.json',1)
observer=gate(root/'artifacts/engine-functional/N08/patch-inner-scopes-observer/run-7V3lC9/result.json',2)
parity=gate(root/'artifacts/engine-functional/N08/patch-inner-parity/run-zBSQDc/result.json',2)
assert parity['cases'][0]['details']['comparisons']==20 and parity['cases'][1]['details']['failures']==4
raw=bound(folder/'result.json');seal=bound(folder/'gpu-service-result.json');rows=seal['markers']['receiverScopes']
assert len(raw['inputs'])==120 and raw['retirement']==dict(checked=13,alive=[]) and raw['measurement']['input']['budget']=='FAIL'
assert raw['webglContext']['preserveDrawingBuffer'] and not raw['webglContext']['desynchronized']
assert len(rows['rows'])==1352 and rows['overflow']==0 and rows['retired']
reports={n:bound(folder/(n+'.json'))for n in ['fence-callback-analysis','native-message-tasks-analysis','receiver-native-scopes-analysis','cache-task-cpu-analysis','react-stable-cpu-analysis','patch-inner-wall-analysis','input-latency-analysis','native-wait-callback-map']}
assert[len(reports[n]['negativeControls'])for n in ['fence-callback-analysis','native-message-tasks-analysis','receiver-native-scopes-analysis','cache-task-cpu-analysis','input-latency-analysis']]==[9,5,6,4,5]
stable=reports['react-stable-cpu-analysis'];wall=reports['patch-inner-wall-analysis'];scope=reports['receiver-native-scopes-analysis'];fence=reports['fence-callback-analysis']
assert stable['samples']==2084 and len(stable['timestampAnomalies'])==2
assert len(wall['checks'])==9 and len(fence['excludedFences'])==1 and not fence['unassociatedNativeTasks']
assert all(n==68 for n in wall['counts'].values())
for name in ['patch-inner-scopes.mjs','prepare-patch-inner-scopes.mjs','capture-patch-inner-scopes.mjs','check-patch-inner-scopes.mjs','check-patch-inner-parity.mjs','analyze-patch-inner-scopes.py','record-patch-inner-scopes.py']:bind(root/'scripts/engine-product'/name)
for p in base.glob('patch-inner-*.log'):
 if not any(n in p.name for n in ('record','sync','planning','final-verification')):bind(p)
previous=base/'resource-native-scopes-progress-9ueyn9_4/result.json';receipt=base/'resource-native-scopes-final-verification.json';bind(previous);bind(receipt)
assert sha(previous)==read(receipt)['hashes'][str(previous)]
record=dict(identity='n08-patch-inner-scopes-progress/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),status='CHANGED_ENTRY_OWNERSHIP_LOOP_DOMINATES_PATCH_NO_PRODUCTION_CHANGE',qualification='NOT_RUN',previous=str(previous),capture=str(folder/'result.json'),observerCases=observer['cases'],parityCases=parity['cases'],collectionCases=capture['cases'],samples=stable['samples'],timestampAnomalies=stable['timestampAnomalies'],observerRows=len(rows['rows']),excludedFences=fence['excludedFences'],unassociatedNativeTasks=fence['unassociatedNativeTasks'],input=raw['measurement']['input'],retirement=raw['retirement'],webglContext=raw['webglContext'],partitions=wall['groups'],calls=scope['calls'],callbackMap=reports['native-wait-callback-map']['rows'],production=dict(retainedChange=False,allFrozenSourcesMatch=True),checks={n:r.get('negativeControls',r.get('checks',[]))for n,r in reports.items()},failures=[dict(kind='diagnostic_input_budget',p95Ms=raw['measurement']['input']['p95UpperBoundMs'],budgetMs=100,preserved=True),dict(kind='observer_preflight_CRLF_anchor_assertion',resolved='Match source newline convention; reversible insertion and graph compilation pass before capture.'),dict(kind='analyzer_dependency_started_before_fence_output',log=str(base/'patch-inner-messages.log'),correctedLog=str(base/'patch-inner-messages-current.log'),resolved='Ran message analyzer after fence analysis completed; original failure retained.')],findings=['68patch calls total27.394ms, mean0.40285ms. Changed-entry ownership loop24.796ms(90.516percent), stable-array map2.097ms(7.655percent). Loop includes Map construction/insertion plus unchanged complete ownership; it is not exactObject.freeze selfCPU.','Stable946.616ms cohort excludes profiler start/stop. PatchStable25.694ms splits changedOwn22.868ms, map1.896ms, explicitGC0.429ms, controller0.101ms andother0.4ms. PatchCache12.795ms includes changedOwn11.469ms, map0.698ms andGC0.429ms.','Program sample overlap inside stablepatch9.524ms: changedOwn8.210ms,map0.914ms,other0.400ms. Native residual now tied to concrete changed-entry loop; exactbuiltin attribution remains unavailable.','Zero-duration freezeArray/cameras/resources measurements are below observerclock resolution, never proof ofzeroCPU.1352rows below2048cap;2084samplesretain2timestamp anomalies and1ambiguousfence.','Observer2cases and20differential collection combinations plus4failure checks pass;5originalinputnegativecontrols,120inputs and13processretirement pass collection. DiagnosticinputP95142.8595msFAIL100 retained; no ordinary optimization acceptance.','Prior sparseindex/collectionowner/for-in/cycleguard/childproof/portfield strategies have already failed their retention criteria. Do not repeat unchanged candidates; new strategy must address measured changed-object work plustransport costs, with all original validation retained.'],next=['Measure current receiver changed-object structure and equalbutnew fields before choosing a candidate; reduce repeated transport/allocation/ownership together rather than microoptimizing array map.','Keep browser callbacks/GC/decode separate;source-mapcallbackowner is enclosing scope, not exactnativefunction.','Retain noflicker presenter,RAF-only,2preparationtasks and100msinputbudget. FullN08matrix/ordinary repeat/device qualification remain incomplete.'],limitations=wall['limitations'],hashes=hashes)
out=pathlib.Path(tempfile.mkdtemp(prefix='patch-inner-scopes-progress-',dir=base))/'result.json';out.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path);task=next(t for m in plan['milestones']for t in m['tasks']if t['id']=='N08-02');assert task['status']=='IMPLEMENTING'and all(a['status']=='NOT_RUN'for a in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('补齐当前普通窗口patch内部分段：68次应用累计27.394ms，变更项所有权循环24.796ms约90.5%，稳定数组映射2.097ms；稳定946.616ms内patch25.694ms，扣除GC后循环22.868ms、映射1.896ms、GC0.429ms。program与patch重叠9.524ms中8.210ms落在该循环，不再笼统归因数组索引；循环仍包含Map与完整所有权，零时长不等于免费。观察器1352/2048行零溢出，2084CPU样本保留2时间异常/1歧义fence。2观察器用例、20差分组合/4异常检查、原120输入5负控和13进程回收通过；诊断P95142.8595msFAIL100保留。CRLF插桩预检及分析依赖提前运行失败均保留/修正，生产无改动且冻结哈希一致，验收仍未完成。')
task['implementation']['remaining'][0]='保持当前不闪烁生产路径，依据68次patch内部分段优先核对当前变更对象结构与同值新身份字段：所有权循环24.796ms占patch90.5%，数组映射仅2.097ms；应减少重复传输/分配/所有权工作而非重试稀疏索引。循环包含Map和完整验证冻结，仍不能声称某个builtin耗时。原for-in/循环路径/子证明/集合归属/端口字段及键缓存失败方案不得原样重试。诊断142.8595ms失败、时间异常和歧义fence保留；新候选须先冻结边界、通过正确性生命周期再做普通对照-候选-复测。完整N08资格和剩余计划未完成。'
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8');print(json.dumps(dict(path=str(out),bindings=len(hashes),productionChanged=False)))
