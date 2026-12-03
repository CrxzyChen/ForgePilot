"""Keep optional-observer isolation and current CPU samples separate from qualification."""
import datetime, hashlib, json, pathlib, shutil, tempfile

root=pathlib.Path.cwd(); base=root/'artifacts/engine-product/N08'
read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
def sha(p):
    with open(p,'rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
hashes={}
def bind(p,h=None):
    p=pathlib.Path(p).resolve(); actual=sha(p)
    if h is not None:assert actual==h,p
    hashes[str(p)]=actual;return p
def verify(mapping):
    for p,h in mapping.items():bind(p,h)
contracts=[bind(root/'docs/development/contracts'/n) for n in ['N08-INPUT-OPTIONAL-DIAGNOSTICS-OFF.json','N08-INPUT-MINIMAL-CPU.json']]
previous=bind(root/read(contracts[0])['basis'])
gates=[]
for name,run in [('input-diagnostics-off','run-2CFxa4'),('input-minimal-cpu','run-PI5yDR')]:
    p=bind(root/'artifacts/engine-functional/N08'/name/run/'result.json');g=read(p)
    assert g['status']=='PASS' and len(g['cases'])==1 and g['cases'][0]['status']=='PASS'
    assert not g['failures'] and not g['skips'] and not g['changedInputs']
    verify(g['hashes']);verify(g['artifactHashes']);gates.append(dict(path=str(p),scope=g['scope'],cases=g['cases']))
windows=[]
for label,folder,p95 in [('ordinary','capture-F79IOE',123.6908),('cpu-profile','capture-ziePCo',129.3146)]:
    folder=base/'input-capture-page-prepared-2OMzXB'/folder
    raw=read(bind(folder/'result.json'));a=read(bind(folder/'input-latency-analysis.json'));verify(a['hashes'])
    assert a['upperBoundMs']['samples']==120 and a['budget']=='FAIL' and abs(a['upperBoundMs']['p95']-p95)<.001
    assert len(a['negativeControls'])==5 and a['causal'] is None
    assert raw['optionalDiagnostics']==dict(fence='undefined',gpu='undefined',schedule='undefined',drawControl='undefined')
    assert raw['optionalStageReports']=='NOT_ENABLED' and 'presentationInputTrace' not in raw
    assert raw['retirement']==dict(checked=13,alive=[]) and raw['exit']==dict(code=0,signal=None)
    assert raw['webglContext']['desynchronized'] is False and raw['webglContext']['preserveDrawingBuffer'] is True
    assert raw['runningProcesses']['nativeIdentities'] and all('--trace-compound-cost' not in r['args'] for r in raw['runningProcesses']['nativeIdentities'])
    windows.append(dict(label=label,path=str(folder/'result.json'),analysis={k:v for k,v in a.items() if k!='hashes'},optionalDiagnostics=raw['optionalDiagnostics']))
folder=base/'input-capture-page-prepared-2OMzXB/capture-ziePCo'
cpu=read(bind(folder/'renderer-cpu-analysis.json'));verify(cpu['bindings'])
assert cpu['samples']==11193 and cpu['recordedDurationMs']==15911.299
profile=read(bind(folder/'input-renderer-cpu.json'));nodes={r['id']:r for r in cpu['nodes']}
assert sum(r['samples'] for r in nodes.values())==cpu['samples']
assert abs(sum(r['selfUs'] for r in nodes.values())/1000-cpu['sampledMs'])<1e-6
parents={child:r['id'] for r in profile['nodes'] for child in r.get('children',[])}
hot=[]
for row in cpu['nodes'][:40]:
    chain=[];r=row
    for _ in range(4):
        if r['id'] not in parents:break
        r=nodes[parents[r['id']]];chain.append(dict(function=r['frame']['functionName'],mapped=r['mapped']))
    hot.append(dict(function=row['frame']['functionName'],mapped=row['mapped'],sampledMs=row['selfUs']/1000,parents=chain))
control=read(bind(root/read(contracts[0])['control']))
assert abs(control['inputSummary']['p95UpperBoundMs']-111.7592)<.001
spec=read(root/'docs/development/contracts/N08-PRIMITIVE-VISIBILITY-PLAN.json')
for r in spec['sources']:bind(r['path'],r['sha256']);bind(r['snapshot'],r['sha256'])
for pattern in ['input-diagnostics-off-*.log','input-minimal-cpu-*.log']:
    for p in base.glob(pattern):
        if not p.name.endswith('-record.log'):bind(p)
for name in ['capture-input-diagnostics-off.mjs','profile-input-diagnostics-off.mjs','record-input-diagnostics-off.py']:bind(root/'scripts/engine-product'/name)
out=pathlib.Path(tempfile.mkdtemp(prefix='input-diagnostics-off-progress-',dir=base))
report=dict(identity='n08-input-diagnostics-off-progress/1',status='OPTIONAL_OBSERVER_ISOLATION_AND_CURRENT_CPU_RECORDED_PRODUCTION_UNCHANGED',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),previous=str(previous),contracts=list(map(str,contracts)),gates=gates,windows=windows,cpu=dict(samples=cpu['samples'],recordedDurationMs=cpu['recordedDurationMs'],sampledMs=cpu['sampledMs'],owners=cpu['owners'],hotNodes=hot),productionUnchanged=spec['sources'],
 findings=[
  'Audited ordinary diagnostic builder chain: it enables animation GPU timer queries, renderer/host/Worker stage hooks and native --trace-compound-cost. These are not ordinary product defaults. Built the same restored production baseline using the direct engine-profile builder with only full commit collection, runtime progress scalars and an unstarted draw observer definition. Kept original composed marker/capturePage wrapper, all120 inputs,600warmup,geometry,quality,budgets,ledger,audio and13process retirement.',
  'Derived collector omits only optional trace start/report and optional stage-file assertions; asserts actual optional globals undefined and native command line has no compound-cost flag. No empty/fabricated diagnostic reports. Original latency analyser verifies actualPNG/sequence/ledger/lifecycle and all five negative controls for both windows. Production files unchanged; candidate visibility plan remains withdrawn.',
  'Without optional diagnostic hooks: P50/P95=87.09795/123.6908ms FAIL100ms,1552commits. Adjacent original diagnostic control P95=111.7592ms alsoFAIL. Sequential runs do not estimate a causal overhead or prove that disabling diagnostics worsens latency. The result does not support optional profiling overhead as the principal explanation. Required commit ledger and pixel observer costs remain included; this is still a narrow measured upper bound,not uninstrumented physical input.',
  'Separate same-build renderer V8 CPU profile at1000us:11193samples over15911.299ms, all120input/pixel/lifecycle checks pass, sampled inputP95129.3146msFAIL. GPU/stage/native optional tracing remains absent. No simultaneous build/analysis during either capture.',
  'Exclusive source-bound sample weights: renderer1174.529ms,numericcache780.361ms,privatepublication696.643ms,controllerfence665.690ms,maindrawstate602.285ms;idle3274.026ms,program2053.412ms,GC779.824ms retained. Receive callback self511.660ms and nested private-freeze samples remain visible. getError parent stacks include original main completion fence and main-state constructor/finish; prior error-consolidation trial already failed ordinary benefit, so this is not justification to remove or repeat validation changes. Weights are sampled attribution,not exact CPU duration or causal input delay.',
  'No performance acceptance or roadmap completion advanced. Original flicker-free composition, two prechecks,DYNAMIC_READ,complete validation and all deferred listening/admin/device work remain.'
 ],next='Keep the diagnostics-off ordinary collector for performance comparisons and isolate extra diagnostics in separate captures. The no-flicker product baseline remains unchanged. Inspect current MessagePort admission/publication and per-frame resource/actor-selection work together with input-to-committed-frame timing before selecting another implementation; compare existing failed private-copy/ownership and static-plan trials first. Do not repeat GL-check consolidation, timer priority, WASM or static-matrix microtrials solely from hot sample names. N08-02 still needs an actual production improvement and stable100ms/fullframe16.7ms qualification.',limitations=['N08-02 IMPLEMENTING; all three acceptance statuses NOT_RUN;20/27DONE.','No physical-input/scanout/fullpreset/DPI/repetition qualification.'],hashes=hashes)
result=out/'result.json';result.write_bytes((json.dumps(report,ensure_ascii=False,indent=2)+'\n').encode())
planpath=root/'docs/development/ENGINE-PLAN.json';plan=read(planpath);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
shutil.copyfile(planpath,out/'ENGINE-PLAN.before.json');task['evidence'].append(result.relative_to(root).as_posix())
task['implementation']['completed'].append('分离可选诊断与普通输入基线：直接普通构建仅保留完整提交ledger/进度标量和像素观察，实际断言GPU/阶段追踪全局不存在、原生进程无compound-cost参数；原120输入/600预热/PNG/序列/音频/13进程退出与5负控均通过。关闭可选诊断P95 123.6908ms仍FAIL100ms，对照带诊断111.7592ms也FAIL；顺序运行不证明开销因果，不能据此归因诊断工具。另采同构建CPU11193样本/15911.299ms，P95 129.3146msFAIL，原检查通过。源码映射显示主绘制/数值缓存/私有发布/主fence与状态检查仍占样本，接收回调自身511.660ms；保留idle/program/GC及限制，不据热点名称重复已失败的GL合并/静态矩阵/WASM试点。生产保持逐字节恢复基线，输入优化未完成。')
task['implementation']['remaining'][0]=report['next']+' 原试听/管理员终端暂缓不变。'
planpath.write_bytes((json.dumps(plan,ensure_ascii=False,indent=2)+'\n').encode());print(json.dumps(dict(result=str(result),files=len(hashes),gates=len(gates))))
