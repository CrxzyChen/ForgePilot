"""Preserve the rejected shared GL-checkpoint experiment and restore evidence."""
import datetime, hashlib, json, pathlib, re, shutil, tempfile
root=pathlib.Path.cwd();base=root/'artifacts/engine-product/N08';hashes={};archives={};substitutions=[]
read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
def sha(p):
 with open(p,'rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def bind(p):
 p=pathlib.Path(p).resolve();hashes[str(p)]=sha(p);return p
def archive(p):
 p=bind(p);archives[sha(p)]=p
for pattern in ['frame-validation-before-*','frame-validation-rejected-*']:
 for folder in base.glob(pattern):
  if folder.is_dir():
   for p in folder.iterdir():
    if p.is_file():archive(p)
  elif folder.is_file():archive(folder)
for p in base.glob('check-frame-validation-before-*.mjs'):archive(p)
def verify(mapping):
 for p,expected in mapping.items():
  if pathlib.Path(p).is_file() and sha(p)==expected:bind(p)
  else:
   assert expected in archives,(p,expected)
   q=archives[expected];assert sha(q)==expected
   row=dict(source=p,expectedSha256=expected,snapshot=str(q))
   if row not in substitutions:substitutions.append(row)
contract_path=bind(root/'docs/development/contracts/N08-SHARED-FRAME-ERROR-CHECKPOINT.json');contract=read(contract_path)
restoration_path=bind(base/'frame-validation-rejected-a1kvw1af/restoration.json');restoration=read(restoration_path)
for row in restoration['candidateSources']:assert sha(bind(row['snapshot']))==row['sha256']
for row in contract['sources']:assert sha(bind(row['path']))==sha(bind(row['snapshot']))==row['sha256']
assert not pathlib.Path(restoration['removedNewFile']).exists()
gates=[]
for name,status in [('frame-validation-original-main','PASS'),('frame-validation-original-ledger','PASS'),('frame-validation-gpu-fixed','FAIL'),('frame-validation-gpu-diagnostic','FAIL'),('frame-validation-gpu-exact-color','PASS'),('frame-validation-window','PASS'),('frame-validation-input','PASS')]:
 log=bind(base/(name+'.log'));matches=re.findall(r'D:\\game-creator\\artifacts\\engine-functional\\[^\r\n;]+\\run-[A-Za-z0-9]+',log.read_text(encoding='utf8'));assert len(matches)==1,(name,matches)
 path=bind(pathlib.Path(matches[0])/'result.json');g=read(path);assert g['status']==status and not g['skips'] and not g['changedInputs']
 assert (not g['failures'])==(status=='PASS') and all(c['status']==status for c in g['cases'])
 verify(g['hashes']);verify(g['artifactHashes']);gates.append(dict(name=name,path=str(path),scope=g['scope'],status=status,cases=g['cases']))
by_name={g['name']:g for g in gates};gpu=by_name['frame-validation-gpu-exact-color']['cases'][0]['details'];assert len(gpu['cases'])==23 and gpu['ownedAfterClose']==0 and gpu['counts']==[dict(mixed=False,before=2,after=1),dict(mixed=True,before=3,after=1)]
assert len(by_name['frame-validation-original-main']['cases'][0]['details']['cases'])==16
window=by_name['frame-validation-window']['cases'][0]['details'];assert window['actualPngEqual'] and window['pointerEqual'] and window['devicePngEqual'] and window['ownedAfterClose']==0 and window['sceneRegions']==[672,672,672]
for path in window['paths']:bind(path)
raw_path=bind(base/'input-capture-page-prepared-vPJYky/capture-tdGWNp/result.json');raw=read(raw_path)
latency=read(bind(raw_path.parent/'input-latency-analysis.json'));stage=read(bind(raw_path.parent/'input-tail-stage-analysis.json'));timing=read(bind(raw_path.parent/'input-gpu-timing-analysis.json'))
assert raw['status']=='PASS' and raw['retirement']==dict(checked=13,alive=[]) and raw['webglContext']['desynchronized'] is False and raw['finalRuntime']['status']=='paused' and 'hostScheduleOverload' not in raw['finalRuntime']
assert latency['status']=='COLLECTION_VALIDATED' and latency['budget']=='FAIL' and latency['upperBoundMs']['samples']==120 and len(latency['negativeControls'])==5
assert stage['status']=='ALL120_STAGES_VALIDATED' and len(stage['negativeControls'])==3 and timing['status']=='MEASURED_NOT_QUALIFIED'
for r in [latency,stage,timing]:verify(r['hashes'])
animation=timing['animation'];assert animation['queries']['created']==animation['queries']['deleted']==animation['measured']==175 and not animation['pending'] and not animation['measuredWithoutCompletedFence']
assert raw['coldReadiness'][-1]['retry'] is False
for p in base.glob('frame-validation-*.log'):bind(p)
for p in (base/'frame-validation-gpu-EeaqG6').iterdir():
 if p.is_file():bind(p)
bind(pathlib.Path(__file__))
previous=bind(base/'main-scalar-profile-progress-p64iu03o/result.json')
production=[dict(path=str(bind(r['path'])),sha256=sha(r['path'])) for r in contract['sources']]
out=pathlib.Path(tempfile.mkdtemp(prefix='frame-validation-progress-',dir=base))
report=dict(identity='n08-frame-validation-progress/1',status='EXPERIMENT_REJECTED_INPUT_BUDGET_NOT_MET_BASELINE_RESTORED',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),previous=str(previous),contract=str(contract_path),restoration=str(restoration_path),productionSources=production,archivedSourceSubstitutions=substitutions,gates=gates,window=dict(raw=str(raw_path),input=latency['upperBoundMs'],budget=latency['budget'],commits=latency['commits'],stages=stage['stages'],animation={k:v for k,v in animation.items() if k!='pairs'},initialReadiness=raw['renderReadiness'],resolvedReadiness=raw['coldReadiness'][-1]),findings=[
 'Owner reported no whole-Studio flicker. Keep ordinary synchronized composition and preserveDrawingBuffer. This observation is not a promise for all devices or conditions.',
 'Candidate combined only pass-wide main begin/finish and mixed2D checks inside one context-bound one-use frame token. Cold uniform/type/resource checks, original synchronous APIs, animation validation and main-completion fences stayed immediate/unchanged. Logical phase misuse closed the token; renderer finally aborted failed tokens. No GPU resources or SDK handles added.',
 'Original16actualGPU cases and ledger lifecycle pass. New23cases pass including actual full4096byte pixel comparison, actual mixed shape, warm2to1/3to1 query counts, real driver errors before/after main, inside overlay and overlay restoration, cold wrong-type rejection, forge/foreign/duplicate/stale/mode errors and17allocations/17deletions. Wholewindow main/shadow PNG,Gamepointer,Scene672regions,5200msidle,actualdevice loss/restore andzeroresourceleaks pass.',
 'The first new harness failed shader-string escaping before Electron launch. Two later GPU harness runs failed a hardcoded0.5-to8bit128 corner expectation: actual driver output127, while center green and exact old/new full-frame comparison passed. A saturated red fixture makes the corner255 exactly; no tolerance was relaxed. All failures and exact script versions preserved.',
 'Ordinary120inputs P95=122.0572ms,P50=87.7518ms FAIL100ms.1551commits,allpixel/identity/ledger/audio checks and13processretirement pass.175animationqueries measured/paired/retired,median0.581632ms. CallbackP95=40.5ms,inputToStore35.0ms,frameToDraw46.5ms; different interval quantiles are not added. Prior107.4852ms is a separate window, not a causal paired benchmark.',
 'Fewer driver queries did not establish end-to-end improvement. Rejected the candidate, archived11sourcefiles plus exact test harnesses, restored4changedproductionfiles byte-for-byte to the frozen baseline, removed only the new candidate module and its experimental harnesses. This is source-component restoration, not runtime/solver/external-I/O rollback. Candidate type/lint checks passed; baseline source identity is exact.',
 'Existing rendering clears the default framebuffer before offscreen work. This experiment never established retaining old pixels for every failed main frame. Only existing pending-animation whole-picture behavior remains claimed; composite errors still use the existing completion fence.'
 ],next='Use the mapped FrameMatrixCache.borrowPrivate and numeric-cache resolve sample weights to measure duplicate per-frame matrix-row allocations before changing ownership. Compare private immutable inputs against generic/mutable/alias/capacity/eviction/failure cases, preserve bounded memory and copied public results. Avoid weakening GL error checks again without new evidence. No repeated local-bounds scalar rewrite.',limitations=['N08-02 IMPLEMENTING; allthreeacceptance NOT_RUN.100msinput,fullframe,default-path/crossprofile,physicalscanout andmemory qualification remain incomplete.','N06listening andadministratorheapterminal deferrals unchanged. No installation/publication/packaging oruserclientreplacement.'],hashes=hashes)
result=out/'result.json';result.write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02');assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance']) and not any('frame-validation-progress-' in p for p in task['evidence']);shutil.copyfile(plan_path,out/'ENGINE-PLAN.before.json');task['evidence'].append(result.relative_to(root).as_posix())
task['implementation']['completed'].append('主帧GL错误检查合并候选已完整实现并否决：原16项GPU/ledger生命周期、新23项真实错误/混合2D/完整像素/私有令牌/回收、整窗主画面与阴影/指针/Scene/闲置/设备恢复通过；预热检查次数2→1、混合3→1。普通120输入P95=122.0572ms仍FAIL，未建立相对此前107.4852ms的收益，已冻结候选11文件并按SHA恢复4生产文件，删除仅本候选新增模块。保留编译转义及0.5颜色量化测试失败；改用饱和色后逐像素检查通过，未放宽容差。动画175查询全部测量/配对/回收，中位0.581632ms；保持用户确认无闪烁的正常合成。现有失败帧会提前清默认画布，不宣称任意失败保留旧图。')
task['implementation']['remaining'][0]='继续解决普通输入超100ms：主绘制GL检查合并已因无端到端收益撤回，不再把减少查询数当成延迟改善。下一步依据已有调用栈测量FrameMatrixCache.borrowPrivate与持久numeric resolve之间的重复帧内行分配；先冻结私有不可变输入、通用可变输入、同ID别名、容量/淘汰及错误行为，再做局部配对与普通窗口实测。保留完整GL检查、2次预检查、正常合成、质量/规模/预算与设备暂缓；不重复已否决的局部bounds标量改写。'
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8');print(json.dumps(dict(result=str(result),files=len(hashes),gates=len(gates),sources=len(production))))
