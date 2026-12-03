"""Seal current React attribution and rejected key memo, retaining all failures."""
import datetime,hashlib,json,pathlib,tempfile
root=pathlib.Path.cwd();base=root/'artifacts/engine-product/N08';hashes={};memo={};seen=set();aliases=[]
def read(p):return json.loads(pathlib.Path(p).read_text(encoding='utf8'))
def sha(p):
 p=pathlib.Path(p).resolve();s=p.stat();key=(str(p),s.st_size,s.st_mtime_ns)
 if key not in memo:
  with p.open('rb')as f:memo[key]=hashlib.file_digest(f,'sha256').hexdigest()
  q=p.stat();assert(s.st_size,s.st_mtime_ns)==(q.st_size,q.st_mtime_ns)
 return memo[key]
spec=read(root/'docs/development/contracts/N08-SELECTED-KEY-BATCH.json');production=pathlib.Path(spec['source']).resolve();candidate=pathlib.Path(spec['candidate']).resolve();candidate_hash=sha(candidate);assert sha(production)==spec['sourceSha256']
def bind(p,expected=None):
 p=pathlib.Path(p).resolve();actual=sha(p)
 if expected is not None and actual!=expected:
  assert p==production and expected==candidate_hash,(str(p),expected,actual)
  item=dict(originalPath=str(p),expectedSha256=expected,immutableSnapshot=str(candidate),snapshotSha256=candidate_hash)
  if item not in aliases:aliases.append(item)
  hashes[str(candidate)]=candidate_hash;return candidate
 hashes[str(p)]=actual;return p
def bound(p):
 p=bind(p);r=read(p)
 if p in seen:return r
 seen.add(p)
 for key in ('hashes','sourceHashes','artifactHashes','projectHashes'):
  for k,h in r.get(key,{}).items():bind(k,h)
 return r
def gate(p,count):
 g=bound(p);assert g['status']=='PASS'and len(g['cases'])==count and all(c['status']=='PASS'for c in g['cases'])and not g['failures']and not g['skips']and not g['changedInputs'];return g
contract=bound(root/'docs/development/contracts/N08-REACT-STABLE-CPU.json')
for row in contract['sources']:bind(row['path'],row['sha256'])
bound(root/'docs/development/contracts/N08-SELECTED-KEY-BATCH.json');bind(spec['snapshot'],spec['sourceSha256']);bind(candidate)
folder=base/'input-capture-page-prepared-0rStZ0/capture-nPK6jO';cg=root/'artifacts/engine-functional/N08/react-stable-cpu/run-FxZptd/result.json';gate(cg,1);raw=bound(folder/'result.json');cpu=bound(folder/'react-stable-cpu-analysis.json');mapped=bound(folder/'cache-task-cpu-analysis.json');f=bound(folder/'fence-callback-analysis.json');n=bound(folder/'native-message-tasks-analysis.json');s=bound(folder/'receiver-native-scopes-analysis.json');i=bound(folder/'input-latency-analysis.json')
assert cpu['samples']==2238 and len(cpu['timestampAnomalies'])==4 and len(cpu['checks'])==6
assert[len(r['negativeControls'])for r in (mapped,f,n,s,i)]==[4,9,5,6,5]
local_path=base/'selected-key-batch-check-7x2OyP/analysis.json';local=bound(local_path);gate(root/'artifacts/engine-functional/N08/selected-key-batch/run-nm9x7o/result.json',1)
assert local['verify']==dict(comparisons=124,reads=3,fixtureDrawables=1153)and local['decision']=='ELIGIBLE_FOR_ORDINARY_TRIAL'
count=gate(root/'artifacts/engine-functional/N08/selected-key-batch-count/run-aotmcG/result.json',1)['cases'][0]['details'];assert count['baseline']==128 and count['candidate']==4
life=gate(root/'artifacts/engine-functional/R16/viewport-resource-targets/run-C4MaXf/result.json',2)
counter=gate(root/'artifacts/engine-functional/N08/selected-key-boundary/run-IJjCs2/result.json',1)['cases'][0]['details'];assert counter['baseline']['targets']==2 and counter['rejectedCandidate']['targets']==1
rows=[]
for name,relative,g in [('control','input-capture-page-prepared-1OaZfb/capture-Jn4Yqp','run-j178oj'),('candidate','input-capture-page-prepared-Vs5IpZ/capture-BOOj9Q','run-oF72jg'),('candidate_repeat','input-capture-page-prepared-Vs5IpZ/capture-msq0do','run-i5tFrc'),('restored_control','input-capture-page-prepared-1OaZfb/capture-h2KKW6','run-SwQAU8')]:
 p=base/relative;gp=root/'artifacts/engine-functional/N08/input-diagnostics-off'/g/'result.json';gate(gp,1);r=bound(p/'result.json');a=bound(p/'input-latency-analysis.json');assert len(r['inputs'])==120 and len(a['negativeControls'])==5 and r['retirement']==dict(checked=13,alive=[]);assert r['webglContext']['preserveDrawingBuffer'] and not r['webglContext']['desynchronized'];rows.append(dict(arm=name,raw=str(p/'result.json'),gate=str(gp),input=r['measurement']['input'],negativeControls=a['negativeControls'],retirement=r['retirement']))
assert[r['input']['budget']for r in rows]==['PASS','PASS','FAIL','PASS']
for name in ('N08-RECEIVER-NATIVE-SCOPES.json','N08-SELECTED-KEY-BATCH.json'):bind(root/'docs/development/contracts'/name)
for name in ('capture-react-stable-cpu.mjs','analyze-react-stable-cpu.mjs','check-selected-key-batch.mjs','check-selected-key-batch-count.mjs','check-selected-key-boundary.mjs','record-react-key-trial.py'):bind(root/'scripts/engine-product'/name)
for pattern in ('react-stable-cpu-*.log','selected-key-*.log'):
 for p in base.glob(pattern):
  if not any(x in p.name for x in ('record','sync','planning','final-verification')):bind(p)
previous=base/'status-size-work-progress-gxicpgqk/result.json';bind(previous)
record=dict(identity='n08-react-key-trial-progress/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),status='STABLE_REACT_ATTRIBUTION_AND_REJECTED_KEY_MEMO_RESTORED',qualification='NOT_RUN',previous=str(previous),react=dict(raw=str(folder/'result.json'),analysis=str(folder/'react-stable-cpu-analysis.json'),samples=2238,anomalies=cpu['timestampAnomalies'],cohorts=cpu['totals'],rankedReactSelf=cpu['rankedReactSelf'],rankedReactCacheSelf=cpu['rankedReactCacheSelf'],checks=cpu['checks'],negativeControls=dict(cpu=mapped['negativeControls'],fences=f['negativeControls'],messages=n['negativeControls'],scopes=s['negativeControls'],input=i['negativeControls']),input=raw['measurement']['input'],retirement=raw['retirement']),trial=dict(candidate=str(candidate),sha256=candidate_hash,local=local,independentCounts=count,lifecycleCases=life['cases'],ordinary=rows,counterexample=counter,decision='REJECT_AND_RESTORE: ordinary repeat exceeded100ms and changing frozen catalog counterexample drops a distinct target. Local74percent gain is not production acceptance.'),production=dict(path=str(production),sha256=sha(production),restoredByteExact=True,retainedChange=False),failures=[dict(kind='targeted_type_missing_repo_esnext_library',log=str(base/'selected-key-batch-type.log'),corrected=str(base/'selected-key-batch-type-current.log')),dict(kind='unused_diagnostic_import',log=str(base/'selected-key-batch-lint.log'),corrected=str(base/'selected-key-final-lint.log')),dict(kind='ordinary_input_repeat_budget_failure',p95Ms=rows[2]['input']['p95UpperBoundMs'],preserved=True),dict(kind='catalog_identity_counterexample',baselineTargets=2,candidateTargets=1,preserved=True)],findings=['Stable1023.335ms excludes Profiler startup/stop.122React callback spans total32.682ms; sampled program18.138ms remains unknownnative scope, resource selection4.183ms and animationkey2.964ms are topidentified applicationweights. These are not oneinput latency or exactnative instructions.','Candidate selection-local64keymemo preserves124initialdifferential cases and3genericaccess cases,128keycalls become4; whole content selectionmedian0.52917→0.13750ms(74.0percent). This evidence is insufficient by itself.','Ordinary control92.7927ms,candidate95.0558ms,candidaterepeat131.7718msFAIL100,restoredcontrol94.4263ms. Each120inputs/5negativecontrols/13retirements. Currentproduction byte-exact restored.','Additional catalog getter counterexample: sameprivate immutable drawables but different deeplyfrozen catalog values;baseline2targets,candidate1. Any future reuse must prove currentcatalog immutability andcompare itsidentity, not infer it fromdrawable ownership.','Original600snapshot/150percent viewport lifecycle2cases passes,8decodersretired,0staledraws. No sourceassertion weakened; nofullN08qualification claimed.'],next=['Do not retain or re-run this exact key memo candidate. Both end-to-end failure andcatalog-counterexample must remain in future baselines.','Continue the largest remaining native/program scope with concrete builtin/call boundaries; avoid equating sampledprogram with driverorGC andavoid optimizing only localmedian.','Preserve existing no-flicker path; fullN08matrix, ordinary stablelatency andremainingroadmap criteria stillrequired.'],sourceSnapshotAliases=aliases,hashes=hashes)
out=pathlib.Path(tempfile.mkdtemp(prefix='react-key-trial-progress-',dir=base))/'result.json';out.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path);task=next(t for m in plan['milestones']for t in m['tasks']if t['id']=='N08-02');assert task['status']=='IMPLEMENTING'and all(a['status']=='NOT_RUN'for a in task['acceptance']);task['evidence'].append(out.relative_to(root).as_posix());task['implementation']['completed'].append('新增当前同钟CPU2238样本，保留4时间异常；排除启动/停止括号后的稳定1023.335ms内122个React回调累计32.682ms，program权重18.138ms仍未知，资源选择4.183ms/动画资源键2.964ms为最大已识别应用热点。试验单次选择64项1.9资源键复用，124差分/3访问顺序、独立调用128→4与原600快照/150%生命周期2用例通过，局部整段中位0.52917→0.13750ms。普通对照92.7927、候选95.0558、复测131.7718msFAIL100、恢复对照94.4263ms；各120输入/5负控/13进程退出。补充目录身份反例：私有drawable不证明外层catalog稳定，原2目标/候选1目标，明确复现而非候选PASS。已逐字节恢复生产资源选择源；候选失败、正确性反例及初始类型lib/lint错误保留，所有验收不变。');task['implementation']['remaining'][0]='保持当前不闪烁生产路径，继续定位稳定React/program范围内的具体原生调用。资源键64项批内复用候选虽局部74%收益，但普通复测131.7718ms超预算且目录身份反例丢目标，已恢复；不得重试不变候选或仅按局部中位数采用。任何后继复用须证明catalog不可变并比较身份，同时通过原正确性/生命周期与普通输入对照-候选-复测。完整N08资格和剩余计划仍未完成。';plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8');print(json.dumps(dict(result=str(out),bindings=len(hashes),aliases=len(aliases),productionRestored=True)))
