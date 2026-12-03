"""Record the complete Worker trial and its ordinary-entry rejection; preserve failures."""
import datetime,hashlib,json,pathlib,re,shutil,tempfile
root=pathlib.Path.cwd();base=root/'artifacts/engine-product/N08';hashes={};archives={};substitutions=[]
read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
def sha(p):
 with open(p,'rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def bind(p):
 p=pathlib.Path(p).resolve();hashes[str(p)]=sha(p);return p
contract=bind(root/'docs/development/contracts/N08-SELECTED-VALIDATION-WORKER.json');spec=read(contract)
candidate=bind(base/'validation-worker-candidate-8jq3zmn8/sources.json');candidate_sources=read(candidate)
for r in spec['sources']+candidate_sources:
 p=bind(r['snapshot']);assert sha(p)==r['sha256'];archives[sha(p)]=p
for name in ['check-selected-validation-worker-before-module-diagnostics.mjs','check-selected-validation-worker-before-js-bundle.mjs','check-selected-validation-worker-pool-before-template-fix.mjs','check-selected-validation-worker-pool-before-late-chunk.mjs']:
 p=bind(base/name);archives[sha(p)]=p
def verify(mapping):
 for p,expected in mapping.items():
  if pathlib.Path(p).is_file() and sha(p)==expected:bind(p)
  else:
   assert expected in archives,(p,expected)
   q=archives[expected];row=dict(source=p,expectedSha256=expected,snapshot=str(q))
   if row not in substitutions:substitutions.append(row)
gates=[]
for name,status in [('selected-validation-worker','FAIL'),('selected-validation-worker-diagnostic','FAIL'),('selected-validation-worker-js','PASS'),('selected-validation-worker-pool-2','PASS'),('selected-validation-worker-pool-late-chunk','PASS'),('selected-validation-worker-window','PASS'),('selected-validation-worker-generic-pool','PASS'),('selected-validation-worker-input-capture','PASS'),('selected-validation-worker-control-capture','PASS')]:
 log=bind(base/(name+'.log'));matches=re.findall(r'D:\\game-creator\\artifacts\\engine-functional\\[^\r\n;]+\\run-[A-Za-z0-9]+',log.read_text(encoding='utf8'));assert len(matches)==1,(name,matches)
 p=bind(pathlib.Path(matches[0])/'result.json');g=read(p);assert g['status']==status and not g['skips'] and not g['changedInputs']
 assert all(c['status']==status for c in g['cases']) and bool(g['failures'])==(status=='FAIL')
 verify(g['hashes']);verify(g['artifactHashes']);gates.append(dict(name=name,path=str(p),status=status,scope=g['scope'],cases=g['cases']))
windows=[]
for label,folder in [('worker','input-capture-page-prepared-yTgvcS/capture-cQCAvI'),('restored-control','input-capture-page-prepared-qgHSiK/capture-ROi6cC')]:
 p=bind(base/folder/'result.json');raw=read(p);analyses=[read(bind(p.parent/name)) for name in ['input-latency-analysis.json','input-tail-stage-analysis.json','input-gpu-timing-analysis.json']]
 latency,stage,timing=analyses
 assert raw['status']=='PASS' and raw['retirement']==dict(checked=13,alive=[]) and raw['webglContext']['desynchronized'] is False and raw['finalRuntime']['status']=='paused' and 'hostScheduleOverload' not in raw['finalRuntime']
 assert latency['status']=='COLLECTION_VALIDATED' and latency['budget']=='FAIL' and latency['upperBoundMs']['samples']==120 and len(latency['negativeControls'])==5
 assert stage['status']=='ALL120_STAGES_VALIDATED' and len(stage['negativeControls'])==3
 assert timing['status']=='MEASURED_NOT_QUALIFIED' and len(timing['negativeControls'])==10
 for r in analyses:verify(r['hashes'])
 a=timing['animation'];assert a['queries']['created']==a['queries']['deleted'] and a['queries']['live']==0 and not a['measuredWithoutCompletedFence']
 assert a['measured']+len(a['pending'])==a['queries']['created'];assert raw['coldReadiness'][-1]['retry'] is False
 windows.append(dict(label=label,raw=str(p),input=latency['upperBoundMs'],budget=latency['budget'],commits=latency['commits'],stages=stage['stages'],animation={k:v for k,v in a.items() if k!='pairs'},initialReadiness=raw['renderReadiness'],resolvedReadiness=raw['coldReadiness'][-1]))
assert abs(windows[0]['input']['p95']-109.6389)<1e-5 and abs(windows[1]['input']['p95']-107.06)<1e-5
client=next(g for g in gates if g['name']=='selected-validation-worker-js')['cases'][0]['details'];assert client['caseCount']==19 and client['exactAllBytes'] and client['exactSignedZero'] and client['allFakeRetired']
pool=next(g for g in gates if g['name']=='selected-validation-worker-pool-late-chunk')['cases'][0]['details'];assert len(pool['cases'])==10 and pool['workerCases']==['cancel','stale','device','dispose','late-second-chunk-numeric-fault'] and pool['actualFieldsCompared']==3145728 and pool['multichunkFieldsCompared']==6291456
assert pool['ownedAfterClose']==0 and all(r['validationWorkers']==0 and r['validationPendingBytes']==0 for r in pool['workerReports'])
window=next(g for g in gates if g['name']=='selected-validation-worker-window')['cases'][0]['details'];assert window['actualPngEqual'] and window['devicePngEqual'] and window['ownedAfterClose']==0 and window['sceneRegions']==[672,672,672]
# The Vite worker is an emitted module asset; bind its source map to the actual trial source.
maps=list((base/'studio-engine-profile-prepared-oJUUKw/app/dist/electron/renderer/assets').glob('selected-skin-validation.worker-*.js.map'));assert len(maps)==1
mapped=read(bind(maps[0]));worker_source=next(r for r in candidate_sources if r['path'].endswith('selected-skin-validation.worker.ts'))
assert any(pathlib.Path(worker_source['snapshot']).read_text(encoding='utf8')==s for s in mapped['sourcesContent'])
for p in base.glob('selected-validation-worker*.log'):bind(p)
bind(__file__)
previous=bind(base/'validation-phases-worker-progress-q3mkwd5m/result.json');production=[]
for r in spec['sources']:assert sha(bind(r['path']))==r['sha256'];production.append(r)
for r in candidate_sources:
 if 'selected-skin-validation' in pathlib.Path(r['path']).name:assert not pathlib.Path(r['path']).exists()
out=pathlib.Path(tempfile.mkdtemp(prefix='selected-validation-worker-progress-',dir=base))
report=dict(identity='n08-selected-validation-worker-progress/1',status='WORKER_INTEGRATION_VALIDATED_BUT_NOT_ADOPTED_INPUT_NO_IMPROVEMENT',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),previous=str(previous),contract=str(contract),candidateSources=candidate_sources,productionRestoredExactly=production,archivedSourceSubstitutions=substitutions,gates=gates,windows=windows,client=client,pool=pool,window=window,findings=[
 'Implemented an actual ordinary selected async numeric Worker trial. The unchanged kernel validates the whole transferred scratch, with GPU-ready/CPU-pending/all-chunks-validated ownership, one Worker and one job per context, original submission deadline, full GL checks, 256-output admission and unchanged 256MiB GPU/64MiB CPU/16MiB scratch+palette budgets. Descriptor reservation charged inside CPU cap. Generic synchronous APIs unchanged. Worker physical VM heap was not qualified.',
 'Module Worker checks pass 19 groups: actual3MiB/128segment exact signed-zero bounds and fullbyteSHA256,4warm transfers,5original numeric errors, malformed replies, cancellation/oldgeneration/newgeneration, error/messageerror/deadline/disposal/duplicate/startup/admission. Allworkersretired. Actual pool retains all10originalGPU assertions,3145728fields,6291456multichunkfields,256outputs1535corners splitinsiderow, fiveadditional CPU-pending/later-chunk cases. No earlier chunk publishes when lastchunk numeric validation fails.',
 'Ordinary EngineViewport wholemain/shadow PNGs match frozencontrol, Scene672picking preserved, pointerunchanged,5200msidle andactualdevice loss/restore pass. Every emitted Worker explicitly terminates on unmount/devicegeneration; everyGPU object retires. Originalgeneric synchronous/async pool gate passed. This is lifecycle/correctness evidence, not delivery or latency qualification.',
 'Firsttwo minimal Electron Worker test gates failed before validation because esbuild left a .ts worker URL with a non-JavaScript MIME type under file://. Preserved both failures and exact diagnostic versions; fixture now emits.js and rewrites only its bundle URL to match production Vite behavior. Actual Vite emitted.js Worker and source map were independently bound in ordinarycapture. One adapter syntax failure also retained; no assertion weakened.',
 'Ordinary120input workerP95109.6389ms vs freshbyte-exactrestoredcontrol107.06ms; bothFAIL100ms. Worker median68.63865ms vscontrol71.99995ms. One sequential pair does not establish statistical regression or universal slowdown, but supplies no P95 benefit and no budget pass. Completion callback median1.7/P952.1ms vscontrol3.9/4.5ms is a shorter interval after CPU validation moved outside it, not proof totalwork decreased. Worker140GPUqueries allmeasured/retired; control163retired,162measured andonePENDING retained. No clock-domain subtraction or adding quantiles.',
 'Conservative decision: do not adopt extra Worker infrastructure without ordinarytail improvement. Candidate implementation, tests and fixtures archived exactly; allpre-existing productionandfixturefiles restoredbyte-exact, allsixnewexperimental source/testfiles removed fromactivepaths. Currentnormalcompositing and2prechecks preserved. Latestcurrentpath input107.06ms remainsFAIL; no newroadmapacceptance.'
],next='Use the restored ordinary same-renderer trace to attribute candidate age and publication wait: match input-applied Tick, pending candidate start/completion Tick, stale/overlap decisions, prepare vs RAF callbacks and final composed draw. Identify which waits consume the measured frame-to-draw tail before another implementation. Preserve bounded two prechecks, ordered authoritative ticks, complete-frame retention and all existing validation; do not repeat the archived numeric-Worker or prior rejected variants without new causal evidence.',limitations=['N08-02 remains IMPLEMENTING; allthreeacceptance entries NOT_RUN. 107.06ms exceeds100ms. No fullperformance orphysicalscanout qualification.','N06actualaudio listening deferred; administratorheapterminal notprovided. No install/package/publication or userclientreplacement.'],hashes=hashes)
result=out/'result.json';result.write_bytes((json.dumps(report,ensure_ascii=False,indent=2)+'\n').encode())
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02');assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance']) and not any('selected-validation-worker-progress-' in p for p in task['evidence'])
shutil.copyfile(plan_path,out/'ENGINE-PLAN.before.json');task['evidence'].append(result.relative_to(root).as_posix())
task['implementation']['completed'].append('完成普通 selected 异步数值 Worker 试点与生命周期验证：真实模块3MiB/128段、全字节与负零精确对照、5原始数值错误及19组客户端故障/回收；原10组GPU断言和256输出跨块/块内切分、CPU等待取消/过期/设备/销毁及末块错误不提前发布通过。整窗主画面/阴影PNG、Scene672拾取、5200ms闲置、实际设备恢复及Worker/GPU卸载归零通过。保留2次测试资源MIME加载失败及适配器语法失败，修复测试后未放宽断言。普通120输入Worker P95 109.6389ms，对照原路径107.06ms，均FAIL100ms；未显示尾延迟收益，已归档完整实现/测试并精确恢复生产，不保留无收益线程复杂度。')
task['implementation']['remaining'][0]='继续解决普通输入107.06ms超100ms。数值Worker试点虽完整通过正确性/生命周期，但普通P95 109.6389ms没有对照107.06ms收益，已撤回；不要无新证据重复。先用现有同渲染器轨迹匹配输入应用Tick、待发布候选开始/完成Tick、重叠/过期判断、预处理与RAF及最终绘制，定位frame-to-draw尾部实际等待归属后再改代码。保持2次预检查、完整旧画面、权威Tick有序、全部数值/GL校验和正常无闪烁合成；设备暂缓不变。'
plan_path.write_bytes((json.dumps(plan,ensure_ascii=False,indent=2)+'\n').encode());print(json.dumps(dict(result=str(result),files=len(hashes),gates=len(gates),sources=len(production))))
