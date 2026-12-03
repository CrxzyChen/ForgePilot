"""Bind every current input experiment, including rejected implementations and original failures."""
import concurrent.futures,functools,hashlib,json,os,pathlib,re,tempfile
root=pathlib.Path.cwd();base=root/'artifacts/engine-product/N08';read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'));key=lambda p:os.path.normcase(os.path.abspath(p))
@functools.lru_cache(maxsize=None)
def digest(p):
 with open(p,'rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
sha=lambda p:digest(key(p));hashes={};archives={};bindings=[]
def include(p):hashes[str(p)]=sha(p)
archive_records=['transfer-iteration-before-vrf_ixvi','desktop-observer-scope-before-izppfr3g','low-latency-context-before-h0ykxe1z','input-pipeline-observer-before-crysnv5o','input-candidate-before-t0aall66','input-candidate-rejected-yfj3wqwr','overlay-context-before-bcgwiigi','game-picking-before-e7io38n1']
for name in archive_records:
 p=base/name/'result.json';include(p)
 for row in read(p)['sources']:
  assert sha(row['snapshot'])==row['sha256'];archives[(key(row['path']),row['sha256'])]=row['snapshot'];include(row['snapshot']);bindings.append(row)
p=base/'transfer-iteration-rejected-lgw1xis7/result.json';r=read(p);assert sha(r['experimentSource'])==r['sha256'];archives[(key(r['restored']),r['sha256'])]=r['experimentSource'];include(p);include(r['experimentSource'])
for source,snapshot in [('check-transfer-graph-iteration.mjs','check-transfer-graph-iteration-first.mjs'),('check-transfer-historical-baseline.mjs','check-transfer-historical-baseline-first.mjs'),('check-input-candidate-replacement.mjs','check-input-candidate-replacement-prelint.mjs'),('check-input-candidate-gpu.mjs','check-input-candidate-gpu-first.mjs'),('check-game-picking-demand.mjs','check-game-picking-demand-first.mjs'),('check-game-picking-demand.mjs','check-game-picking-demand-import-failure.mjs')]:
 p=base/snapshot;archives[(key(root/'scripts/engine-product'/source),sha(p))]=str(p);include(p)
# Optional terminal decision records contain exact source snapshots made before reverting an experiment.
for p in base.glob('input-overlay-decision-*/result.json'):
 include(p)
 for row in read(p).get('sources',[]):
  assert sha(row['snapshot'])==row['sha256'];archives[(key(row['path']),row['sha256'])]=row['snapshot'];include(row['snapshot']);bindings.append(row)
def bind(mapping):
 with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:list(pool.map(sha,[p for p in mapping if pathlib.Path(p).exists()]))
 for p,h in mapping.items():
  if pathlib.Path(p).exists() and sha(p)==h:include(p)
  else:
   archived=archives.get((key(p),h));assert archived and sha(archived)==h,(p,h);include(archived)
previous=base/'production-publication-progress-6j_7k__2/result.json';prior=read(previous);bind(prior['hashes']);include(previous)
gate_paths=['artifacts/engine-functional/N08/input-desktop-pixel/run-WaU27N/result.json','artifacts/engine-functional/N08/input-renderer-profile/run-5xgYjL/result.json','artifacts/engine-functional/N08/transfer-graph-iteration/run-zRNkMU/result.json','artifacts/engine-functional/N08/transfer-graph-iteration/run-GT3986/result.json','artifacts/engine-functional/R18/render-transfer-ownership/run-a5cFV6/result.json','artifacts/engine-functional/R18/render-transfer-ownership/run-ImbX5B/result.json','artifacts/engine-product/N02/identity-6QdJhz/result.json']
prefixes=['low-latency-context','input-pipeline','input-candidate','input-overlay','game-picking']
logs=[p for prefix in prefixes for p in base.glob(prefix+'*.log')]
for p in logs:
 include(p)
 for match in re.finditer(r'D:\\game-creator\\artifacts\\engine-functional\\[^\r\n;]+\\run-[A-Za-z0-9]+',p.read_text(encoding='utf8')):gate_paths.append(str(pathlib.Path(match[0])/'result.json'))
gates=[];raws=set()
for p in dict.fromkeys(gate_paths):
 g=read(p);assert g['status'] in ['PASS','FAIL'];assert g.get('skips',[])==g.get('changedInputs',[])==[]
 if 'cases' in g:assert len(g.get('failures',[]))==sum(c['status']=='FAIL' for c in g['cases'])
 bind(g.get('hashes',{}));bind(g.get('artifactHashes',{}));include(p);gates.append(dict(path=p,status=g['status'],cases=[dict(id=c.get('id'),status=c['status']) for c in g.get('cases',[])]))
 for c in g.get('cases',[]):
  raw=c.get('details',{}).get('raw')
  if raw and pathlib.Path(raw).name=='result.json':raws.add(raw)
# GDI/profile windows and every newly prepared current window are preserved explicitly.
raws.update([str(base/'input-composed-marker-prepared-jITBsI/capture-2HMpD0/result.json'),str(base/'input-capture-page-prepared-63g7p7/capture-UEDCLR/result.json')])
prepared=[]
for prefix in prefixes:
 for suffix in ['build','fixture','page']:
  log=base/(prefix+'-'+suffix+'.log')
  if not log.exists():continue
  for line in log.read_text(encoding='utf8').splitlines():
   if line.startswith('{"prepared"'):
    prepared.append(read_json:=json.loads(line)['prepared'])
for p in dict.fromkeys(prepared):
 r=read(p)
 for field in ['sourceHashes','artifactHashes','projectHashes']:bind(r[field])
 include(p)
 raws.update(str(q) for q in pathlib.Path(p).parent.glob('capture-*/result.json'))
windows=[]
for p in sorted(raws):
 r=read(p);include(p);windows.append(dict(raw=p,status=r['status'],inputSummary=r.get('inputSummary'),webglContext=r.get('webglContext'),overlayContext=r.get('overlayContext'),warmup=r.get('warmup'),exit=r.get('exit'),retirement=r.get('retirement')))
 for name in ['input-latency-analysis.json','renderer-cpu-analysis.json','desktop-observation-scope.json','viewport-pixel-parity.json','schedule-timeline.json','ledger.json','native-compound-cost.jsonl','native-compound-cost-receipt.json']:
  q=pathlib.Path(p).parent/name
  if q.exists():
   include(q)
   if name in ['input-latency-analysis.json','renderer-cpu-analysis.json']:bind(read(q).get('hashes',{}))
for p in [base/'transfer-historical-before-0eGtGL/result.json',base/'input-desktop-analysis.log',base/'input-profile-analysis.log',base/'input-renderer-cpu-analysis.log']:include(p)
for pattern in ['input-desktop*.log','input-renderer*.log','transfer-iteration*.log','transfer-historical*.log']:
 for p in base.glob(pattern):include(p)
for name in ['N08-INPUT-DESKTOP-PIXEL','N08-INPUT-RENDERER-PROFILE','N08-TRANSFER-GRAPH-ITERATION','N08-LOW-LATENCY-CONTEXT','N08-INPUT-PIPELINE-TIMELINE','N08-INPUT-CANDIDATE-REPLACEMENT','N08-LOW-LATENCY-OVERLAY-CONTEXT','N08-GAME-UNUSED-PICKING-WORK']:include(root/'docs/development/contracts'/(name+'.json'))
include(__file__)
record=dict(identity='n08-input-presentation-progress/1',status='INPUT_BUDGET_UNRESOLVED',qualification='NOT_RUN',previous=str(previous),supersededMutableArtifacts=prior.get('supersededMutableArtifacts',[]),archivedSourceBindings=bindings,gates=gates,windows=windows,
 findings=['Production publication overlap/lifecycle evidence remains bound throughpreviousrecord.','Privategraph ownenumerableiteration preserves451actualpublications and removes431423Object.values arrays but showedno CPUtimeimprovement; restoredoriginalsource.','Historical128-message transferownership test remains3/5 bothbefore/after; originalidentity assertionfailures retained.','Desktopfirstcollector foregroundlabel rejected:0/120foregroundsamples; onlyvisibleownedunoccludedwindow asserted. Correctedcontract/sources recordedwithoutrewritingrawfailure.','Actual WebGLdesynchronized=true reducedfirst120inputP95to110.152ms; tracedrepeat115.2545ms stillfails100ms. No observertime subtraction.','New trace locates oldcandidate completion after appliedinputcommit. Boundedreplacement passed4unit/3existingframecases andactualGPUwholePNG/resize/device/retirement but120inputP95117.578ms stillfailed; candidatechangesrestored.','CurrentGameviewport skipsunused3Deditorpicking andfilters3D beforeCanvas2Dsort. Actualdefault/Scene retainpicking; fullPNG/pointer/device/GPUretirement paritypasses. Current120inputP95115.9408ms stillfails100ms; no inputqualification claimed.', 'First GPU lifecycleprobe combined retained-picture faultinjection withlostcontext, wherepriorpixels intentionallydonotexist. Originalfailure retained; separateactualreplacement anddevicerecoverywindows passed withoutweakeningassertions.'],
 limitations=['All N08-02acceptance remainsNOT_RUN. Current120input windows aremixedDPI1only; no physicalkeyboard/photon/fullframe/crosspreset qualification.','Audio actual listening remainsuserdeferred. Administratorheapterminalnotprovided; no elevation attempted.'],hashes=hashes)
out=pathlib.Path(tempfile.mkdtemp(prefix='input-presentation-progress-',dir=base))/'result.json';out.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02');assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance']);task['evidence'].append(out.relative_to(root).as_posix());task['implementation']['completed'].append('输入链路补充 renderer CPU 与提交/候选/绘制时间线、实际桌面像素对照；低延迟画布实测及失败预算均保留。无收益的图遍历、候选替换实验已撤回；后者完整 PNG、GPU 取消、缩放、设备恢复和回收验证通过，未因此宣称输入资格通过。保留普通 WebGL 低延迟提示；Game 去除不用的 3D 编辑器拾取区域与 Canvas2D 的 3D 排序，真实 PNG、指针、Scene 拾取和设备恢复等价；当前 120 输入 P95=115.9408ms 仍超 100ms。');task['implementation']['remaining'][0]='继续解决普通输入尾部延迟：发布重叠/生命周期已补齐，WebGL 低延迟提示和 Game 未使用拾取工作削减已实现并通过对应功能验证；当前 mixed/DPI1 的 120 输入完整合成截图 P95=115.9408ms，100ms 预算仍 FAIL。不得扣除观测耗时或用采集 PASS 代替资格；继续结构性定位及主帧/跨档位/DPI 验证，保留全部失败和设备暂缓。';plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8');print(json.dumps({'result':str(out),'boundFiles':len(hashes),'gates':len(gates),'windows':len(windows)}))
