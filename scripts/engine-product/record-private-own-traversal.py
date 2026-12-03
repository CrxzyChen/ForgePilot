"""Bind the rejected private traversal trial and preserve historical oracle failures."""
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
contract=bind(root/'docs/development/contracts/N08-PRIVATE-OWN-TRAVERSAL.json');spec=read(contract)
candidate_path=bind(base/'private-own-traversal-candidate-9qj9f_ma/sources.json');candidate=read(candidate_path)
for row in spec['sources']+candidate:
 p=bind(row['snapshot']);assert sha(p)==row['sha256'];archives[row['sha256']]=p
p=bind(base/'private-own-traversal-candidate-9qj9f_ma/check-private-own-traversal.mjs');archives[sha(p)]=p
gates=[]
for name,folder,status,count in [
 ('worker-differential','N08/private-own-traversal/run-9KG7qJ','PASS',5),
 ('original-immutable','R15/studio-immutable-transport/run-zj0Zhr','PASS',2),
 ('historical-generic-candidate','R15/studio-immutable-traversal/run-bu0HIm','FAIL',2),
 ('original-delta','R15/studio-render-publication-delta/run-Aoccyk','PASS',1),
 ('actual-port','N08/render-port-fields/run-a4tfFd','PASS',5),
 ('historical-generic-frozen-before','N08/private-own-generic-historical-before/run-5jj6mx','FAIL',2),
 ('current-generic-differential','N08/private-own-generic-current-baseline/run-hUn5P4','PASS',2),
 ('candidate-input','N08/input-tail-trace/run-Pip0MT','PASS',1),
 ('restored-input','N08/input-tail-trace/run-1j6yeF','PASS',1)]:
 p=bind(root/'artifacts/engine-functional'/folder/'result.json');g=read(p)
 assert g['status']==status and not g['skips'] and not g['changedInputs'] and len(g['cases'])==count
 if status=='PASS':assert not g['failures'] and all(c['status']=='PASS' for c in g['cases'])
 else:
  assert len(g['failures'])==1 and g['cases'][0]['status']=='PASS' and g['cases'][1]['status']=='FAIL'
  assert g['cases'][1]['id']=='original-getter-entry-capture-order-parent-freeze-and-cycle-nonplain-errors' and 'false !== true' in g['cases'][1]['error']
 verify(g['hashes']);verify(g['artifactHashes']);gates.append(dict(name=name,path=str(p),status=status,scope=g['scope'],cases=g['cases']))
work=gates[0]['cases'][0]['details'];assert work['snapshots']==137 and work['ticks']==136 and work['completeValuesEqual']
assert work['original']==work['current']==dict(adds=64904,freezes=32452) and work['explicitValueArraysRemoved']==32452 and work['weakRegistrationDelta']==0
assert gates[0]['cases'][2]['details']['rejected']==10
windows=[]
for label,folder,expected,query in [('candidate','input-capture-page-prepared-DbogAg/capture-oKDJN9',150.1736,147),('restored','input-capture-page-prepared-7FiAAP/capture-NcFFME',104.9847,160)]:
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
 assert a['measuredWithoutCompletedFence']==[query]
 windows.append(dict(label=label,raw=str(p),input=latency['upperBoundMs'],budget=latency['budget'],commits=latency['commits'],retirement=raw['retirement'],stages=stages['stages'],animation={k:v for k,v in a.items() if k!='pairs'}))
for row in spec['sources']:assert sha(bind(row['path']))==row['sha256']
assert not (root/'scripts/engine-product/check-private-own-traversal.mjs').exists()
for p in base.glob('private-own-traversal*.log'):bind(p)
for pattern in ['private-own-traversal-check-*','private-own-generic-historical-before-*','private-own-generic-current-baseline-*']:
 for folder in base.glob(pattern):
  if folder.is_dir():
   for p in folder.iterdir():
    if p.is_file():bind(p)
for name in ['freeze-private-own-traversal.py','check-private-own-generic.mjs','record-private-own-traversal.py']:bind(root/'scripts/engine-product'/name)
previous=bind(base/'primitive-stable-progress-yzzphy_f/result.json');verify(read(previous)['hashes'])
out=pathlib.Path(tempfile.mkdtemp(prefix='private-own-traversal-progress-',dir=base))
report=dict(identity='n08-private-own-traversal-progress/1',status='FOR_IN_TRAVERSAL_NOT_ADOPTED_EXACT_OBJECT_VALUES_BASELINE_RESTORED',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),previous=str(previous),contract=str(contract),candidate=candidate,productionRestoredExactly=spec['sources'],gates=gates,workerWork=work,windows=windows,archivedSourceSubstitutions=substitutions,
 findings=['Only private structured-clone owner changed Object.values enumeration to for-in plus own-key admission; generic copier, graph guards/freeze/proof, scheduling, rendering and allbudgets unchanged. Actual136Worker ticks/137snapshots retaincomplete runtime/render/audio values,32452freezes/64904WeakSetregistrations while eliminating32452explicitvaluesarrays.',
 'All5 differentialcases pass including sparse/named/shared/inherited/hidden/symbol keys,cross-owner proof,10cycle/prototype/freezefailure/recovery controls andgeneric mutableisolation. Freshactualgraph microbenchmark beforemedian6.08825ms/current7.46570ms; P9531.3044/10.7189ms. Divergenttimings arediagnostic, notproof ofspeedup orheapqualification.',
 'Originalimmutable2cases,originaldelta1case andactualMessagePort5cases including450Tick fullvaluecomparison pass; currentbaselinegeneric2casespass. The unchanged historical generic traversal oracle fails its frozen-accessor identityassertion onbothcandidate andexactpretrialsource. BothFAILs retained, samecase/false!==true; oldoracle expected identitysharing thatcurrentgenericaccessorisolation intentionallydoesnotprovide. No originalassertionedited or failureconvertedtoPASS.',
 'Candidateordinary120inputP95150.1736msFAIL versusadjacent restored104.9847msFAIL. Alloriginalpixel/ledger/audio checks and13processretirement pass. Noend-to-endbenefit; archivecandidateanddependentcheck, restoreoneproductionfilebyte-exact. Types/targetedlint passed.',
 'Candidate147andrestored160 GPUqueries allmeasured/deleted; finalqueryofeach lackscompletedfenceatrawscalarcutoff and remains explicit. No fullpaired-lifecycleclaim for thoseboundaries. Normalcomposition,READbufferhint,fullnumeric/GLchecks and2prechecks unchanged.'
 ],next='Keep Object.values eager enumeration. Investigate avoiding consume calls for primitive children, whose existing first branch immediately returns. Preserve original property capture/order and every object/cycle/prototype/freeze/proof step, using actual Worker differential and separate instrumented call counts plus uninstrumented CPU/ordinaryinput evidence. Do not retry for-in/own-key traversal or inferbenefit fromallocation counts alone.',
 limitations=['N08-02 remains IMPLEMENTING/allthreeacceptanceNOT_RUN;100msinput/fullframe/fullprofile qualification incomplete.','Owner noflickerfeedback remains applicable to observedtestwindow;N06listening andN08-01privilegedterminal deferralsunchanged.'],hashes=hashes)
result=out/'result.json';result.write_bytes((json.dumps(report,ensure_ascii=False,indent=2)+'\n').encode())
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance']) and not any('private-own-traversal-progress-' in e for e in task['evidence'])
shutil.copyfile(plan_path,out/'ENGINE-PLAN.before.json');task['evidence'].append(result.relative_to(root).as_posix())
task['implementation']['completed'].append('完成私有MessagePort图for-in/own-key遍历试验：136真实Worker Tick/137快照完整值相同，32452次冻结与64904次证明注册不变，移除32452临时值数组；5差分用例和450Tick真实端口对照通过。微基准中位数6.09→7.47ms变慢，尾部波动不作收益证明。历史generic遍历断言在候选及改动前源码均因冻结访问器身份期望失败，保留两份FAIL；对当前精确基线的访问器顺序/隔离/错误恢复2用例通过，未修改原断言。普通输入候选P95 150.1736msFAIL，对照104.9847msFAIL，已归档并逐字节恢复Object.values实现。两轮13进程回收，147/160查询测量并删除但各末栅栏轨迹未完成边界保留；类型/定向lint通过，不推进资格。')
task['implementation']['remaining'][0]='继续解决普通输入超100ms：最新恢复104.9847msFAIL，私有for-in候选150.1736msFAIL已撤回，旧失败基线保留。下一步保留Object.values原属性捕获/读取顺序，验证省掉primitive子节点立即返回的consume调用；对象/环/原型/冻结/证明步骤全部保持，用实际Worker差分、独立调用计数、未加计数的CPU和普通相邻输入决定采用。保留当前generic访问器隔离及历史oracle两份FAIL，不恢复旧身份共享。维持READ/正常合成/完整数值和GL检查/2预检查/原预算；N06/N08-01暂缓不变。'
plan_path.write_bytes((json.dumps(plan,ensure_ascii=False,indent=2)+'\n').encode());print(json.dumps(dict(result=str(result),files=len(hashes),gates=len(gates))))
