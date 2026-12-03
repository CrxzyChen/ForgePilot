"""Bind current callback costs and Worker feasibility without claiming production delivery."""
import datetime,hashlib,json,pathlib,re,shutil,tempfile
root=pathlib.Path.cwd();base=root/'artifacts/engine-product/N08';hashes={};archives={};substitutions=[]
read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
def sha(p):
 with open(p,'rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def bind(p):
 p=pathlib.Path(p).resolve();hashes[str(p)]=sha(p);return p
for name in ['prepare-selected-validation-before-composed-hooks.mjs','capture-selected-validation-before-gpu-presence-assert.mjs','check-validation-worker-before-full-byte-check.mjs','check-validation-worker-before-exact-bound-compare.mjs']:
 p=bind(base/name);archives[sha(p)]=p
def verify(mapping):
 for p,expected in mapping.items():
  if pathlib.Path(p).is_file() and sha(p)==expected:bind(p)
  else:
   assert expected in archives,(p,expected)
   q=archives[expected];assert sha(q)==expected
   row=dict(source=p,expectedSha256=expected,snapshot=str(q))
   if row not in substitutions:substitutions.append(row)
contracts=[bind(root/'docs/development/contracts'/name) for name in ['N08-SELECTED-VALIDATION-PHASES.json','N08-VALIDATION-WORKER-FEASIBILITY.json']]
contract=read(contracts[0]);gates=[]
for name in ['selected-validation-input','selected-validation-input-composed','validation-worker-feasibility','validation-worker-feasibility-full-bytes','validation-worker-feasibility-exact']:
 log=bind(base/(name+'.log'));matches=re.findall(r'D:\\game-creator\\artifacts\\engine-functional\\[^\r\n;]+\\run-[A-Za-z0-9]+',log.read_text(encoding='utf8'));assert len(matches)==1,(name,matches)
 path=bind(pathlib.Path(matches[0])/'result.json');g=read(path);assert g['status']=='PASS' and not g['skips'] and not g['changedInputs'] and not g['failures'] and all(c['status']=='PASS' for c in g['cases'])
 verify(g['hashes']);verify(g['artifactHashes']);gates.append(dict(name=name,path=str(path),scope=g['scope'],cases=g['cases']))
windows=[]
for label,folder,gpu_present in [('initial-observer-missing-original-gpu-timers','input-capture-page-prepared-4cM5dQ/capture-2lCko5',False),('composed-observer','input-capture-page-prepared-XzFSRC/capture-VANbrR',True)]:
 path=bind(base/folder/'result.json');raw=read(path);latency=read(bind(path.parent/'input-latency-analysis.json'));stage=read(bind(path.parent/'input-tail-stage-analysis.json'))
 assert raw['status']=='PASS' and raw['retirement']==dict(checked=13,alive=[]) and raw['webglContext']['desynchronized'] is False and raw['finalRuntime']['status']=='paused' and 'hostScheduleOverload' not in raw['finalRuntime']
 assert latency['status']=='COLLECTION_VALIDATED' and latency['budget']=='FAIL' and latency['upperBoundMs']['samples']==120 and len(latency['negativeControls'])==5 and stage['status']=='ALL120_STAGES_VALIDATED' and len(stage['negativeControls'])==3
 for r in [latency,stage]:verify(r['hashes'])
 assert sha(bind(raw['selectedValidation']['path']))==raw['selectedValidation']['sha256'];rows=read(raw['selectedValidation']['path']);assert len(rows)==145 and all(r['work']['completed']==1 and r['work']['failed']==0 for r in rows)
 row=dict(label=label,raw=str(path),input=latency['upperBoundMs'],budget=latency['budget'],commits=latency['commits'],stages=stage['stages'],phaseRows=str(raw['selectedValidation']['path']),initialReadiness=raw['renderReadiness'],resolvedReadiness=raw['coldReadiness'][-1]);assert raw['coldReadiness'][-1]['retry'] is False
 if gpu_present:
  timing=read(bind(path.parent/'input-gpu-timing-analysis.json'));verify(timing['hashes']);a=timing['animation'];assert timing['status']=='MEASURED_NOT_QUALIFIED' and a['queries']['created']==a['queries']['deleted']==145 and a['measured']==144 and len(a['pending'])==1 and not a['measuredWithoutCompletedFence'];row['animation']={k:v for k,v in a.items() if k!='pairs'}
 else:
  assert raw['presentationInputTrace']['gpu']['created']==raw['presentationInputTrace']['gpu']['deleted']==0 and not raw['presentationInputTrace']['gpu']['rows'];assert not (path.parent/'input-gpu-timing-analysis.json').exists();row['gpuEvidence']='MISSING_ORIGINAL_QUERY_HOOK; original GPU analyzer rejected empty samples, failure retained'
 windows.append(row)
phase_path=bind(base/'input-capture-page-prepared-XzFSRC/capture-VANbrR/selected-validation-phase-analysis.json');phases=read(phase_path);verify(phases['hashes']);assert phases['rows']==145 and len(phases['matchedFences'])==144 and phases['afterTraceRows']==[144] and len(phases['negativeControls'])==7
worker=next(g for g in gates if g['name']=='validation-worker-feasibility-exact')['cases'][0]['details'];assert worker['pairs']==40 and worker['bytes']==3145728 and worker['segments']==128 and len(worker['negative'])==5 and worker['exactSignedZeroAndNonfiniteBounds'] and worker['fullBufferHashBeforeAfter'] and worker['transferDetaches']==worker['returned']==58 and worker['terminated'] and worker['pending']==0
for pattern in ['selected-validation-*.log','validation-worker-*.log']:
 for p in base.glob(pattern):bind(p)
for name in ['prepare-selected-validation-phases.mjs','capture-selected-validation-phases.mjs','selected-validation-observer.mjs','analyze-selected-validation-phases.py','check-validation-worker-feasibility.mjs','record-validation-phases-worker.py']:bind(root/'scripts/engine-product'/name)
previous=bind(base/'direct-matrix-receive-progress-bym1wsrn/result.json');production=[]
for r in contract['sources']:assert sha(bind(r['path']))==r['sha256'];production.append(r)
out=pathlib.Path(tempfile.mkdtemp(prefix='validation-phases-worker-progress-',dir=base))
report=dict(identity='n08-validation-phases-worker-progress/1',status='CALLBACK_COST_MEASURED_WORKER_FEASIBILITY_ONLY_PRODUCTION_UNCHANGED',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),previous=str(previous),contracts=[str(p) for p in contracts],productionSources=production,archivedSourceSubstitutions=substitutions,gates=gates,windows=windows,validationPhases=dict(path=str(phase_path),**{k:v for k,v in phases.items() if k not in ['hashes','identity']}),workerFeasibility=worker,findings=[
 'Current ordinary async selected pool completion callback measured separately from async GPU suspension andsubmission.145completecallbacks eachread/clear/validate3MiB,128segments; total456130560bytes. Median3.3ms/P954.1ms: scratch0.2/0.3ms,readback1.3/1.8ms,GLcheck0.1/0.2ms,numeric1.6/2.1ms,commit0/0.1ms. Differentquantiles are notadded.144callbacks match enclosing same-renderer fence spans; finalcallbackaftertraceend is explicitlyunmatched.',
 'Original145GPUqueries allretired;144measured/paired median0.603136ms,onePENDING atobservation cutoff remainsunmeasured despite latercallback completion. No retrospectiveGPUduration inference. Instrumented ordinary120input159.2714msFAIL; nocausalcomparison to106.6641msunprofiled baseline. Allpixel/ledger/audio/source/13processretirement checks passed.',
 'Initial145callback run142.0362msFAIL hadzero originalGPUtimerrows because newpooltransformreturned beforeexistingGPUhook. CollectionpassedonlyitsoriginalCPU/input scope; GPUanalyzerrejectedempty samples. Preservedraw/log/source, then composedhooks andadded mandatoryGPUtimerpresence assertion. Final7negativecontrols coverphase sums,bytes,missing/nonfinitecosts,reordering,overflow andwrongfence intervals.',
 'Isolated actual Electron Worker runsunchangedfull16fieldnumeric kernel onneutral3MiB/49152vertices/128segments, oneoutstanding transferredbuffer.40alternatingpairs finaldirectmedian0.7/P950.8ms vsWorkerRTTmedian0.9/P951.0ms. A queued same-renderer MessageChannel task median0.7/P950.8msdirect vs0/P950.1msWorker. This supports investigating lessmainthreadblocking, not fastercompletion orordinaryinputqualification. Readback remains onrenderer.',
 'FinalWorkercheck verifies everybyte before/after bySHA256, exact signedzero andinfinite partialbounds, NaN-poison rejection andoriginalerrors/partialbounds for5poisoncases,58detach/returntransactions, zero pending andexplicitWorker/ports termination. Inspection strengthened earlier insufficient x-lane bytecheck andJSON comparison; exactearlier scripts/positive gates retained, butonlyfinalgate establishesfullbyte/exactbound assertions.',
 'Production remainsunchanged andretains normalcomposition,2prechecks,fullGL/fieldvalidation, originalbudgets/quality. Existinglocal-scalar bounds candidate previouslyregressed andwasnotrepeated. Noinstallation/publication/packaging orreplacementofuserclient.'
 ],next='Freeze then implement a bounded renderer-owned numeric validation worker on the ordinary selected asynchronous path, using the unchanged kernel and single transferred scratch-buffer ownership. Keep generic synchronous APIs andfullvalidation. Separate GPU-ready, CPU-validation-pending andvalidated states; retain whole previous picture until allchunksvalidate. Covermultiplechunks,128outputs,workerstartup/timeout/error,cancel/stale/generation/device/dispose,bufferreturn/byteaccounting, andoriginalGPUfences beforefreshordinaryinput comparison. Do not adopt if worker turnaround addsframe latency without usefulordinary-path benefit.',limitations=['Worker is isolated feasibility only; no productionintegration or lifecycleacceptance yet. N08-02 IMPLEMENTING/allthreeacceptance NOT_RUN. Currentunprofiledinput106.6641msFAIL; fullframe/defaultpath/crossprofile/physicalscanout/memoryqualification incomplete.','N06listening andadministratorheapterminal deferrals remain.'],hashes=hashes)
result=out/'result.json';result.write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02');assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance']) and not any('validation-phases-worker-progress-' in p for p in task['evidence']);shutil.copyfile(plan_path,out/'ENGINE-PLAN.before.json');task['evidence'].append(result.relative_to(root).as_posix())
task['implementation']['completed'].append('完成当前实例合批后验证回调拆分：145次各3MiB/128段，回调中位3.3ms/P95 4.1ms，回读1.3/1.8ms、完整数值验证1.6/2.1ms、清空0.2/0.3ms。144回调匹配栅栏，1回调位于轨迹结束后；145 GPU查询均回收，144测量、1项截止时PENDING保留。首轮插桩遮挡原GPU计时导致空样本，分析器拒绝；已保留失败、修复组合并加强断言。两诊断输入142.0362/159.2714ms均FAIL。隔离真实Worker完整验证40配对：主线程0.7ms、往返0.9ms；同线程排队任务中位0.7→0ms、P95 0.8→0.1ms，仅可行性。全字节SHA、精确负零/非有限边界、5错误/部分边界、58转移返还与终止通过，生产未改。')
task['implementation']['remaining'][0]='继续解决普通输入106.6641ms超100ms：根据已测数值验证约占完成回调一半及Worker主线程阻塞收益，冻结后实现普通selected异步路径的有界数值验证Worker试点，沿用完整原内核与单份scratch转移所有权；明确GPU就绪/CPU验证等待/完成阶段，全部块验证前保留完整旧画面。保留通用同步API、所有字段/GL检查/预算；覆盖多块128输出、启动/超时/错误、取消/过期/代次/设备/销毁及缓冲返还记账，再做普通输入对照。若Worker周转增加帧延迟而无普通入口收益则不采纳。保持2次预检查、无闪烁正常合成和设备暂缓。'
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8');print(json.dumps(dict(result=str(result),files=len(hashes),gates=len(gates),sources=len(production))))
