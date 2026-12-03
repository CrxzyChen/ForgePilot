"""Bind the adopted preparation split, its lifecycle evidence and failed budget."""
import datetime,hashlib,json,pathlib,shutil,tempfile
root=pathlib.Path.cwd();base=root/'artifacts/engine-product/N08'
read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
def sha(p):
 with open(p,'rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
hashes={};archives={};substitutions=[]
def bind(p):
 p=pathlib.Path(p).resolve();hashes[str(p)]=sha(p);return p
def verify(mapping):
 for p,h in mapping.items():
  if pathlib.Path(p).is_file() and sha(p)==h:bind(p)
  else:
   assert h in archives,(p,h)
   row=dict(source=p,sha256=h,snapshot=str(archives[h]))
   if row not in substitutions:substitutions.append(row)
contract=bind(root/'docs/development/contracts/N08-RAF-SHADOW-PREPARATION.json');spec=read(contract)
candidate_path=bind(base/'raf-shadow-candidate-h82himk5/sources.json');candidate=read(candidate_path)
for row in spec['sources']+candidate:
 p=bind(row['snapshot']);assert sha(p)==row['sha256'];archives[row['sha256']]=p
for row in candidate:assert sha(bind(row['path']))==row['sha256']
failed_source=bind(base/'raf-shadow-candidate-h82himk5/check-raf-shadow-barrier-before-report-fix.mjs');archives[sha(failed_source)]=failed_source
gates=[]
for name,folder,count in [
 ('exact-window-reference','raf-shadow-window/run-vgijdd',2),
 ('actual-ready-cancellation','raf-shadow-barrier/run-Jn94a3',1),
 ('original-phase-measurement','input-cpu-phases/run-Y3Z2mn',1),
 ('candidate-phase-measurement','input-cpu-phases/run-HZmfxy',1),
 ('candidate-input','input-tail-trace/run-K2GZGV',1),
 ('control-input','input-tail-trace/run-qgtIUF',1),
 ('candidate-repeat','input-tail-trace/run-70KHwH',1)]:
 p=bind(root/'artifacts/engine-functional/N08'/folder/'result.json');g=read(p)
 assert g['status']=='PASS' and not g['skips'] and not g['changedInputs'] and not g['failures']
 assert len(g['cases'])==count and all(c['status']=='PASS' for c in g['cases'])
 verify(g['hashes']);verify(g['artifactHashes']);gates.append(dict(name=name,path=str(p),scope=g['scope'],cases=g['cases']))
failed_path=bind(root/'artifacts/engine-functional/N08/raf-shadow-barrier/run-upFsSa/result.json');failed=read(failed_path)
assert failed['status']=='FAIL' and len(failed['cases'])==1 and failed['cases'][0]['status']=='FAIL'
verify(failed['hashes']);verify(failed['artifactHashes'])
windows=[]
for label,folder,p95,queries,unpaired in [
 ('candidate','input-capture-page-prepared-lv5tJF/capture-Q9Xs6w',106.0104,174,[]),
 ('control','input-capture-page-prepared-QpGsWp/capture-Gm7SM7',156.2204,156,[156]),
 ('candidate-repeat','input-capture-page-prepared-lv5tJF/capture-5sWrNL',107.0009,165,[])]:
 p=bind(base/folder/'result.json');raw=read(p);parts=[]
 assert raw['status']=='PASS' and raw['retirement']==dict(checked=13,alive=[]) and raw['exit']==dict(code=0,signal=None)
 assert raw['webglContext']['desynchronized'] is False and raw['webglContext']['preserveDrawingBuffer'] is True
 assert raw['finalRuntime']['status']=='paused' and 'hostScheduleOverload' not in raw['finalRuntime']
 for name in ['input-latency-analysis','input-tail-stage-analysis','input-gpu-timing-analysis']:
  a=read(bind(p.parent/(name+'.json')));verify(a['hashes']);parts.append(a)
 latency,stages,gpu=parts
 assert latency['status']=='COLLECTION_VALIDATED' and latency['budget']=='FAIL' and len(latency['negativeControls'])==5
 assert abs(latency['upperBoundMs']['p95']-p95)<.001
 assert stages['status']=='ALL120_STAGES_VALIDATED' and len(stages['negativeControls'])==3 and len(gpu['negativeControls'])==10
 a=gpu['animation'];assert a['queries']['created']==a['queries']['deleted']==a['measured']==queries and a['queries']['live']==0 and not a['pending']
 assert a['measuredWithoutCompletedFence']==unpaired
 windows.append(dict(label=label,raw=str(p),input=latency['upperBoundMs'],budget=latency['budget'],commits=latency['commits'],retirement=raw['retirement'],stages=stages['stages'],animation={k:v for k,v in a.items() if k!='pairs'}))
phases=[]
for label,folder,analysis,count in [
 ('before','input-capture-page-prepared-AYdkm4/capture-x7xggZ','raf-preparation-analysis',121),
 ('candidate','input-capture-page-prepared-rZ6Eiq/capture-AQuLLE','raf-shadow-preparation-analysis',118)]:
 p=bind(base/folder/'result.json');raw=read(p)
 assert raw['status']=='PASS' and raw['retirement']==dict(checked=13,alive=[])
 a=read(bind(p.parent/(analysis+'.json')));verify(a['hashes']);assert a['ordinaryFrames']==count
 latency=read(bind(p.parent/'input-latency-analysis.json'));verify(latency['hashes']);assert latency['budget']=='FAIL'
 phases.append(dict(label=label,raw=str(p),analysis=a,inputP95=latency['upperBoundMs']['p95']))
assert len(phases[0]['analysis']['negativeControls'])==5 and len(phases[1]['analysis']['negativeControls'])==6
assert all(r['casters']==1152 for r in phases[1]['analysis']['frames'])
previous=bind(base/'private-child-progress-q6runtm8/result.json');verify(read(previous)['hashes'])
for p in base.glob('raf-shadow*.log'):
 if p.name!='raf-shadow-record.log':bind(p)
for p in base.glob('raf-preparation*.log'):bind(p)
for name in ['freeze-raf-preparation.py','analyze-raf-preparation.py','freeze-raf-shadow-preparation.py','check-raf-shadow-window.mjs','check-raf-shadow-barrier.mjs','analyze-raf-shadow-preparation.py','record-raf-shadow-preparation.py']:bind(root/'scripts/engine-product'/name)
out=pathlib.Path(tempfile.mkdtemp(prefix='raf-shadow-progress-',dir=base))
report=dict(identity='n08-raf-shadow-preparation-progress/1',status='SHADOW_PREPARATION_SPLIT_ADOPTED_INPUT_BUDGET_STILL_FAIL',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),previous=str(previous),contract=str(contract),production=candidate,preTrial=spec['sources'],gates=gates,windows=windows,phases=phases,
 failures=[dict(path=str(failed_path),cases=failed['cases']),dict(path=str(base/'raf-shadow-barrier-first-derivation-failure.log'),reason='Build anchor matched ordinary and identity-probe branches; restricted exact line boundary before execution.')],
 archivedSourceSubstitutions=substitutions,
 findings=['Owner reported no flicker in the observed test. Preserve normal composition, retained complete picture, READ usage, full numeric/GL validation, fences/timeouts, two prechecks and all budgets.',
 'Ordinary asynchronous controller transaction prepares the same shadow caster list before draw-ready. Same original snapshot and resource closure; list is discarded with generator cancellation. Lazy resource uploads can occur, so this is not pure CPU. Shadow pass construction/submission, default clear, main draw, composite and publication remain after the barrier. Synchronous path retains original order.',
 'Before measurement: terminal128 contains121 ordinary frames, post-resource active wall median6.5/P957.5ms; shadowOther per-frame residual median1.8/P952.5ms includes state work. Candidate terminal128 contains118 ordinary frames and1152 prepared casters each; preparation median1.7/P952.3ms and shadow-after-barrier median0.7/P951.2ms. Quantiles are not subtracted; barrier may be reached from RAF, so no claim all preparation runs outside RAF or total CPU work was removed.',
 'Original complete-picture checks pass: all three PNGs equal exact pre-change reference, Game pointer and Scene picking, retained pending picture,5200ms idle, resize/device recovery and zero owned resources. Actual held draw-ready transaction additionally rejects foreign preparation owner, cannot cross barrier on repeated preparation, preserves composed picture, clears numeric state on cancellation and rebuilds complete frame. Typecheck and targeted lint pass.',
 'Ordinary120input candidate106.0104msFAIL, exact-restored control156.2204msFAIL, same candidate repeated107.0009msFAIL. Earlier controls104.9847/113.4240/115.8384ms remain evidence of variability; adjacent difference is not a stable causal gain. Adopt measured stage placement with lifecycle equivalence, not100ms qualification. CPU-instrumented114.8998ms alsoFAIL and not default performance.',
 'All3ordinary windows preserve pixel/input/ledger/audio and13process retirement.174/156/165 animation queries measured and deleted; control terminalquery156 lacks completed host fence in scalar trace, preserved explicitly. First20CPU traces and terminal128 ring are not all120 stage attribution.',
 'Two test adapter failures preserved: nonunique build anchor before gate; report field insertion broke original async-probe marker. Fixed adapters without relaxing assertions. No production runtime failure hidden or acceptance promoted.'],
 next='Continue ordinary input tail attribution and consider main visibility/order preparation only after separating pure list work from resource uploads/budget order and target clear. Keep the same full snapshot transaction and original submission order; do not retry rejected candidate replacement or previous-main-fence overlap without new causal evidence.',
 limitations=['N08-02 IMPLEMENTING;allthreeacceptanceNOT_RUN. Sustained60Hz/fullframe/100msinput qualification remains incomplete.','User no-flicker feedback is observed-window evidence, not all-device proof. N06 listening and N08-01 privileged heap deferrals unchanged.'],hashes=hashes)
result=out/'result.json';result.write_bytes((json.dumps(report,ensure_ascii=False,indent=2)+'\n').encode())
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance']) and not any('raf-shadow-progress-' in e for e in task['evidence'])
shutil.copyfile(plan_path,out/'ENGINE-PLAN.before.json');task['evidence'].append(result.relative_to(root).as_posix())
task['implementation']['completed'].append('普通异步controller路径将原阴影caster准备移至draw-ready屏障前，仍保留清屏/阴影及主绘制/合成发布时机，同步路径顺序不变。末128帧中118普通帧各1152caster，准备P95 2.3ms、屏障后阴影P95 1.2ms；仅阶段拆分，不宣称总CPU减少或所有准备均在RAF外。原真实整窗三帧PNG/输入/Scene/5200ms空闲/resize/设备/回收通过；新增实际ready屏障保图、外owner拒绝、重复准备不发布、取消清数值缓存并重建通过。类型和lint通过，两次测试适配失败保留。普通候选106.0104msFAIL、精确恢复对照156.2204msFAIL、同构建复测107.0009msFAIL；旧低值对照保留，不据差值宣称稳定收益。174/156/165查询全测量删除，对照末栅栏未完成保留；三轮13进程退出。采用已验证的阶段前移，当前构建lv5tJF，正常合成不变，未推进性能验收。')
task['implementation']['remaining'][0]='继续解决普通输入超100ms：当前阴影准备拆分构建lv5tJF两轮106.0104/107.0009msFAIL，相邻精确恢复156.2204msFAIL及此前低值对照保留。已验证原快照/屏障保图/取消/设备/完整像素一致；下一步结合全120阶段轨迹定位剩余frame到draw等待，评估主可见性/排序准备时必须区分资源上传、GPU预算分配顺序与目标清屏，不把全部visibility阶段当纯CPU。维持READ/正常合成/完整数值和GL检查/2预检查，不重试已拒绝方案而无新因果依据；N06/N08-01暂缓不变。'
plan_path.write_bytes((json.dumps(plan,ensure_ascii=False,indent=2)+'\n').encode());print(json.dumps(dict(result=str(result),files=len(hashes),gates=len(gates))))
