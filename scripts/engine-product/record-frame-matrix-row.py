"""Bind frame-row work reduction to exact source, interaction and input evidence."""
import datetime,hashlib,json,pathlib,re,shutil,tempfile
root=pathlib.Path.cwd();base=root/'artifacts/engine-product/N08';hashes={}
read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
def sha(p):
 with open(p,'rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def bind(p):
 p=pathlib.Path(p).resolve();hashes[str(p)]=sha(p);return p
def verify(mapping):
 for p,expected in mapping.items():assert sha(bind(p))==expected,p
contract_path=bind(root/'docs/development/contracts/N08-FRAME-MATRIX-ROW.json');contract=read(contract_path)
for row in contract['sources']:assert sha(bind(row['snapshot']))==row['sha256']
previous_path=bind(base/'frame-validation-progress-o1mrcecx/result.json');previous=read(previous_path);gates=[]
for name in ['frame-matrix-row-original','frame-matrix-row-borrow','frame-matrix-row-private','frame-matrix-row-numeric','frame-matrix-row-paired','frame-matrix-row-window','frame-matrix-row-input']:
 log=bind(base/(name+'.log'));matches=re.findall(r'D:\\game-creator\\artifacts\\engine-functional\\[^\r\n;]+\\run-[A-Za-z0-9]+',log.read_text(encoding='utf8'));assert len(matches)==1,(name,matches)
 path=bind(pathlib.Path(matches[0])/'result.json');g=read(path);assert g['status']=='PASS' and not g['skips'] and not g['changedInputs'] and not g['failures'] and all(c['status']=='PASS' for c in g['cases'])
 verify(g['hashes']);verify(g['artifactHashes']);gates.append(dict(name=name,path=str(path),scope=g['scope'],cases=g['cases']))
by_name={g['name']:g for g in gates};paired=by_name['frame-matrix-row-paired']['cases'];work=paired[0]['details'];cpu=paired[2]['details']
assert work['removedEmptyArrays']==6912 and work['removedWeakSetReads']==48384 and work['frameRowsUnchanged'] and all(len(s)==40 for s in cpu['samples'])
window=by_name['frame-matrix-row-window']['cases'][0]['details'];assert window['actualPngEqual'] and window['pointerEqual'] and window['devicePngEqual'] and window['ownedAfterClose']==0 and window['sceneRegions']==[672,672,672]
for path in window['paths']:bind(path)
raw_path=bind(base/'input-capture-page-prepared-5EiEIm/capture-UDfsJR/result.json');raw=read(raw_path)
latency=read(bind(raw_path.parent/'input-latency-analysis.json'));stage=read(bind(raw_path.parent/'input-tail-stage-analysis.json'));timing=read(bind(raw_path.parent/'input-gpu-timing-analysis.json'))
assert raw['status']=='PASS' and raw['retirement']==dict(checked=13,alive=[]) and raw['webglContext']['desynchronized'] is False and raw['finalRuntime']['status']=='paused' and 'hostScheduleOverload' not in raw['finalRuntime']
assert latency['status']=='COLLECTION_VALIDATED' and latency['budget']=='FAIL' and latency['upperBoundMs']['samples']==120 and len(latency['negativeControls'])==5
assert stage['status']=='ALL120_STAGES_VALIDATED' and len(stage['negativeControls'])==3 and timing['status']=='MEASURED_NOT_QUALIFIED'
for r in [latency,stage,timing]:verify(r['hashes'])
animation=timing['animation'];assert animation['queries']['created']==animation['queries']['deleted']==animation['measured']==171 and not animation['pending'] and not animation['measuredWithoutCompletedFence']
assert raw['coldReadiness'][-1]['retry'] is False
for p in base.glob('frame-matrix-row-*.log'):bind(p)
for name in ['record-frame-matrix-row.py','check-frame-matrix-row.mjs','check-frame-matrix-row-window.mjs']:bind(root/'scripts/engine-product'/name)
paths=dict.fromkeys([r['path'] for r in previous['productionSources']]+[r['path'] for r in contract['sources']]);production=[dict(path=str(bind(p)),sha256=sha(p)) for p in paths]
out=pathlib.Path(tempfile.mkdtemp(prefix='frame-matrix-row-progress-',dir=base))
report=dict(identity='n08-frame-matrix-row-progress/1',status='LOCAL_CPU_AND_ALLOCATION_REDUCTION_IMPLEMENTED_INPUT_BUDGET_NOT_MET',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),previous=str(previous_path),contract=str(contract_path),productionSources=production,gates=gates,work=work,cpu=cpu,window=dict(raw=str(raw_path),input=latency['upperBoundMs'],budget=latency['budget'],commits=latency['commits'],stages=stage['stages'],animation={k:v for k,v in animation.items() if k!='pairs'},initialReadiness=raw['renderReadiness'],resolvedReadiness=raw['coldReadiness'][-1]),findings=[
 'Existing frame row already proves immutable runtime input and exact resolver identity. Hit now uses that frame-local proof without another globalWeakSet ownership query. Misses still prove ownership and matrix shape/ownership; unproven outputs still copy. Generic rows use original kind/value validation and cannot enter a private borrow hit. Ownership proofs are never revoked by the runtime owner.',
 'Borrow rows omit unused kind and emptyvaluesarray, using a discriminated row shape. The same per-frame Map remains; no persistent frame history or new SDK/protocol handle. Existing4096rows/4MiB cap and conservative320byte charge remain, even though actual row allocation is smaller.',
 'Actual1152mixed matrices,6frames,8consumers preserve all values and reports. Map.set/WeakSet.has observations show6912fewer empty arrays and48384fewer ownership queries, while6912frame rows still allocate.40isolated alternatingCPU pairs reduce median0.85585625to0.74251875ms, P951.002725to0.9149375ms. This measures local work only, not total GC time or end-to-end input causation.',
 'Unchanged original frame,frame-borrow,private-numeric-borrow andnumeric-cache gates pass. Differential same-ID distinct inputs,resolver replacement,generic/borrow interleaving,scratch mutation,signedzero,failed resolver/shape andbyte overflow pass. Original4100capacity/disabled/getter/new-frame assertions retained. Types/lint pass.',
 'Wholewindow exact main/shadow PNG,pointer Gameinput,Scene672regions,5200msidle,actualdeviceloss/restore andzeroresourceleaks pass. Normal synchronized composition,preserveDrawingBuffer,2prechecks,fullGPUvalidation andallquality/scale/budgets unchanged.',
 'Ordinary120inputs P95=106.6641msFAIL100ms with1520commits; comparison with earlier107.4852ms is not causal paired evidence.171animationqueries allmeasured/paired/retired,median0.603136ms. CallbackP95=40.8ms,inputToStore38.9ms,frameToDraw45.7ms; do notsum independentquantiles. Alloriginalinputpixel/identity/ledger/audio and13processretirement passed. Existing pre-readyviewportretry resolves beforemeasurement.'
 ],next='Measure whether the remaining per-frame matrix Map and row duplication can be removed from ordinary private immutable rendering by reusing bounded persistent matrix rows. First preserve all alias/resolver/generic/eviction/version and failure semantics; do not silently reuse a changed cache version or retain DTOs strongly. Local CPU reduction alone cannot qualify the100msinput target. Also inspect current runtime-publication-port onmessage sample ownership before choosing a larger optimization; no new generic audit loop or weakened GL checks.',limitations=['N08-02 IMPLEMENTING, allthreeacceptance NOT_RUN. Input/fullframe/default-path/crossprofile/physicalscanout/memory qualification incomplete.','N06listening andadministratorheapterminal deferrals unchanged; noinstallation/publication/packaging oruserclientreplacement.'],hashes=hashes)
result=out/'result.json';result.write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02');assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance']) and not any('frame-matrix-row-progress-' in p for p in task['evidence']);shutil.copyfile(plan_path,out/'ENGINE-PLAN.before.json');task['evidence'].append(result.relative_to(root).as_posix())
task['implementation']['completed'].append('帧矩阵借用行命中复用已建立的私有输入证明，首次/新resolver仍完整校验；借用行移除未用kind与空values数组，通用复制、失效、4096行/4MiB及320字节保守记账不变。1152对象×6帧×8读取值与报告完全一致，实测少6912空数组、48384所有权查询；40组隔离配对CPU中位0.855856→0.742519ms，仅局部减负。原frame/borrow/private/numeric、别名/交错/容量/错误、整窗PNG/指针/Scene/闲置/设备/回收通过。普通120输入P95=106.6641ms仍FAIL，171动画查询均测量/配对/回收，中位0.603136ms；保持无闪烁正常合成和全部GL检查。')
task['implementation']['remaining'][0]='继续解决普通输入106.6641ms超100ms：已减少帧矩阵借用行空数组与重复证明，但每帧Map及行仍创建。下一步测量能否在普通私有不可变渲染中复用有界持久matrix行，先锁定同ID别名/resolver/通用可变输入/淘汰/版本与失败行为，不强持有DTO、不静默越过变化版本；局部CPU收益不等于输入资格。也可依据已有runtime-publication-port onmessage样本检查实际工作归属，避免再做泛化审计。保留完整GL检查、2次预检查、正常合成、质量/规模/预算与设备暂缓。'
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8');print(json.dumps(dict(result=str(result),files=len(hashes),gates=len(gates),sources=len(production))))
