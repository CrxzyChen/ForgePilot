"""Preserve the unadopted list split and current ordinary fence variability."""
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
contract=bind(root/'docs/development/contracts/N08-RAF-VISIBILITY-PREPARATION.json');spec=read(contract)
candidate=read(bind(base/'raf-visibility-candidate-lp_o7nsz/sources.json'))
for row in spec['sources']+candidate:
 p=bind(row['snapshot']);assert sha(p)==row['sha256'];archives[row['sha256']]=p
for row in spec['sources']:assert sha(bind(row['path']))==row['sha256']
assert not (root/'scripts/engine-product/check-raf-visibility-barrier.mjs').exists()
gates=[]
for name,folder,count in [('window','raf-visibility-window/run-gPALUS',2),('barrier-and-no-GL','raf-visibility-barrier/run-c3qyrl',1),('candidate-input','input-tail-trace/run-rKYIkO',1),('restored-input','input-tail-trace/run-dB1RTu',1)]:
 p=bind(root/'artifacts/engine-functional/N08'/folder/'result.json');g=read(p)
 assert g['status']=='PASS' and not g['skips'] and not g['changedInputs'] and not g['failures']
 assert len(g['cases'])==count and all(c['status']=='PASS' for c in g['cases'])
 verify(g['hashes']);verify(g['artifactHashes']);gates.append(dict(name=name,path=str(p),scope=g['scope'],cases=g['cases']))
probe=gates[1]['cases'][0]['details']['barrier'];assert probe['listPasses']>=3 and probe['listGl']['methods']>100 and probe['listGl']['totalCalls']>1000
assert not probe['listGl']['forbidden'] and probe['negativeCalls']==['getError','createBuffer','clear']
windows=[]
for label,folder,p95,queries in [('candidate','input-capture-page-prepared-T1O5kC/capture-pteXmr',122.5146,185),('restored','input-capture-page-prepared-lv5tJF/capture-OVD35Y',142.3560,155)]:
 p=bind(base/folder/'result.json');raw=read(p);parts=[]
 assert raw['status']=='PASS' and raw['retirement']==dict(checked=13,alive=[]) and raw['exit']==dict(code=0,signal=None)
 assert raw['webglContext']['desynchronized'] is False and raw['webglContext']['preserveDrawingBuffer'] is True
 assert raw['finalRuntime']['status']=='paused' and 'hostScheduleOverload' not in raw['finalRuntime']
 for name in ['input-latency-analysis','input-tail-stage-analysis','input-gpu-timing-analysis','input-fence-cadence']:
  a=read(bind(p.parent/(name+'.json')));verify(a['hashes']);parts.append(a)
 latency,stages,gpu,cadence=parts
 assert latency['status']=='COLLECTION_VALIDATED' and latency['budget']=='FAIL' and len(latency['negativeControls'])==5
 assert abs(latency['upperBoundMs']['p95']-p95)<.001
 assert stages['status']=='ALL120_STAGES_VALIDATED' and len(stages['negativeControls'])==3 and len(gpu['negativeControls'])==10
 a=gpu['animation'];assert a['queries']['created']==a['queries']['deleted']==a['measured']==queries and a['queries']['live']==0 and not a['pending']
 assert a['measuredWithoutCompletedFence']==[queries]
 animation_ids={r['fenceId'] for r in raw['presentationInputTrace']['gpu']['rows']}
 assert all((f['role']=='animation')==(f['id'] in animation_ids) for f in cadence['completed'])
 windows.append(dict(label=label,raw=str(p),input=latency['upperBoundMs'],budget=latency['budget'],commits=latency['commits'],retirement=raw['retirement'],stages=stages['stages'],cadence=cadence['summary'],incompleteFences=cadence['incompleteAtEnd'],animation={k:v for k,v in a.items() if k!='pairs'}))
prior_cadence=read(bind(base/'input-capture-page-prepared-lv5tJF/capture-5sWrNL/input-fence-cadence.json'));verify(prior_cadence['hashes'])
previous=bind(base/'raf-shadow-progress-e9winl2o/result.json');verify(read(previous)['hashes'])
for p in base.glob('raf-visibility*.log'):
 if p.name!='raf-visibility-record.log':bind(p)
bind(base/'raf-visibility-between-captures-load.json')
for name in ['check-raf-visibility-window.mjs','record-raf-visibility-preparation.py','analyze-input-fence-cadence.py']:bind(root/'scripts/engine-product'/name)
out=pathlib.Path(tempfile.mkdtemp(prefix='raf-visibility-progress-',dir=base))
report=dict(identity='n08-raf-visibility-preparation-progress/1',status='VISIBILITY_SPLIT_NOT_ADOPTED_EXACT_SHADOW_BASELINE_RESTORED',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),previous=str(previous),contract=str(contract),candidate=candidate,production=spec['sources'],gates=gates,windows=windows,earlierSameBaselineCadence=prior_cadence['summary'],archivedSourceSubstitutions=substitutions,
 findings=['Candidate moved main culling/order/sort before draw-ready only after full shadow preparation on async selected/default-weight path. Same resource residency/allocation order, no extra eligibility scan or cache; synchronous/no-shadow/weight-debug fallback retained original execution. Clear,target begin,shadow/main draw,composite/publication stayed after barrier.',
 'Two original real-window cases pass, including all3 exact PNGs against frozen source, Game pointer/Scene picking,5200ms idle,resize/device recovery,zero resources. Actual held-ready cancellation additionally preserves composed picture and rejects foreign owner, clears numeric state and rebuilds. Instrumented early list made zero GL calls; method observer covered >100methods and >1000actual calls, with getError/createBuffer/clear negative controls. Typecheck/lint passed.',
 'Candidate120input P95122.5146msFAIL, adjacent exact-restored baseline142.3560msFAIL. Previous same-baseline106.0104/107.0009ms remain. This pair does not establish a stable gain, and moving work alone is not a CPU reduction; candidate not adopted. Production renderer restored byte-for-byte to shadow-preparation version; candidate and candidate-only barrier check archived, inapplicable root check removed.',
 'Originalpixel/input/ledger/audio/13processretirement pass both windows.185/155animation queries all measured/deleted; terminal host fence incomplete in each trace remains explicit.',
 'Same restored baseline now has main-fence first-observed-completion P9522.8ms versus earlier10.4ms; main last-pending-to-ready gap10.3 versus5.9ms, and task-pending-to-draw-ready>8ms count31 versus2. Callback work P9539.8 versus38.6ms, frame-to-draw62.2 versus44.5ms. These are observed bounds on renderer clock, not true GPU completion or proof more polling helps. Existing main/animation classification was cross-checked against actual animation-query fence IDs for both new windows.',
 'Between-captures CPU process snapshot is retained separately and cannot explain load during earlier captures. No user process was stopped, no system configuration changed.'],
 next='Investigate main-frame completion variability rather than further moving ~1ms list work: bind the full shadow/main/composite GPU interval and existing fence poll callbacks in the same ordinary input window, then separate GPU query duration from first observed readiness and event-loop gaps. Preserve existing polling count and all validations; diagnostic timing must remain opt-in and not substitute performance qualification.',
 limitations=['N08-02 remains IMPLEMENTING with allthreeacceptanceNOT_RUN.100msinput/fullframe/fullprofile incomplete.','No-flicker normal composition retained. N06 listening and N08-01 privileged heap deferrals unchanged.'],hashes=hashes)
result=out/'result.json';result.write_bytes((json.dumps(report,ensure_ascii=False,indent=2)+'\n').encode())
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance']) and not any('raf-visibility-progress-' in e for e in task['evidence'])
shutil.copyfile(plan_path,out/'ENGINE-PLAN.before.json');task['evidence'].append(result.relative_to(root).as_posix())
task['implementation']['completed'].append('完成主可见性/排序准备前移对照：仅完整阴影准备后的普通异步selected/default-weight路径启用，原资源分配顺序和后续清屏/提交不变。真实三帧PNG/指针/Scene/5200ms空闲/resize/设备/回收及实际ready屏障保图/外owner拒绝/取消重建通过；监测覆盖100余GL方法，早期列表零GL调用，getError/createBuffer/clear反向检查通过，类型/lint通过。普通候选P95 122.5146msFAIL，相邻精确恢复142.3560msFAIL；原同版本106.0104/107.0009ms保留，无稳定收益证据，候选已归档并逐字恢复阴影准备版本。185/155查询全测量删除，各末栅栏未完成显式保留，两轮13进程退出。对同版本快慢轨迹，主栅栏首次观察完成P95 10.4→22.8ms、帧到draw44.5→62.2ms，回调38.6→39.8ms；仅观察区间，不当作GPU实际耗时或新增轮询收益。')
task['implementation']['remaining'][0]='继续解决输入超100ms，当前生产保留阴影准备拆分(lv5tJF)，可见性前移候选已归档恢复。重点定位同版本主画面完成观察波动：完整shadow/main/composite GPU区间与既有主fence的关联尚不足，须在普通输入窗口绑定并分开GPU时间、首次观察完成和事件循环间隔，不相减跨时钟、不将诊断查询替代资格、不新增轮询或放松校验。维持正常合成/READ/完整数值和GL检查/2预检查；历史所有高低值、未完成末栅栏及N06/N08-01暂缓保留。'
plan_path.write_bytes((json.dumps(plan,ensure_ascii=False,indent=2)+'\n').encode());print(json.dumps(dict(result=str(result),files=len(hashes),gates=len(gates))))
