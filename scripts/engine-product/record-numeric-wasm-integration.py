"""Retain the rejected ordinary WASM integration and its actual acceptance limits."""
import datetime,hashlib,json,pathlib,shutil,tempfile
root=pathlib.Path.cwd();base=root/'artifacts/engine-product/N08'
read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
def sha(p):
 with open(p,'rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
hashes={};archives={};substitutions=[]
def bind(p):
 p=pathlib.Path(p).resolve();hashes[str(p)]=sha(p);return p
for folder in ['numeric-wasm-integration-before-zpbimmhq','numeric-wasm-candidate-msonboe0']:
 for p in (base/folder).rglob('*'):
  if p.is_file():archives[sha(p)]=bind(p)
def verify(mapping):
 for p,h in mapping.items():
  if pathlib.Path(p).is_file() and sha(p)==h:bind(p)
  else:
   assert h in archives,(p,h)
   a=bind(archives[h]);r=dict(source=p,sha256=h,snapshot=str(a))
   if r not in substitutions:substitutions.append(r)
restoration=read(bind(base/'numeric-wasm-candidate-msonboe0/restoration.json'))
for r in restoration['restored']:assert sha(bind(r['path']))==sha(bind(r['snapshot']))==r['sha256']
for r in restoration['archived']:assert sha(bind(r['snapshot']))==r['sha256']
for name in restoration['removedOwnNewFiles']:assert not (root/name).exists()
previous=bind(base/'numeric-wasm-progress-zlfy5via/result.json')
baseline=read(bind(base/'viewport-content-progress-vtwlb1h1/result.json'))
for r in baseline['production']:assert sha(bind(r['path']))==sha(bind(r['snapshot']))==r['sha256']
contracts=[bind(root/'docs/development/contracts'/name)for name in ['N08-NUMERIC-WASM-INTEGRATION.json','N08-NUMERIC-WASM-BUILD-ADAPTER.json','N08-NUMERIC-WASM-CSP.json']]
entries=[('scratch','N08/numeric-wasm-scratch/run-DD3g0X',4),('original-numeric','N08/numeric-wasm-original-kernel/run-jjwZFs',1),('original-instanced','N08/controller-instanced-output/run-yJbHrH',1),('original-scratch','R15/readback-scratch/run-tAAttz',1),('pool','N08/numeric-wasm-pool/run-z24K9b',1),('window','N08/numeric-wasm-window/run-hcyGph',2),('csp','N08/numeric-wasm-csp/run-BFk4i7',1),('candidate-input','N08/input-tail-trace/run-lEwm4H',1),('control-input','N08/input-tail-trace/run-XQ1hMk',1)]
gates=[]
for label,folder,count in entries:
 p=bind(root/'artifacts/engine-functional'/folder/'result.json');g=read(p)
 assert g['status']=='PASS' and not g['failures'] and not g['skips'] and not g['changedInputs'] and len(g['cases'])==count and all(c['status']=='PASS'for c in g['cases'])
 verify(g['hashes']);verify(g.get('artifactHashes',{}));gates.append(dict(label=label,path=str(p),scope=g['scope'],cases=g['cases']))
p=bind(root/'artifacts/r10-architecture/P68-01/run-2Dz8hl/result.json');g=read(p)
assert g['status']=='PASS' and len(g['cases'])==4 and not g['failures'] and not g['skips'] and not g['changedInputs'];verify(g['hashes']);verify(g.get('artifactHashes',{}));gates.append(dict(label='module-dependencies',path=str(p),cases=g['cases']))
failures=[]
for folder in ['numeric-wasm-window/run-1TFBxM','input-tail-trace/run-cM33DI']:
 p=bind(root/'artifacts/engine-functional/N08'/folder/'result.json');g=read(p);assert g['status']=='FAIL' and len(g['failures'])==1;verify(g['hashes']);verify(g.get('artifactHashes',{}));failures.append(dict(path=str(p),failures=g['failures']))
failureRaw=read(bind(base/'input-capture-page-prepared-JgiCqd/capture-OAgt94/result.json'));assert any('Content Security policy' in r.get('status','') for r in failureRaw['coldReadiness'])
for p in (base/'input-capture-page-prepared-JgiCqd/capture-OAgt94').iterdir():
 if p.is_file():bind(p)
generation=[]
for name in ['numeric-wasm-generation-Nm0VV9','numeric-wasm-generation-L2cmSs']:
 folder=base/name;r=read(bind(folder/'receipt.json'));assert sha(bind(folder/'kernel.wasm'))==r['metadata']['binarySha256'];verify({str(root/r['metadata']['source']):r['metadata']['sourceSha256']});assert r['metadata']['bytes']==2633 and '--max-memory=16777216' in ' '.join(r['metadata']['flags']);generation.append(r)
assert generation[0]['metadata']==generation[1]['metadata']
windows=[]
for label,folder in [('candidate','input-capture-page-prepared-jURGWT/capture-Uz7iyt'),('control','input-capture-page-prepared-F7mCmH/capture-a7iTR6')]:
 folder=base/folder;raw=read(bind(folder/'result.json'));assert raw['retirement']==dict(checked=13,alive=[]) and raw['exit']==dict(code=0,signal=None);assert raw['webglContext']['desynchronized'] is False and raw['webglContext']['preserveDrawingBuffer'] is True
 parts={}
 for filename in ['input-latency-analysis','input-tail-stage-analysis','input-gpu-timing-analysis']:
  a=read(bind(folder/(filename+'.json')));verify(a['hashes']);parts[filename]={k:v for k,v in a.items()if k!='hashes'}
 latency=parts['input-latency-analysis'];assert latency['upperBoundMs']['samples']==120 and latency['budget']=='FAIL' and len(latency['negativeControls'])==5
 assert latency['causal']['work']['installed']==latency['causal']['work']['uninstalled']==0
 assert len(parts['input-tail-stage-analysis']['negativeControls'])==3 and len(parts['input-gpu-timing-analysis']['negativeControls'])==10
 gpu=parts['input-gpu-timing-analysis']['animation'];assert gpu['queries']['created']==gpu['queries']['deleted']==gpu['measured'] and gpu['queries']['live']==0 and not gpu['pending']
 windows.append(dict(label=label,raw=str(folder/'result.json'),analyses=parts))
assert abs(windows[0]['analyses']['input-latency-analysis']['upperBoundMs']['p95']-142.446)<.001
assert abs(windows[1]['analyses']['input-latency-analysis']['upperBoundMs']['p95']-122.4816)<.001
assert windows[0]['analyses']['input-gpu-timing-analysis']['animation']['measuredWithoutCompletedFence']==[176]
assert windows[1]['analyses']['input-gpu-timing-analysis']['animation']['measuredWithoutCompletedFence']==[]
pool=gates[4]['cases'][0]['details'];assert pool['ownedAfterClose']==0 and pool['fullOutputValidation'] and len(pool['wasmCases'])==3
window=gates[5]['cases'][0]['details'];assert window['numericWasmBatches']==[1,2,3,3] and window['numericWasmBytes']==[3342336]*4 and window['privateAdmission'] and window['actualPngEqual'] and window['sameTickPixelChange'] and window['sceneRegionsEqual'] and window['ownedAfterClose']==0
csp=gates[6]['cases'][0]['details'];assert csp['evalBlocked'] and csp['functionBlocked'] and csp['inlineBlocked'] and csp['blocked']==[True]*4 and csp['retired']==0
control=read(bind(base/'numeric-wasm-control-vSV0WF/result.json'));assert sha(bind(control['candidate']))==control['candidateSha256']
for p in (base/'numeric-wasm-control-vSV0WF').iterdir():
 if p.is_file():bind(p)
for p in base.glob('numeric-wasm*.log'):
 if not p.name.endswith('-record.log'):bind(p)
bind(__file__)
out=pathlib.Path(tempfile.mkdtemp(prefix='numeric-wasm-integration-progress-',dir=base))
report=dict(identity='n08-numeric-wasm-integration-progress/1',status='REJECTED_ORDINARY_INPUT_BENEFIT_NOT_ESTABLISHED_EXACT_BASELINE_RESTORED',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),previous=str(previous),contracts=list(map(str,contracts)),restoration=restoration,gates=gates,retainedFailures=failures,generation=generation,ordinaryWindows=windows,archivedSourceSubstitutions=substitutions,
 findings=[
  'Implemented and tested optional synchronous SIMD WASM in the actual deferred selected pool. GPU reads directly into private memory; original chunk partition, complete numeric checks and first-error partial bounds preserved. Full memory+palette remains <=16MiB; 256 descriptors; large/unsupported/synchronous fallback uses unchanged JS. No new Worker, polling change or output publication before complete validation.',
  'Reproducible 2633-byte no-import module from authoritative Rust and installed wasm32-wasip1; ordinary build verifies source/binary hashes without installation or Rust compilation. Repeat generation has identical binary and metadata. Full owned memory3342336 bytes in ordinary4-frame window; reuse/grow/detachment/signedzero/address checks/allocation failures and logical disposal covered. PhysicalGC is not claimed.',
  'Original numeric, GPU, multichunk, silent-read, partial invalid bounds, cancellation, old-live-output conservation and scratch lifecycle assertions pass. Added whole-transaction budget fallback, actual late second-chunk poison and silent read retirement checks. Actual private Game/Scene4frames before/candidate: all corresponding PNG/picking and sameTick mutation controls pass; device/idle/resize/pending/input/fence and final0owned resources preserved.',
  'Retained integration failures: relocated build initially could not resolve new shared generator; explicit relocation fixed. Window probe initially inspected a whitelist lacking new private counters; corrected only test observation, then actualWASM batches1/2/3/3 proved use. First ordinary entry failed CSP before input capture; exact error retained. Candidate version3 permits only wasm-unsafe-eval in addition to self, actual Electron verifies WASM while JS eval/Function/inline and external script/image/audio/fetch remain blocked. This CSP change was also withdrawn with the rejected trial; original policy2 restored.',
  'Ordinary same-load120inputs each: candidate P50/P95=97.20745/142.446ms; fresh JS control87.9115/122.4816ms; both FAIL100ms. Candidate numeric-validation callback median2.3/P953.0ms vs control2.9/3.7ms, but frame-to-draw median27.95/P9566.5ms vs19.45/46.0ms. No stable end-to-end benefit established; these sequential windows do not prove WASM caused the difference. Full original pixels/sequence/ledger/audio/13process retirement pass; installation/uninstallation0/0 in both.',
  'Candidate176 measured/deleted GPUqueries, finalquery176 lacks completed hostfence; control180 measured/deleted fully paired, no live queries. No quantile addition or mixed-clock subtraction. Capture includes PNG receipt/decode, not physical input or scanout. Both retain desynchronized=false/preserveDrawingBuffer=true, READusage,2prechecks and workload/budgets.',
  'Archived complete candidate and restored exact pool/numeric kernel/build/relocation/CSP/assertion sources; removed only this trial own new files. Accepted content dependency and no-flicker baseline unchanged. Typecheck passed after restoration; candidate types, targeted lint and UI contract passed before withdrawal. No installation, packaging, publishing or user-client restart.'
 ],next='Keep restored JS pool and accepted content dependency/normal composition. Use current same-clock input-to-store and frame-to-draw evidence to isolate actual main-thread waiting/obsolete pending-frame presentation with bounded observation. Do not repeat WASM/Worker/micro-kernel trials without new evidence addressing the whole ordinary path. Preserve rejected draw-ready-cutover baseline, all validation/fences/READ/2prechecks and original load/budgets. Stable100ms input and16.7ms fullframe remain unqualified.',limitations=['N08-02 IMPLEMENTING;all3acceptance NOT_RUN.','User no-flicker observation retained. N06 listening and N08-01 actual administrator-terminal/device deferrals unchanged.'],hashes=hashes)
result=out/'result.json';result.write_bytes((json.dumps(report,ensure_ascii=False,indent=2)+'\n').encode())
planpath=root/'docs/development/ENGINE-PLAN.json';plan=read(planpath);task=next(t for m in plan['milestones']for t in m['tasks']if t['id']=='N08-02');assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN'for a in task['acceptance']) and not any('numeric-wasm-integration-progress-'in e for e in task['evidence'])
shutil.copyfile(planpath,out/'ENGINE-PLAN.before.json');task['evidence'].append(result.relative_to(root).as_posix())
task['implementation']['completed'].append('完成同步WASM普通异步池集成试点并按实测撤回：完整数值/原错误顺序、16MiB含全部内存/调色板预算、范围/增长/不支持回退、静默回读/晚到第二块NaN/取消/旧live保留/生命周期通过；Rust生成2633字节零导入模块可复现。真实Game/Scene四帧WASM批次1/2/3/3，全内存3342336字节，对应图像/拾取及设备/空闲/同Tick变化/释放通过。普通入口最初被CSP拒绝，候选专用WASM权限经真实Electron确认保留JS eval/Function/内联及外部脚本/媒体/网络阻断。普通120输入候选P95 142.446ms，对照122.4816ms，均FAIL100ms；校验回调中位2.3对2.9ms改善但整体收益不成立，不作因果断言。候选176查询全删除，末查询缺完成hostfence；对照180全配对删除，均13进程退休/像素/序列/音频检查通过。完整候选/失败/证据留档，生产池、构建和CSP等逐字节恢复试点前，移除本轮新增生产文件。保留已确认无闪烁及内容依赖优化，稳定输入和整帧资格未完成。')
task['implementation']['remaining'][0]=report['next']+' N08-02三项NOT_RUN；N06试听、N08-01管理员终端及设备暂缓不变。'
planpath.write_bytes((json.dumps(plan,ensure_ascii=False,indent=2)+'\n').encode());print(json.dumps(dict(result=str(result),files=len(hashes),gates=len(gates),retainedFailures=len(failures))))
