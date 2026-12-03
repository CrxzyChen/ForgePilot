"""Bind the rejected output-usage trial and restored adjacent ordinary control."""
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
contract=bind(root/'docs/development/contracts/N08-INSTANCED-OUTPUT-USAGE.json');spec=read(contract)
candidate_path=bind(base/'instanced-output-usage-candidate-ivaviz2t/sources.json');candidate=read(candidate_path)
for row in spec['sources']+candidate:
 p=bind(row['snapshot']);assert sha(p)==row['sha256'];archives[row['sha256']]=p
old_check=bind(base/'check-instanced-output-usage-before-middle-frame.mjs');archives[sha(old_check)]=old_check
gates=[]
for name,folder,status,count in [('initial-missing-middle-png','instanced-output-usage/run-3uQyYl','FAIL',2),('complete-gpu','instanced-output-usage/run-GslJUG','PASS',2),('candidate-input','input-tail-trace/run-ZZ7ZC6','PASS',1),('restored-input','input-tail-trace/run-81q6C6','PASS',1)]:
 p=bind(root/'artifacts/engine-functional/N08'/folder/'result.json');g=read(p)
 assert g['status']==status and not g['skips'] and not g['changedInputs'] and len(g['cases'])==count
 assert bool(g['failures'])==(status=='FAIL')
 if status=='PASS':assert all(c['status']=='PASS' for c in g['cases'])
 else:assert len(g['failures'])==1 and 'ENOENT' in g['failures'][0]['error'] and 'frame-1.png' in g['failures'][0]['error']
 verify(g['hashes']);verify(g['artifactHashes']);gates.append(dict(name=name,path=str(p),status=status,cases=g['cases']))
windows=[]
for label,folder,expected in [('DYNAMIC_DRAW','input-capture-page-prepared-xaYAKb/capture-2nYWiO',120.8919),('restored-DYNAMIC_READ','input-capture-page-prepared-7FiAAP/capture-5VFYno',108.4872)]:
 p=bind(base/folder/'result.json');r=read(p);parts=[]
 assert r['status']=='PASS' and r['retirement']==dict(checked=13,alive=[]) and r['exit']==dict(code=0,signal=None)
 assert r['webglContext']['desynchronized'] is False and r['webglContext']['preserveDrawingBuffer'] is True
 assert r['finalRuntime']['status']=='paused' and 'hostScheduleOverload' not in r['finalRuntime']
 for name in ['input-latency-analysis','input-tail-stage-analysis','input-gpu-timing-analysis']:
  a=read(bind(p.parent/(name+'.json')));verify(a['hashes']);parts.append(a)
 latency,stages,gpu=parts
 assert latency['status']=='COLLECTION_VALIDATED' and latency['budget']=='FAIL' and len(latency['negativeControls'])==5
 assert abs(latency['upperBoundMs']['p95']-expected)<.001
 assert stages['status']=='ALL120_STAGES_VALIDATED' and len(stages['negativeControls'])==3 and len(gpu['negativeControls'])==10
 a=gpu['animation'];assert a['queries']['created']==a['queries']['deleted']==a['measured'] and a['queries']['live']==0
 assert not a['pending'] and not a['measuredWithoutCompletedFence']
 windows.append(dict(label=label,raw=str(p),input=latency['upperBoundMs'],budget=latency['budget'],commits=latency['commits'],retirement=r['retirement'],stages=stages['stages'],animation={k:v for k,v in a.items() if k!='pairs'}))
gpu_case=gates[1]['cases'][0]['details']
assert gpu_case['actualPngEqual'] and gpu_case['devicePngEqual'] and gpu_case['pointerEqual'] and gpu_case['ownedAfterClose']==0
probe=gpu_case['asyncProbe'];assert probe['fences']==probe['deleted'] and probe['ownedSyncs']==probe['readbacksBeforeReady']==probe['blockingWaits']==0 and not probe['errors']
before,game,scene=map(pathlib.Path,gpu_case['paths'])
for i in range(3):assert sha(bind(before.parent/f'frame-{i}.png'))==sha(bind(game.parent/f'frame-{i}.png'))
for row in spec['sources']:assert sha(bind(row['path']))==row['sha256']
for p in base.glob('instanced-output-usage*.log'):bind(p)
for folder in base.glob('instanced-output-usage-check-*'):
 for p in folder.iterdir():
  if p.is_file():bind(p)
for name in ['freeze-instanced-output-usage.py','check-instanced-output-usage.mjs','record-instanced-output-usage.py']:bind(root/'scripts/engine-product'/name)
previous=bind(base/'gpu-service-progress-wahpi9bb/result.json');verify(read(previous)['hashes'])
out=pathlib.Path(tempfile.mkdtemp(prefix='instanced-output-usage-progress-',dir=base))
report=dict(identity='n08-instanced-output-usage-progress/1',status='DRAW_USAGE_REJECTED_EXACT_READ_BASELINE_RESTORED',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),previous=str(previous),contract=str(contract),candidate=candidate,productionRestoredExactly=spec['sources'],ownerFeedback=spec['ownerFeedback'],gates=gates,windows=windows,actualGpuWindow=gpu_case,archivedSourceSubstitutions=substitutions,
 findings=['Changed only contiguous arena allocation usage READ to DRAW after instancing; full3MiB output and numeric checks, allGL errors, GPUfences, quality,2prechecks and normalcomposition unchanged. READ source mechanism alone was not sufficient evidence to adopt DRAW.',
 'Actual GPU/window2cases passed with all3PNG frames equal, pointer/Scene/5200msidle/device recovery and zeroownedresources. Initial added middleframe assertion failed because fixture did not emit frame1PNG; preserved FAIL and exact oldcheck, then extended collection to all3PNGs without reducing any assertion.',
 '120inputs: DRAW P95120.8919msFAIL versus adjacent restoredREAD108.4872msFAIL. DRAW validationcallback P9510.6ms versusREAD4.9ms; firstobservedvalidation P9525.8ms versusREAD30.3ms; shorterfencebound didnotimproveoverallinput. AnimationGPU P951.193984ms versus1.183744ms. No end-to-endbenefit; candidate archived and oneproductionfile byte-exactrestored.',
 '177candidate and160control GPUqueries allmeasured/paired/deleted; bothwindows13ownedprocessesretired. Types andtargetedlint passed. Restoredcontrol reused existing build onlyafterallsource/artifact/project hashes matched; source/fixture/observeridentitybound byoriginalgate.',
 'Owner explicitly reports noflicker; recorded as this observedwindow confirmation, not universaldevice qualification. No productionchange adopted bythistrial.'],
 next='Keep READ and normalcomposition. Attribute the remaining slow input samples to host dispatch/publication, renderer CPU work and actualcompositor observation using paired current evidence before another production change. Do not retry DRAW, rejected preparationoverlap, unconditionalflush or removedvalidation without new causal evidence.',
 limitations=['N08-02 remains IMPLEMENTING and allthreeacceptanceNOT_RUN;100msinput/fullframe/defaultprofile/physicalscanout qualification incomplete.','N06 listening remains owner-deferred;N08-01adminheap requires the promised privilegedterminal.'],hashes=hashes)
result=out/'result.json';result.write_bytes((json.dumps(report,ensure_ascii=False,indent=2)+'\n').encode())
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance']) and not any('instanced-output-usage-progress-' in e for e in task['evidence'])
shutil.copyfile(plan_path,out/'ENGINE-PLAN.before.json');task['evidence'].append(result.relative_to(root).as_posix())
task['implementation']['completed'].append('负责人反馈本轮没有整窗闪烁，保留正常合成。完成实例合批后输出arena用途READ/DRAW窄对照：仅一处用途提示，完整3MiB回读/数值/错误/栅栏/2预检查不变。实际GPU两用例通过，三帧PNG、点击、Scene、5200ms空闲、设备恢复和资源回收一致；初次漏采中间PNG的测试失败原样保留并补采。DRAW输入P95 120.8919msFAIL，相邻恢复READ 108.4872msFAIL；回读校验P95 10.6ms对4.9ms，177/160查询全部测量并回收，两轮13进程退出。无端到端收益，已归档候选并逐字节恢复生产文件；类型/定向lint通过，不推进性能资格。')
task['implementation']['remaining'][0]='继续解决普通输入超过100ms：最新相邻恢复READ108.4872msFAIL，历史105.2864msFAIL保留。DRAW用途试验120.8919msFAIL且回读校验变慢，已撤回；不能仅凭更短栅栏等待宣称收益。保持正常合成及负责人本轮无闪烁反馈，按当前尾部样本关联宿主提交、renderer CPU和实际合成观察，再选择有因果证据的新改动；不重复已拒绝DRAW/准备重叠/无条件flush，不削弱校验/预算/质量/2预检查。N06听音及N08-01权限暂缓不变。'
plan_path.write_bytes((json.dumps(plan,ensure_ascii=False,indent=2)+'\n').encode());print(json.dumps(dict(result=str(result),files=len(hashes),gates=len(gates))))
