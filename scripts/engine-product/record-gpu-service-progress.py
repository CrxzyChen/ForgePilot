"""Archive bounded GPU-service attribution, capacity failures and source-review limits."""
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
   row=dict(source=p,expectedSha256=h,snapshot=str(archives[h]))
   if row not in substitutions:substitutions.append(row)
for name in ['gpu-service-observer-before-category-narrowing.mjs','N08-GPU-SERVICE-TRACE-before-category-narrowing.json','N08-GPU-SERVICE-TRACE-before-scalar-capacity.json','analyze-gpu-service-before-flow-controls.py']:
 p=bind(base/name);archives[sha(p)]=p
contract=bind(root/'docs/development/contracts/N08-GPU-SERVICE-TRACE.json');spec=read(contract)
gates=[]
for name,gateid,status in [('trace-byte-capacity','run-vXdumX','FAIL'),('scalar-capacity','run-nrSKUM','FAIL'),('bounded-v3','run-0pKYhE','PASS')]:
 p=bind(root/'artifacts/engine-functional/N08/input-tail-trace'/gateid/'result.json');g=read(p)
 assert g['status']==status and g['changedInputs']==g['skips']==[] and len(g['cases'])==1 and g['cases'][0]['status']==status
 assert bool(g['failures'])==(status=='FAIL');verify(g['hashes']);verify(g['artifactHashes'])
 gates.append(dict(name=name,path=str(p),status=status,cases=g['cases']))
failures=[]
for folder,reason,count in [('input-capture-page-prepared-7FiAAP/capture-IHKEMn','trace-bytes',20),('input-capture-page-prepared-7FiAAP/capture-mhWzsj','scalar-overflow',120)]:
 p=bind(base/folder/'result.json');r=read(p);assert r['status']=='FAIL' and len(r['inputs'])==count and r['cleanupExit']==dict(code=0,signal=None) and 'retirement' not in r
 for file in p.parent.glob('gpu-service-*.json'):bind(file)
 detail=dict(raw=str(p),reason=reason,inputs=count,cleanupExit=r['cleanupExit'],retirement='NOT_RUN_AFTER_FAILED_COLLECTION')
 if reason=='trace-bytes':assert (p.parent/'gpu-service-trace.json').stat().st_size==33554432;detail.update(traceStatus='INCOMPLETE_PREFIX_NOT_ACCEPTED',prefixBytes=33554432)
 else:
  assert r['presentationInputTrace']['overflow']==946 and len(r['presentationInputTrace']['rows'])==16384
  sealed=read(p.parent/'gpu-service-result.json');assert sealed['status']=='SEALED' and not sealed['dataLossOccurred'];detail.update(traceStatus='SEALED_BUT_OVERALL_CAPTURE_FAILED',traceBytes=sealed['bytes'],scalarOverflow=946)
 failures.append(detail)
p=bind(base/'input-capture-page-prepared-XgvOQl/capture-K8ldJs/result.json');raw=read(p)
assert raw['status']=='PASS' and raw['retirement']==dict(checked=13,alive=[]) and raw['exit']==dict(code=0,signal=None)
assert raw['webglContext']['desynchronized'] is False and raw['webglContext']['preserveDrawingBuffer'] is True
assert raw['finalRuntime']['status']=='paused' and 'hostScheduleOverload' not in raw['finalRuntime']
analyses={}
for name in ['input-latency-analysis','input-tail-stage-analysis','input-gpu-timing-analysis','candidate-latency-analysis','gpu-service-analysis']:
 a=read(bind(p.parent/(name+'.json')));verify(a['hashes']);analyses[name]=a
latency=analyses['input-latency-analysis'];stages=analyses['input-tail-stage-analysis'];gpu=analyses['input-gpu-timing-analysis'];candidate=analyses['candidate-latency-analysis'];service=analyses['gpu-service-analysis']
assert latency['status']=='COLLECTION_VALIDATED' and latency['budget']=='FAIL' and len(latency['negativeControls'])==5
assert stages['status']=='ALL120_STAGES_VALIDATED' and len(stages['negativeControls'])==3 and len(gpu['negativeControls'])==10
assert candidate['status']=='ALL120_CANDIDATE_BOUNDARIES_PAIRED' and len(candidate['negativeControls'])==8
assert service['status']=='BOUNDED_SERVICE_FLOWS_AND_RENDERER_MARKS_VALIDATED' and len(service['inputs'])==20 and len(service['negativeControls'])==11
assert service['events']==87216 and service['marks']==684 and service['markMapping']['maximumSpreadUs']<=2
a=gpu['animation'];assert a['queries']['created']==a['queries']['deleted'] and a['queries']['live']==0 and a['measured']+len(a['pending'])==a['queries']['created']
seal=read(bind(p.parent/'gpu-service-result.json'));assert seal['bytes']==13875464 and not seal['dataLossOccurred']
for row in spec['sources']:assert sha(bind(row['path']))==row['sha256']
for name in ['webgl-animation-skinner.ts','selected-skin-output-pool.ts']:bind(root/'studio/electron/renderer'/name)
sources_path=bind(base/'gpu-sync-source-dv5pkvx1/sources.json');sources=read(sources_path);review_path=bind(sources_path.parent/'review.json');review=read(review_path)
assert sources['runtimeChromeVersion']=='152.0.7977.65' and sources['binaryBuildAttestation'] is False and len(sources['rows'])==7
for row in sources['rows']:
 assert row['http']==200 and sha(bind(row['source']))==row['sha256']
 if 'reusedProvenance' in row:bind(row['reusedProvenance'])
bind(root/'docs/development/contracts/N08-CONTIGUOUS-OUTPUT-READ-HINT.json')
for file in base.glob('gpu-service*.log'):bind(file)
for folder in base.glob('gpu-service-capture-adapter-*'):
 for file in folder.iterdir():
  if file.is_file():bind(file)
for name in ['gpu-service-trace-observer.mjs','capture-gpu-service-trace.mjs','analyze-gpu-service-trace.py','record-gpu-service-progress.py']:bind(root/'scripts/engine-product'/name)
for file in (p.parent/'candidate-analysis-tools').iterdir():bind(file)
previous=bind(base/'instanced-overlap-progress-q11wr9a9/result.json')
out=pathlib.Path(tempfile.mkdtemp(prefix='gpu-service-progress-',dir=base))
report=dict(identity='n08-gpu-service-progress/1',status='SERVICE_FLOWS_BOUND_SHADOW_READBACK_MECHANISM_IDENTIFIED_NOT_PROVEN_CAUSE',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),previous=str(previous),contract=str(contract),productionUnchanged=spec['sources'],gates=gates,failedCaptures=failures,archivedSourceSubstitutions=substitutions,
 window=dict(raw=str(p),input=latency['upperBoundMs'],budget=latency['budget'],commits=latency['commits'],retirement=raw['retirement'],rendererStages=stages['stages'],animation={k:v for k,v in a.items() if k!='pairs'}),
 service=dict(traceBytes=seal['bytes'],**{k:v for k,v in service.items() if k not in ['hashes','raw','identity','inputs']}),sourceReview=dict(path=str(review_path),sources=str(sources_path),**review),
 findings=['Collected20input GPUservice/flow/compositor trace, noextraGPUdevicequeries.13,875,464bytes,87,216events,684explicitperformance marks; everyfence-row andinputSequence markmatches originalscalar event. Traceclock mapping spread<=2us, notguessedtimeOrigin.11corruptioncontrols rejectmissing/duplicate/foreign marks,clock/identity errors,trace loss andmissing/duplicate/reversedinteriorflows.',
 '1699 GpuChannel::Flush flows median0.082/P951.128ms;2107 Scheduler::ScheduleTask flows0.018/1.178ms;1713CommandBuffer::Flush execution flows0.105/0.838ms. ExacttraceflowIDs paired; initial/trailingboundariesexplicit. These arewallintervals, nothardwareGPUelapsed. Thereisnoexplicitservice-context/decoder-query/applicationfence mapping, so noindividualfencequeuecause isclaimed.',
 '726renderer WaitForCmd spans median0.1665/P951.003ms; their clippednonoverlappingtotalwithin eachofthe20input-to-drawintervals median4.4985/P957.909ms. Nestedwaits notadded;GPUservice taskthreadCPUtimes occasionallyexceedwall andarenotusedforCPU/idle subtraction. Thedata doesnotjustifycallingalltens-of-msfencewaitGPUqueuecongestion.',
 'Firstcapture exceededfixed32MiBtracebound at20inputs; retainedincompleteprefix, originalFAIL andcleanupExit, no retirementqualification. Categoryrevision removesgenericcc/toplevel spans, retainingGPUflow/service/viz/ownmarkers atsame32MiB/20inputbounds. Secondtrace sealed14.2MiB butfull120scalartrace overflow946rows; wholecaptureFAIL retained. Reusedexistingv3capacity32768andcandidateboundaryobserver forfinal13952rows/nooverflow; productionbudgets unchanged.',
 'All120originalpixel/input/ledger/audio/13processretirementchecks passed, buttracedinputP95125.2372msFAIL100ms. Original105.2864mscontrolretained; tracing isnotdefaultperformancequalification. Fullcandidateboundary andexistingGPUanalyses remainbound.',
 'MatchedupstreamChrome152.0.7977.65source explainsWebGL fence asREADBACK_SHADOW_COPIES_UPDATED query, postedcacheupdate permission andREADusagebuffer shadow-copyallocation/completion. Service completesqueryafterfence andshadowbufferreadback. Pendingavailabilityalreadyconditionallyflushes. This identifiesa concrete mechanism to test, notproof thatshadowcopiescausedtheobservedtail; downstreambinaryequivalence isnotattested.'
 ],next='Freeze a narrow post-instancing contiguous-arena usage trial DYNAMIC_READ versus DYNAMIC_DRAW, with all3MiBreadback,fullnumericvalidation,GPUfence/error/timeoutchecks,quality,normalcomposition and2prechecks unchanged. Preserve pre-instancingCOPY/read-hint evidence. Measure transfer/validation blocking,actualwholeoutputs/lifecycle andordinaryadjacentinput; do not inferbenefitfromfenceorGPUqueryalone. Revertifnoend-to-endbenefit. Do not addunconditionalflush basedonlyonthissourceinspection.',
 limitations=['N08-02 remains IMPLEMENTING/allthreeacceptanceNOT_RUN. Fullframe/defaultprofile/physicalscanout qualification incomplete.','N06 listeningdeferred andN08-01adminheapterminaldependencyunchanged. No production renderingchange inthisdiagnostic.'],hashes=hashes)
result=out/'result.json';result.write_bytes((json.dumps(report,ensure_ascii=False,indent=2)+'\n').encode())
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance']) and not any('gpu-service-progress-' in e for e in task['evidence'])
shutil.copyfile(plan_path,out/'ENGINE-PLAN.before.json');task['evidence'].append(result.relative_to(root).as_posix())
task['implementation']['completed'].append('完成有界Chromium GPU服务归因：20输入、13.88MB、87216事件/684精确标记，11负控通过；Flush传递/调度/执行P95分别1.128/1.178/0.838ms，不能等同硬件GPU时间。726主线程同步等待P95 1.003ms，按20输入区间裁剪累计P95 7.909ms；无decoder-query到应用fence身份，不宣称具体队列根因。首32MiB溢出及次轮标量946条溢出均保留FAIL；缩减通用类别、复用既有32768诊断上限后13952行完整，生产预算不变。120输入P95 125.2372msFAIL，原像素/账本/13进程回收通过。匹配Chromium152源码确认WebGL fence等待READ影子副本更新、缓存按浏览器任务刷新，pending查询已有条件flush；仅提出合批后输出arena用途提示对照假设，未改生产或推进资格。')
task['implementation']['remaining'][0]='继续解决普通输入超100ms：原路径105.2864msFAIL，带GPU服务追踪125.2372msFAIL分别保留。服务流已关联，不能把全部栅栏等待当GPU队列拥堵。下一步冻结实例合批后连续输出arena的DYNAMIC_READ/DYNAMIC_DRAW窄对照，验证影子回读机制是否有端到端影响；保留此前COPY较慢/READ较快基线，完整3MiB回读/数值校验/错误/超时、真实整帧与生命周期及普通相邻输入对照必需，无收益即撤回。不凭源码加无条件flush，不减校验/预算/画质/预检查次数，保持无闪烁正常合成。N06听音及N08-01权限暂缓不变。'
plan_path.write_bytes((json.dumps(plan,ensure_ascii=False,indent=2)+'\n').encode());print(json.dumps(dict(result=str(result),files=len(hashes),gates=len(gates),failedCaptures=len(failures))))
