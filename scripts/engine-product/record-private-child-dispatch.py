"""Bind the adopted no-op dispatch removal without claiming latency qualification."""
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
contract=bind(root/'docs/development/contracts/N08-PRIVATE-CHILD-DISPATCH.json');spec=read(contract)
candidate_path=bind(base/'private-child-candidate-q7ysy0s4/sources.json');candidate=read(candidate_path)
for row in spec['sources']+candidate:
 p=bind(row['snapshot']);assert sha(p)==row['sha256'];archives[row['sha256']]=p
for row in candidate:assert sha(bind(row['path']))==row['sha256']
gates=[]
for name,folder,count in [
 ('worker-differential','N08/private-child-dispatch/run-qrOKo2',6),
 ('generic-current-baseline','N08/private-own-generic-current-baseline/run-pgC4d4',2),
 ('original-delta','R15/studio-render-publication-delta/run-rttod3',1),
 ('actual-port','N08/render-port-fields/run-BAIKij',5),
 ('candidate-input','N08/input-tail-trace/run-bg5wgF',1),
 ('control-input','N08/input-tail-trace/run-t6uqci',1),
 ('candidate-repeat','N08/input-tail-trace/run-GFrq1C',1)]:
 p=bind(root/'artifacts/engine-functional'/folder/'result.json');g=read(p)
 assert g['status']=='PASS' and not g['skips'] and not g['changedInputs'] and not g['failures']
 assert len(g['cases'])==count and all(c['status']=='PASS' for c in g['cases'])
 verify(g['hashes']);verify(g['artifactHashes']);gates.append(dict(name=name,path=str(p),scope=g['scope'],cases=g['cases']))
work=gates[0]['cases'][0]['details'];assert work['snapshots']==137 and work['ticks']==136 and work['completeValuesEqual']
assert work['original']==work['current']==dict(adds=64904,freezes=32452)
assert work['beforeConsumeCalls']==228237 and work['afterConsumeCalls']==54952 and work['primitiveCallsRemoved']==173285 and work['weakRegistrationDelta']==0
assert gates[0]['cases'][2]['details']['rejected']==10 and gates[0]['cases'][4]['details']['eagerOrderPreserved']
windows=[]
for label,folder,expected,query in [('candidate','input-capture-page-prepared-QpGsWp/capture-bIwO2Q',113.424,166),('control','input-capture-page-prepared-7FiAAP/capture-bp0uLf',128.8259,154),('candidate-repeat','input-capture-page-prepared-QpGsWp/capture-KRYuqj',115.8384,175)]:
 p=bind(base/folder/'result.json');raw=read(p);parts=[]
 assert raw['status']=='PASS' and raw['retirement']==dict(checked=13,alive=[]) and raw['exit']==dict(code=0,signal=None)
 assert raw['webglContext']['desynchronized'] is False and raw['webglContext']['preserveDrawingBuffer'] is True
 assert raw['finalRuntime']['status']=='paused' and 'hostScheduleOverload' not in raw['finalRuntime']
 for name in ['input-latency-analysis','input-tail-stage-analysis','input-gpu-timing-analysis']:
  a=read(bind(p.parent/(name+'.json')));verify(a['hashes']);parts.append(a)
 latency,stages,gpu=parts
 assert latency['status']=='COLLECTION_VALIDATED' and latency['budget']=='FAIL' and len(latency['negativeControls'])==5
 assert abs(latency['upperBoundMs']['p95']-expected)<.001
 assert stages['status']=='ALL120_STAGES_VALIDATED' and len(stages['negativeControls'])==3 and len(gpu['negativeControls'])==10
 a=gpu['animation'];assert a['queries']['created']==a['queries']['deleted']==a['measured']==query and a['queries']['live']==0 and not a['pending']
 assert a['measuredWithoutCompletedFence']==([] if label=='control' else [query])
 windows.append(dict(label=label,raw=str(p),input=latency['upperBoundMs'],budget=latency['budget'],commits=latency['commits'],retirement=raw['retirement'],stages=stages['stages'],animation={k:v for k,v in a.items() if k!='pairs'}))
for p in base.glob('private-child*.log'):bind(p)
for folder in base.glob('private-child-check-*'):
 for p in folder.iterdir():
  if p.is_file():bind(p)
for name in ['freeze-private-child-dispatch.py','check-private-child-dispatch.mjs','record-private-child-dispatch.py']:bind(root/'scripts/engine-product'/name)
previous=bind(base/'private-own-traversal-progress-tz_97ybt/result.json');verify(read(previous)['hashes'])
out=pathlib.Path(tempfile.mkdtemp(prefix='private-child-progress-',dir=base))
report=dict(identity='n08-private-child-progress/1',status='NO_OP_PRIMITIVE_DISPATCH_REDUCTION_ADOPTED_INPUT_BUDGET_STILL_FAIL',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),previous=str(previous),contract=str(contract),production=candidate,preTrial=spec['sources'],gates=gates,workerWork=work,windows=windows,archivedSourceSubstitutions=substitutions,
 findings=['Private consume retains Object.values eager capture and original root/object/cycle/prototype/freeze/proof paths. Only skips child calls whose first branch returned the primitive/null/function unchanged and whose result wasunused. Generic bridgecopier unchanged; no newstate,cache,protocol,budget or rendering behavior.',
 'Actual136Worker ticks/137snapshots preserve full runtime/render/audio values and32452freezes/64904WeakSetregistrations. Separatelyinstrumentedmodules count228237before versus54952after consume entries,173285no-op calls removed. CPUtiming usesseparate uninstrumentedmodules; median5.66035/5.62210ms isessentiallyflat and P9528.5914/10.9938ms isdiagnostic, notstablelatencybenefit.',
 'Sixdifferentialcases include original sparse/named/shared/inherited/privateproof/genericdetachment and10failurecontrols, plusprivateeagergetterorder and14primitiveleaf kinds. Currentgeneric2cases, originalpublicationdelta1case andactualMessagePort5cases including450Tick comparison pass. Types andtargetedlint pass.',
 'Candidate120input P95113.4240msFAIL, adjacent byte-restored control128.8259msFAIL, samecandidatebuild repeated115.8384msFAIL. Repeat waspromptedbybaselinevariability; earlier104.9847mscontrolretained. Adopt onlythesemanticallyequivalentworkreduction, notclaim a stablecausallatencyreduction or100msqualification. Currentproduction hashmatchescandidate andpreparedQpGsWp.',
 'All3ordinarywindowsretain originalpixel/input/ledger/audio checks and13processretirement. GPUqueries166/154/175allmeasured/deleted; bothcandidate terminalfences remainunfinishedinscalartrace whilecontrolfullypaired. No terminalboundary fabricated. Fullnumeric/GLchecks,READusage,2prechecks andnormalcomposition unchanged.',
 'Previouslyreported historicalfrozen-accessor oracle failures remainpreserved; thischange keepscurrentgenericisolation andprivate eagercapture. No oldplan continuation or acceptance promotion.'
 ],next='Focus on remaining work inside the RAF draw-ready barrier: current renderer leaves shadow-caster construction, main visibility/order preparation and subsequent submissions after the barrier. Measure their current CPU contribution, then determine whether pure preparation can complete before RAF while keeping clear/default-framebuffer writes, main/composite/publication in RAF. Preserve originalsnapshot identity, resource/owner cancellation, allbudget/error/fence checks and no-flicker retained picture. This is not the previously rejected candidate replacement or overlapping main-fence experiment.',
 limitations=['N08-02 remains IMPLEMENTING/allthreeacceptanceNOT_RUN;100msinput/fullframe/fullprofile qualification incomplete.','Owner noflickerfeedback remains limited to observedtestwindow;N06listening andN08-01privilegedterminal deferralsunchanged.'],hashes=hashes)
result=out/'result.json';result.write_bytes((json.dumps(report,ensure_ascii=False,indent=2)+'\n').encode())
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance']) and not any('private-child-progress-' in e for e in task['evidence'])
shutil.copyfile(plan_path,out/'ENGINE-PLAN.before.json');task['evidence'].append(result.relative_to(root).as_posix())
task['implementation']['completed'].append('采用私有接收图primitive空递归削减，保留Object.values原捕获/读取顺序和全部对象/环/原型/冻结/证明路径，普通桥接不变。136真实Worker Tick/137快照完整值、32452冻结/64904注册相同，独立计数模块调用228237→54952，减少173285空调用；CPU用未加计数模块，中位数近似不变。6差分用例含访问器顺序/14类叶子，当前generic2、原delta1、真实端口5用例及450Tick、类型/定向lint通过。普通候选113.4240msFAIL、相邻恢复128.8259msFAIL、同构建重复115.8384msFAIL；旧104.9847ms对照保留，采用工作量削减但不声称稳定延迟收益。三轮13进程回收，166/154/175查询全测量删除，候选两轮末栅栏未完成边界保留。当前生产及普通准备构建QpGsWp哈希绑定，不推进性能资格。')
task['implementation']['remaining'][0]='继续解决普通输入超100ms：当前采用primitive空调用削减的普通构建QpGsWp两轮113.4240/115.8384msFAIL，相邻旧实现128.8259msFAIL及此前104.9847msFAIL保留。下一步测量draw-ready之后RAF内阴影caster构造、主视锥/排序准备的当前CPU占比，评估将纯准备移到RAF前，仍把清屏/默认帧缓冲写入/主画面合成发布留在RAF；原快照身份、资源/owner取消、完整旧画面、全部预算/错误/栅栏不变。不要混同已拒绝的候选替换或主栅栏重叠。维持READ/正常合成/完整数值和GL检查/2预检查；N06/N08-01暂缓不变。'
plan_path.write_bytes((json.dumps(plan,ensure_ascii=False,indent=2)+'\n').encode());print(json.dumps(dict(result=str(result),files=len(hashes),gates=len(gates))))
