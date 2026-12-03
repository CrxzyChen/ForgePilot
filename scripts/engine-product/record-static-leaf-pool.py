"""Record the retained ordinary-path static leaf sharing with measured limits."""
import datetime,hashlib,json,pathlib,tempfile
root=pathlib.Path.cwd();base=root/'artifacts/engine-product/N08';hashes={};memo={};aliases=[]
def read(p):return json.loads(pathlib.Path(p).read_text(encoding='utf8'))
def sha(p):
 p=pathlib.Path(p).resolve();s=p.stat();key=(str(p),s.st_size,s.st_mtime_ns)
 if key not in memo:
  with p.open('rb')as f:memo[key]=hashlib.file_digest(f,'sha256').hexdigest()
  q=p.stat();assert(s.st_size,s.st_mtime_ns)==(q.st_size,q.st_mtime_ns)
 return memo[key]
spec=read(root/'docs/development/contracts/N08-STATIC-LEAF-POOL.json');trial=read(base/'static-leaf-pool-candidate-r34nepjn/production-trial.json')
substitutions={str(pathlib.Path(spec['source']).resolve()):pathlib.Path(spec['snapshot']),str((root/'scripts/engine-product/check-static-leaf-census.mjs').resolve()):base/'check-static-leaf-census-before-backend.mjs'}
def bind(p,expected=None):
 p=pathlib.Path(p).resolve();actual=sha(p)
 if expected is not None and actual!=expected:
  snapshot=substitutions.get(str(p));assert snapshot and sha(snapshot)==expected,(str(p),expected,actual)
  alias=dict(originalPath=str(p),expectedSha256=expected,immutableSnapshot=str(snapshot),snapshotSha256=sha(snapshot))
  if alias not in aliases:aliases.append(alias)
  hashes[str(snapshot)]=sha(snapshot);return snapshot
 hashes[str(p)]=actual;return p
def bound(p):
 p=bind(p);r=read(p)
 for key in ('hashes','sourceHashes','artifactHashes','projectHashes'):
  for k,h in r.get(key,{}).items():bind(k,h)
 return r
def gate(p,count):
 g=bound(p);assert g['status']=='PASS'and len(g['cases'])==count and all(c['status']=='PASS'for c in g['cases'])and not g['failures']and not g['skips']and not g['changedInputs'];return g
assert sha(trial['source'])==trial['sourceSha256'] and sha(trial['helper'])==trial['helperSha256']
for path in [trial['source'],trial['helper'],base/'static-leaf-pool-candidate-r34nepjn/candidate.json',base/'static-leaf-pool-candidate-r34nepjn/production-trial.json',base/'static-leaf-pool-candidate-r34nepjn/production.ts',spec['candidate'],spec['helper'],spec['snapshot']]:bind(path)
for name in ['N08-RECEIVER-CHANGED-GRAPH-CENSUS.json','N08-RECEIVER-UNIQUE-GRAPH-CENSUS.json','N08-STATIC-LEAF-POOL.json','N08-STATIC-LEAF-WINDOW.json']:
 r=bound(root/'docs/development/contracts'/name)
 for row in r.get('sources',[]):bind(row['snapshot'],row['sha256'])
gates={}
for label,task,run,count in [('raw_census','receiver-changed-graph-census','run-vypqI2',1),('unique_census','receiver-unique-graph-census','run-uPj5VA',1),('pool','static-leaf-pool','run-uS9h7e',2),('paired_census','static-leaf-census','run-lpI860',1),('handoff','static-leaf-handoff-cost','run-fha8Ki',1),('original_projection','static-leaf-originals','run-6nfDiB',2),('viewport','static-leaf-window','run-pYwIjs',2)]:
 gates[label]=gate(root/'artifacts/engine-functional/N08'/task/run/'result.json',count)
unique=gates['unique_census']['cases'][0]['details'];assert unique['roleTotals']['equalOnly']['nodes']==74160 and unique['receivedGraphTotals']['nodes']==107316
census=bound(gates['paired_census']['cases'][0]['details']['path'])
for arm in ('original','candidate'):
 a=census[arm];gate(a['gate'],1);bound(a['details']['file']);assert a['details']['fullStatesEqual']==121 and a['details']['portsClosed']and all(v==0 for v in a['details']['transportResidency'].values())
assert census['canonicalFramesEqual']==121 and census['nodeReduction']>.27
cost=gates['handoff']['cases'][0]['details'];assert cost['decision']=='LOCAL_COST_PASS_REQUIRES_REMAINING_LIFECYCLE_AND_ORDINARY_TRIAL'and cost['reduction']>=.1 and cost['candidate']['p95']<=cost['original']['p95']
assert cost['exactDecodedFrames']==1250 and cost['detachedBuffers']==1250 and cost['allSessionsClosed']
assert gates['original_projection']['cases'][0]['details']['sourceTicks']==720 and gates['original_projection']['cases'][1]['details']['comparisons']==15
view=gates['viewport']['cases'][0]['details'];assert view['actualPngEqual']and view['pointerEqual']and view['devicePngEqual']and view['ownedAfterClose']==0
assert view['asyncProbe']['fences']==view['asyncProbe']['deleted'] and view['asyncProbe']['blockingWaits']==view['asyncProbe']['readbacksBeforeReady']==0
rows=[]
for name,relative,g in [('control','input-capture-page-prepared-1OaZfb/capture-QH9mcv','run-JG9N2i'),('candidate','input-capture-page-prepared-qjvSRZ/capture-XIjC4J','run-MkA3xu'),('candidate_repeat','input-capture-page-prepared-qjvSRZ/capture-YHfFQG','run-H7GUHv')]:
 p=base/relative;gp=root/'artifacts/engine-functional/N08/input-diagnostics-off'/g/'result.json';gate(gp,1);r=bound(p/'result.json');a=bound(p/'input-latency-analysis.json');assert len(r['inputs'])==120 and len(a['negativeControls'])==5 and r['retirement']==dict(checked=13,alive=[]);assert r['webglContext']['preserveDrawingBuffer']and not r['webglContext']['desynchronized'];assert r['measurement']['input']['budget']=='PASS';rows.append(dict(arm=name,raw=str(p/'result.json'),gate=str(gp),input=r['measurement']['input'],negativeControls=a['negativeControls'],retirement=r['retirement']))
control=rows[0]['input']['p95UpperBoundMs'];assert all(r['input']['p95UpperBoundMs']<=100 and r['input']['p95UpperBoundMs']<=control+5 for r in rows[1:])
failed=bound(root/'artifacts/engine-functional/N08/static-leaf-census/run-7LDoa4/result.json');inner=bound(root/'artifacts/engine-functional/N08/static-leaf-census-original/run-eG1XX4/result.json');assert failed['status']==inner['status']=='FAIL';assert 'explicit engine font and Player decoder paths'in inner['failures'][0]['error']
for name in ['check-receiver-changed-graph-census.mjs','check-receiver-unique-graph-census.mjs','check-static-leaf-pool.mjs','check-static-leaf-census.mjs','check-static-leaf-handoff-cost.mjs','check-static-leaf-originals.mjs','check-static-leaf-window.mjs','record-static-leaf-pool.py']:bind(root/'scripts/engine-product'/name)
for pattern in ['receiver-changed-graph-census.log','receiver-unique-graph-census.log','static-leaf-*.log']:
 for p in base.glob(pattern):
  if not any(n in p.name for n in ('record','sync','planning','final-verification','architecture')):bind(p)
previous=base/'patch-inner-scopes-progress-zohhk96t/result.json';receipt=base/'patch-inner-final-verification.json';bind(previous);bind(receipt);assert sha(previous)==read(receipt)['hashes'][str(previous)]
record=dict(identity='n08-static-leaf-pool-progress/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),status='RETAINED_PROJECTION_STATIC_LEAF_SHARING_ORDINARY_TRIAL_PASSED',qualification='NOT_RUN',previous=str(previous),census=dict(original=unique,paired=census),localCost=cost,ordinary=rows,projectionCases=gates['original_projection']['cases'],poolCases=gates['pool']['cases'],viewportCases=gates['viewport']['cases'],production=dict(retainedChange=True,source=trial['source'],sha256=sha(trial['source']),helper=trial['helper'],helperSha256=sha(trial['helper']),coldFullConversionOnly=True,noFlickerPresenterUnchanged=True),failures=[dict(kind='isolated_bundle_backend_paths_missing',gate='artifacts/engine-functional/N08/static-leaf-census/run-7LDoa4/result.json',innerGate='artifacts/engine-functional/N08/static-leaf-census-original/run-eG1XX4/result.json',resolved='Explicit source-bound Player and font paths in generated isolated bundle; no assertion changed.'),dict(kind='intentional_sparse_array_negative_controls_lint',log=str(base/'static-leaf-lint.log'),resolved='Allow only no-sparse-arrays on the three diagnostic files whose assertions distinguish holes from undefined; production/helper and other scripts lint without override.')],findings=['Actual received changedgraph107316uniqueobjects:74160equal-only nodes(69.10percent),18420changed-only and14736rowroots. Perfield duplicate sums were not used asunique counts.','Projection-local bounded256entry/64KiB logicalcharge pool shares fully frozen primitive-only tint/material values only during full conversion. Original complete validation/deepfreeze still runs. Dynamic transform path has no new intern work; projection recreation creates a new pool.','Candidate two720tick actualMessageChannel runs preserve121canonicalpayloads;107316→78084unique receivednodes(-27.24percent),712932→566772propertyslots,29472→14856arrays. Changedrows14736unchanged.','Paired completepublication/layout/structuredclone/admission/ownership21rounds:mean-update median2.96204→2.44228ms(-17.55percent);roundP953.51148→2.74999ms.1250exactdecodedframesanddetachedbuffers;localcostnotordinary perframeP95.','Ordinary controlP9592.0888ms,candidate96.4814ms,repeat84.2794ms;all120inputs/5negativecontrols/13processretirements. Bothcandidatearmsmeet100msandfrozen<=5msregressionthreshold. Tailvariance remains; do not claimstable84msoruniformend-to-endimprovement.','Original720tick/484512drawableoracle+15invalidationfailure/recoverycomparisons pass. Game/ScenePNG,pointer,idle,pendingoldframe,device recoveryandzeroownedresources pass. PresenterflagsandRAFpublication/twopreparationtasks unchanged.','PhaseN08notaccepted:fullpreset/repeated sustainedwindow/frame16.7ms/devicematrix andremainingplanare stillrequired.'],next=['Use retainedcurrentproduction baseline for sustainedordinarywindow andcomplete-framecost; do not reuseprior source hashes ascurrent evidence.','Remaining native callback/browser/animationfield duplicate costs require measuredcriticalpath justification; no source/protocolshortcut fromthispoolproof.'],sourceSnapshotAliases=aliases,hashes=hashes)
out=pathlib.Path(tempfile.mkdtemp(prefix='static-leaf-pool-progress-',dir=base))/'result.json';out.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path);task=next(t for m in plan['milestones']for t in m['tasks']if t['id']=='N08-02');assert task['status']=='IMPLEMENTING'and all(a['status']=='NOT_RUN'for a in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('已保留普通投影构建阶段的不可变tint/简单材质共享：当前真实接收图107316对象中74160仅属同值字段；候选按投影实例限制256项/64KiB逻辑计费，仅完整构建时共享完全冻结的原始值记录，不增加动态Tick比较，保留全部准入。双臂720Tick/121画面值相等、实际MessageChannel接收对象107316→78084(-27.24%)、变化行14736不变。完整发布/布局/克隆/准入/所有权21轮每更新均值的中位2.96204→2.44228ms(-17.55%)，轮次P953.51148→2.74999ms，1250次完整解码/缓冲转移通过。普通120输入原版92.0888ms、候选96.4814ms、复测84.2794ms均PASS100且候选退步不超过预设5ms；各5负控/13进程退出，尾延迟仍有波动。原720Tick/484512drawable/15失效恢复及Game/Scene像素拾取/等待保旧帧/设备恢复/零资源通过；类型和定向lint通过，初次打包缺后端路径及稀疏数组负控lint失败保留。不闪烁呈现设置与调度未改，N08验收未提升。')
task['implementation']['remaining'][0]='以已保留的静态tint/材质共享生产源码为新基线继续持续普通窗口和完整帧16.7ms验证。对象数减少27.24%、完整交接局部中位减少17.55%已实证；普通候选输入P9596.4814/84.2794ms对照92.0888ms均PASS100但尾部波动，不能宣称稳定84ms或完成N08。继续依据主线程浏览器/原生回调关键路径优化，动画同值字段仍需单独验证；保持全部准入、不闪烁配置、RAF-only和两次准备。全预设/重复/持续/设备资格及剩余计划未完成。'
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8');print(json.dumps(dict(path=str(out),bindings=len(hashes),aliases=len(aliases),productionRetained=True)))
