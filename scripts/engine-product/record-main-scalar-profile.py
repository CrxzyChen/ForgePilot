"""Bind instanced controller integration, unchanged references, failures and ordinary input windows."""
import datetime,hashlib,json,pathlib,re,shutil,tempfile
root=pathlib.Path.cwd();base=root/'artifacts/engine-product/N08';hashes={};archives={};substitutions=[]
read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
def sha(p):
 with open(p,'rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def bind(p):
 p=pathlib.Path(p).resolve();hashes[str(p)]=sha(p);return p
def archive(p):
 p=bind(p);archives[sha(p)]=p
for pattern in ['main-scalar-before-*']:
 for folder in base.glob(pattern):
  if folder.is_dir():
   for p in folder.iterdir():
    if p.is_file():archive(p)
for name in ['main-scalar-before-invalid-type-fix.ts','profile-current-input-renderer-before-hook-fix.mjs']:archive(base/name)

def verify(mapping):
 for p,expected in mapping.items():
  if sha(p)==expected:bind(p)
  else:
   assert expected in archives,(p,expected)
   q=archives[expected];assert sha(q)==expected
   row=dict(source=p,expectedSha256=expected,snapshot=str(q))
   if row not in substitutions:substitutions.append(row)
contracts=[bind(root/'docs/development/contracts'/name) for name in ['N08-POST-INSTANCING-MAIN-HOST-PROFILE.json','N08-MAIN-SCALAR-UNIFORM-REUSE.json','N08-CURRENT-INPUT-RENDERER-PROFILE.json']]
contract=read(contracts[1]);previous=bind(base/'instanced-output-progress-2eorn8lg/result.json');gates=[]
for name in ['post-instancing-profile-capture','main-scalar-original-gpu','main-scalar-original-ledger','main-scalar-paired','main-scalar-window','main-scalar-ledger-final','main-scalar-tail','main-scalar-renderer-profile-fixed']:
 log=bind(base/(name+'.log'));matches=re.findall(r'D:\\game-creator\\artifacts\\engine-functional\\[^\r\n;]+\\run-[A-Za-z0-9]+',log.read_text(encoding='utf8'));assert len(matches)==1,(name,matches)
 path=bind(pathlib.Path(matches[0])/'result.json');g=read(path);assert g['status']=='PASS' and not g['skips'] and not g['changedInputs'] and not g['failures'];assert all(c['status']=='PASS' for c in g['cases'])
 verify(g['hashes']);verify(g['artifactHashes']);gates.append(dict(name=name,path=str(path),scope=g['scope'],cases=g['cases']))
by_name={g['name']:g for g in gates};paired=by_name['main-scalar-paired']['cases'][0]['details'];assert len(paired['cases'])==16 and paired['ownedAfterTeardown']==0
scalar=paired['scalarEvidence'];assert scalar['negativeRequests']==26 and scalar['exactErrorsAndCounters'] and len(scalar['paired'])==40 and scalar['avoidedScalarArraysPerBatch']==20000
window=by_name['main-scalar-window']['cases'][0]['details'];assert window['actualPngEqual'] and window['pointerEqual'] and window['devicePngEqual'] and window['ownedAfterClose']==0 and window['sceneRegions']==[672,672,672]
for path in window['paths']:bind(path)
windows=[]
for label,folder,main in [('main-gpu-and-cpu-phases','input-capture-page-prepared-b1CELI/capture-bzpjn0',True),('ordinary-all120','input-capture-page-prepared-jrMhXu/capture-0dQLt4',False),('renderer-v8-profile','input-capture-page-prepared-jrMhXu/capture-k0VQUy',False)]:
 path=bind(base/folder/'result.json');raw=read(path);latency=read(bind(path.parent/'input-latency-analysis.json'));stage=read(bind(path.parent/'input-tail-stage-analysis.json'));timing=read(bind(path.parent/'input-gpu-timing-analysis.json'))
 assert raw['status']=='PASS' and raw['retirement']==dict(checked=13,alive=[]) and raw['webglContext']['desynchronized'] is False and raw['finalRuntime']['status']=='paused' and 'hostScheduleOverload' not in raw['finalRuntime']
 assert latency['status']=='COLLECTION_VALIDATED' and latency['budget']=='FAIL' and latency['upperBoundMs']['samples']==120 and len(latency['negativeControls'])==5 and stage['status']=='ALL120_STAGES_VALIDATED' and len(stage['negativeControls'])==3 and timing['status']=='MEASURED_NOT_QUALIFIED'
 verify(latency['hashes']);verify(stage['hashes']);verify(timing['hashes'])
 assert timing['animation']['queries']['created']==timing['animation']['queries']['deleted']
 row=dict(label=label,raw=str(path),input=latency['upperBoundMs'],budget=latency['budget'],commits=latency['commits'],stages=stage['stages'],animation={k:v for k,v in timing['animation'].items() if k!='pairs'},initialReadiness=raw['renderReadiness'],resolvedReadiness=raw['coldReadiness'][-1]);assert raw['coldReadiness'][-1]['retry'] is False
 if main:
  assert timing['main']['retirement']==dict(created=526,deleted=526,pending=0,active=False,disposed=True);row['main']=timing['main'];cpu=raw['cpuPhases'];assert sha(bind(cpu['path']))==cpu['sha256'];phases=read(cpu['path']);assert len(phases)==128
  for r in phases:
   assert all(v>=0 for group in ['phases','subcosts','work'] for v in r[group].values()) and abs(sum(r['phases'].values())-r['elapsedMs'])<.001
  row['cpuPhases']=cpu
 windows.append(row)
profile_path=bind(base/'input-capture-page-prepared-jrMhXu/capture-k0VQUy/renderer-cpu-analysis.json');profile=read(profile_path);assert profile['status']=='ATTRIBUTED_NOT_QUALIFIED' and profile['samples']==12525;verify(profile['bindings'])
raw_profile=read(bind(profile['profilePath']));assert len(raw_profile['samples'])==len(raw_profile['timeDeltas'])==12525 and raw_profile['endTime']>raw_profile['startTime'];nodes={r['id']:r for r in profile['nodes']};parents={c:n['id'] for n in raw_profile['nodes'] for c in n.get('children',[])}
gl_errors=[]
for r in profile['nodes']:
 if r['frame']['functionName']=='getError' and r['selfUs']:
  chain=[];n=r
  for _ in range(5):
   n=nodes.get(parents.get(n['id']))
   if not n:break
   chain.append(dict(function=n['frame']['functionName'],mapped=n['mapped']))
  gl_errors.append(dict(selfSampleWeightMs=r['selfUs']/1000,parents=chain))
production=[dict(path=str(bind(r['path'])),sha256=sha(r['path'])) for r in contract['sources']]
for p in base.glob('main-scalar-*.log'):bind(p)
for p in base.glob('post-instancing-profile-*.log'):bind(p)
for name in ['prepare-post-instancing-profile.mjs','capture-post-instancing-profile.mjs','check-main-scalar-uniform.mjs','check-main-scalar-window.mjs','profile-current-input-renderer.mjs','analyze-current-input-renderer-cpu.mjs','record-main-scalar-profile.py']:bind(root/'scripts/engine-product'/name)
out=pathlib.Path(tempfile.mkdtemp(prefix='main-scalar-profile-progress-',dir=base))
report=dict(identity='n08-main-scalar-profile-progress/1',status='SCALAR_CPU_REUSE_IMPLEMENTED_INPUT_BUDGET_NOT_MET',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),previous=str(previous),contracts=[str(p) for p in contracts],productionSources=production,archivedSourceSubstitutions=substitutions,gates=gates,windows=windows,scalarEvidence=scalar,rendererCpu=dict(path=str(profile_path),samples=profile['samples'],recordedDurationMs=profile['recordedDurationMs'],owners=profile['owners'],glErrorSampleWeights=gl_errors),findings=[
 'Post-instancing diagnostic main3D GPU508 drawing samples median0.93184/P952.299904ms,18zero-submission holds separate;526queries retired. Animation131queries median0.60928ms. CPU terminal128completed frames median11.7/P9518.1ms; main_draw median2.8ms,shadow_prepare_submit2.6ms,resources_camera4.4ms. These overlapping/different intervals are not summed or fullframe qualification. Instrumented input159.5138msFAIL.',
 'Main state actual work row has1838uniformrequests,153physicalwrites,1685reuses. Scalar i/f now receive numbers directly and on exact prior admitted same-kind Object.is hits skip temporary argument arrays and repeated value validation; ledger lifecycle admission still runs. Misses,disabled,null/foreign inputs,invalid types andvectors preserve original behavior. Existing64rows/16KiB pass-local limits andno GPU ownership unchanged.',
 'Original16actual GPU state/pixel/error/pressure/teardown subcases andledger relink/deletion tests pass. Added26scalar invalid-value/type requests match frozen errors/counters.40isolated alternating pairs of20002requests/20000hits reduce median1.1500to0.5000ms,P951.3000to0.6000ms. This proves localCPU/work reduction only,not a measurable wholeinput speedup.',
 'Inspection caught initial non-number scalar handling selecting vector validation; explicit scalar dispatch restores original rejection for strings/null/undefined/arrays/objects/symbols before finalparity tests. Earlier positive suite artifacts bind the exact earlier source. Wholewindow main/shadow PNG,pointer/Scene672regions,5200ms idle,actual device loss/restore andresource retirement pass; targeted types/lint pass.',
 'Ordinary candidate120inputP95=107.4852msFAIL; animation168queries allmeasured/paired/retired,median0.595968ms. Callback P95=40.3ms,input-to-store35.9ms,frame-to-draw45.4ms; separatequantiles do notadd. Noend-to-endspeedup claimed from noisy prior113.10/97.94/106.67mswindows.',
 'Currentrenderer V8 profile coversall120inputs,12525samples/17.368396seconds,profiled inputP95=130.9866msFAIL. Maps/bundles/sourcesbound; keepidle3056.525ms,program2268.458ms,GC844.609ms sampleweights. getError parent chains include main-framecompletion375.498+149.338+46.892ms,main-statefinish268.105ms,constructor241.349ms. These are sampleweights,not exact CPUduration,pureGPUqueue,unprofiled costs orunique causation.',
 'First profileadapter failed its old pre-context hook anchor before launching. Exactscript andfailurelog retained; the revisedanchor targets only existing tracebegin and leaves contextreadunchanged. Production composition andtwo prechecks unchanged; all360inputs retain originalpixel/identity/ledger/audio/source and13processretirement. Pre-ready viewportretry remains explicit and resolves beforemeasurement.'
 ],next='Investigate repeated synchronous WebGL error boundaries exposed by current getError parent stacks, especially completed main-frame fence and main-pass constructor/finish. Freeze precise error/publication behavior before any change; consider only consolidation inside an explicitly unpublished ordinary frame, retaining cold resource/type admission, complete error collection before visible publication, original synchronous APIs,context/deletion/relink failures and old-picture isolation. Do not disable validation or infer an admissible fast path solely from low GPU duration. Numeric/frame cache allocation remains another measured candidate; avoid repeating the already rejected local-scalar bounds rewrite.',limitations=['N08-02 IMPLEMENTING/allthreeacceptance NOT_RUN;100msinput,fullframe,default-path,crossprofile,physicalscanout andmemory qualification incomplete.','No installation,publication,packaging orreplacement ofuserclient. N06listening andadministratorheapterminal deferrals unchanged.'],hashes=hashes)
result=out/'result.json';result.write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02');assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance']) and not any('main-scalar-profile-progress-' in p for p in task['evidence']);shutil.copyfile(plan_path,out/'ENGINE-PLAN.before.json');task['evidence'].append(result.relative_to(root).as_posix())
task['implementation']['completed'].append('合批后普通诊断：主画面GPU中位0.93184ms/P95 2.299904ms，CPU末尾128帧中位11.7ms/P95 18.1ms，仅定位热点。主绘制标量uniform命中避免临时数组及重复数值验证，保留ledger失效/冷准入/原错误；原16项GPU与ledger生命周期、新26个非法值对照、整窗像素/输入/空闲/设备/回收通过。40组2万次命中的隔离配对中位1.15→0.50ms，仅局部CPU减负。普通120输入P95 107.4852ms仍FAIL；动画GPU0.595968ms。另采12525样本/17.37秒当前renderer调用栈，profile窗口130.9866msFAIL；getError在主帧完成、主绘制开始/结束呈现明显采样权重，保留idle/program/GC及映射证据，不当成精确CPU/队列时间。')
task['implementation']['remaining'][0]='继续解决普通输入107.4852ms超100ms：依据当前调用栈检查主帧完成栅栏和主绘制开始/结束的重复同步getError边界。改前冻结错误与发布语义，仅评估未可见帧内部的检查合并，保留冷资源/类型准入、发布前完整错误收集、原同步API、上下文/删除/重链接失败及旧画面隔离；不得直接禁用校验。主画面GPU中位约0.93ms、动画约0.60ms，不能只凭GPU快就改队列。另有数值/帧缓存分配候选；不重复已否决的局部bounds标量改写。保持无闪烁、2次预检查、质量/规模/预算及设备暂缓。'
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8');print(json.dumps(dict(result=str(result),files=len(hashes),gates=len(gates),windows=len(windows),sources=len(production))))
