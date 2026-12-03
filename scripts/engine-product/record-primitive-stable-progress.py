"""Record current CPU attribution, both stable-pool trials and exact restoration."""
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
contract=bind(root/'docs/development/contracts/N08-PRIMITIVE-STABLE-REUSE.json');spec=read(contract)
candidate_path=bind(base/'primitive-stable-candidate-y8enybvy/sources.json');candidate=read(candidate_path)
for row in spec['sources']+candidate:
 p=bind(row['snapshot']);assert sha(p)==row['sha256'];archives[row['sha256']]=p
for name in ['primitive-stable-before-loop.ts','primitive-stable-candidate-y8enybvy/check-primitive-stable-reuse.mjs']:
 p=bind(base/name);archives[sha(p)]=p
gates=[]
for name,folder,count in [('profile','current-input-renderer-profile/run-xUqZCk',1),('callback-gpu','primitive-stable-reuse/run-mb7B2K',1),('callback-window','primitive-stable-window/run-OfG1Xp',2),('loop-gpu','primitive-stable-reuse/run-Yj0TiD',1),('loop-window','primitive-stable-window/run-yBE3v1',2),('candidate-input','input-tail-trace/run-6oN5dz',1),('restored-input','input-tail-trace/run-kQ6GPE',1)]:
 p=bind(root/'artifacts/engine-functional/N08'/folder/'result.json');g=read(p)
 assert g['status']=='PASS' and not g['skips'] and not g['changedInputs'] and not g['failures']
 assert len(g['cases'])==count and all(c['status']=='PASS' for c in g['cases'])
 verify(g['hashes']);verify(g['artifactHashes']);gates.append(dict(name=name,path=str(p),scope=g['scope'],cases=g['cases']))
windows=[]
for label,folder,expected in [('profile','input-capture-page-prepared-7FiAAP/capture-axM3cI',110.6242),('candidate','input-capture-page-prepared-HRXxbn/capture-cY7YLP',120.9765),('restored','input-capture-page-prepared-7FiAAP/capture-OPqDZ1',113.5569)]:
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
 a=gpu['animation'];assert a['queries']['created']==a['queries']['deleted']==a['measured']+len(a['pending']) and a['queries']['live']==0
 assert a['measuredWithoutCompletedFence']==([174] if label=='restored' else [])
 assert [r['ordinal'] for r in a['pending']]==([167] if label=='candidate' else [])
 windows.append(dict(label=label,raw=str(p),input=latency['upperBoundMs'],budget=latency['budget'],commits=latency['commits'],retirement=raw['retirement'],stages=stages['stages'],animation={k:v for k,v in a.items() if k!='pairs'}))
 if label=='profile':
  cpu=read(bind(p.parent/'renderer-cpu-analysis.json'));verify(cpu['bindings'])
  assert cpu['samples']==10919 and abs(cpu['recordedDurationMs']-15409.321)<.01
micro=[]
for g in [gates[1],gates[3]]:
 d=g['cases'][0]['details'];assert len(d['branches'])==14 and len(d['allocationFailures'])==2 and d['ownedAfterTeardown']==0
 s=d['stableEvidence'];assert len(s['pairs'])==20 and s['records']==1024 and s['requestsPerBatch']==10
 for r in s['pairs']:
  assert [r['before'][k] for k in ['copies','queries','binds']]==[10,10,20]
  assert [r['current'][k] for k in ['copies','queries','binds']]==[0,0,0]
 micro.append(dict(variant=g['name'],evidence=s))
for g in [gates[2],gates[4]]:
 d=g['cases'][0]['details'];assert d['actualPngEqual'] and d['devicePngEqual'] and d['pointerEqual'] and d['ownedAfterClose']==0
 probe=d['asyncProbe'];assert probe['fences']==probe['deleted'] and probe['ownedSyncs']==probe['readbacksBeforeReady']==probe['blockingWaits']==0 and not probe['errors']
 before,game,scene=map(pathlib.Path,d['paths'])
 for i in range(3):assert sha(bind(before.parent/f'frame-{i}.png'))==sha(bind(game.parent/f'frame-{i}.png'))
for row in spec['sources']:assert sha(bind(row['path']))==row['sha256']
assert not (root/'scripts/engine-product/check-primitive-stable-reuse.mjs').exists()
for pattern in ['primitive-stable*.log','post-read-usage*.log']:
 for p in base.glob(pattern):bind(p)
for pattern in ['primitive-stable-check-*','primitive-stable-window-*']:
 for folder in base.glob(pattern):
  if folder.is_dir():
   for p in folder.iterdir():
    if p.is_file():bind(p)
for name in ['freeze-primitive-stable-reuse.py','check-primitive-stable-window.mjs','record-primitive-stable-progress.py']:bind(root/'scripts/engine-product'/name)
previous=bind(base/'instanced-output-usage-progress-hwv198vf/result.json');verify(read(previous)['hashes'])
out=pathlib.Path(tempfile.mkdtemp(prefix='primitive-stable-progress-',dir=base))
report=dict(identity='n08-primitive-stable-progress/1',status='STABLE_INSTANCE_TRIAL_NOT_ADOPTED_PRODUCTION_RESTORED',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),previous=str(previous),contract=str(contract),candidate=candidate,productionRestoredExactly=spec['sources'],gates=gates,windows=windows,microbenchmarks=micro,cpu=dict(samples=cpu['samples'],durationMs=cpu['recordedDurationMs'],owners=cpu['owners'],scope=cpu['limitation']),archivedSourceSubstitutions=substitutions,
 findings=['Current all120input CPUprofile10919samples/15.409321seconds,110.6242msFAIL,1553commits and13processretirement. Source-map exclusiveweights areobservations, not GPUtimes or causal latency fractions. Identified repeated buffer/array work in primitive-instance prepare; normalcomposition and production otherwiseunchanged.',
 'Frozen trial admits every input and all original64buffer/16MiB/GPUallowance budgets before exactorderedIDs+Object.isFloat32lane hit. Unchangedhit removes query/bind and copied rows; changedpath unchanged. Original14actualGPU branches+2allocationfailures pass, plus signedzero, caller mutation, tightenedallowance and absent-row release.',
 'First Float32Array.every version microbenchmark became slower: beforemedian1.95ms/current3.5ms per10x1024recordrequests. Preservedsource/evidence; directloop version before2.0/current2.1ms, P95both2.2ms. Both remove10copied arrays,10GLstatequeries and20binds perbatch. Work reduction doesnot prove CPU or input improvement.',
 'Bothactualwholewindow2case suites pass all3PNGframes, pointer/Scene/5200msidle/device and zeroownedGPUresources. Types and targetedlint passed forbothsourcevariants. Firstvariant preparedbuild was not usedforinputsampling aftermicroregression; sourceversion preserved.',
 'Loopcandidate120input P95120.9765msFAIL versusadjacent exactrestored113.5569msFAIL. Noend-to-endbenefit shown, so archivecandidateanddependenttestwrapper, restoreoneproductionfileexactly. Ordinary13processretirementpassedboth. Candidate167GPUqueriesdeleted with166measured+onependingordinal167; restored174measured/deleted but lastfence notcompletedinscalartrace. Bothterminalboundaries remainexplicit, notfabricatedcomplete.',
 'Alloriginalbudgets/quality/fullnumericreadback/GLchecks/2prechecks/READusage/normalcompositor preserved. No newproductionoptimization adopted bythisturn.'
 ],next='Use current source-mapped receive/ownership costs to test private MessagePort graph adoption allocations. Its consume traversal currently materializes Object.values for every newly owned node; investigate equivalent allocation-free own-enumerable traversal only under existing structured-clone ownership contract, preserving deep freeze, cycles, prototypes, proof, generic-copy isolation and all budgets. Validate actual ordinary publication/lifecycle and input before adoption. Do not retry stable-pool, DRAW or preparation-overlap changes without new causal evidence.',
 limitations=['N08-02 remains IMPLEMENTING/allthreeacceptanceNOT_RUN;100msinput andwholeframe/fullprofile qualification incomplete.','Owner reports noflicker in testedwindow;N06listening andN08-01privilegedheapterminal deferralsunchanged.'],hashes=hashes)
result=out/'result.json';result.write_bytes((json.dumps(report,ensure_ascii=False,indent=2)+'\n').encode())
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance']) and not any('primitive-stable-progress-' in e for e in task['evidence'])
shutil.copyfile(plan_path,out/'ENGINE-PLAN.before.json');task['evidence'].append(result.relative_to(root).as_posix())
task['implementation']['completed'].append('完成当前120输入CPU采样10919点/15.409秒，诊断P95 110.6242msFAIL。试验静态实例数据完全不变时复用已校验私有记录，保留原14GPU分支/2分配失败及所有预算，新增有符号零/调用方修改/收紧预算/缺席回收检查。首every版本微基准1.95→3.5ms变慢，改直接循环后2.0→2.1ms，工作量减少但无CPU收益；两版真实整窗三帧PNG/点击/Scene/空闲/设备/回收通过。普通候选P95 120.9765msFAIL、相邻恢复113.5569msFAIL，无端到端收益，已归档候选并逐字节恢复。候选末查询167未测量、恢复末查询174已测量但栅栏轨迹未完成均保留，两轮13进程回收，类型/定向lint通过，不推进资格。')
task['implementation']['remaining'][0]='继续解决普通输入超100ms：最新恢复113.5569msFAIL，候选静态实例复用120.9765msFAIL已撤回；旧105.2864/108.4872msFAIL保留。当前CPU源码映射提示私有MessagePort图接收/所有权遍历开销，下一步验证新节点Object.values临时数组能否在既有structured-clone契约内消除；深冻结/环/原型/私有证明/普通桥接隔离和真实发布生命周期必须保留，并以普通输入相邻对照决定采用。保持READ/正常合成/完整数值和GL检查/2预检查/原预算；不重复已拒绝实例复用、DRAW或准备重叠。N06/N08-01暂缓不变。'
plan_path.write_bytes((json.dumps(plan,ensure_ascii=False,indent=2)+'\n').encode());print(json.dumps(dict(result=str(result),files=len(hashes),gates=len(gates))))
