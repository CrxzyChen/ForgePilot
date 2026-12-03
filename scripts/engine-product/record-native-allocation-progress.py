"""Bind native attribution, allocation sampling and the finite-scan ordinary trial."""
import datetime
import hashlib
import json
import pathlib
import sys
import tempfile

root=pathlib.Path.cwd();base=root/'artifacts/engine-product/N08';hashes={};aliases=[];cache={}
def read(p):return json.loads(pathlib.Path(p).read_text(encoding='utf8'))
def sha(p):
    p=pathlib.Path(p).resolve()
    if p not in cache:
        with p.open('rb') as f:cache[p]=hashlib.file_digest(f,'sha256').hexdigest()
    return cache[p]
spec=read(root/'docs/development/contracts/N08-INSTANCE-FINITE-LOOP.json')
def bind(p,expected=None):
    p=pathlib.Path(p).resolve();actual=sha(p)
    if expected is not None and actual!=expected:
        assert str(p)==spec['source'],(str(p),expected,actual)
        saved=(pathlib.Path(spec['snapshot']) if expected==spec['sourceSha256'] else base/'instance-finite-loop-check-xFOqwo/candidate.ts')
        assert sha(saved)==expected,(str(p),expected,actual)
        alias=dict(originalPath=str(p),expectedSha256=expected,snapshot=str(saved))
        if alias not in aliases:aliases.append(alias)
        hashes[str(saved)]=expected
        return p
    hashes[str(p)]=actual;return p
def bound(p):
    p=bind(p);data=read(p)
    for key in ('hashes','sourceHashes','artifactHashes','projectHashes'):
        for name,h in data.get(key,{}).items():bind(name,h)
    return data
def gate(p,passed=True):
    data=bound(p);assert data['status']==('PASS' if passed else 'FAIL')
    assert len(data['cases'])==1 and not data['skips'] and not data['changedInputs']
    assert len(data['failures'])==(0 if passed else 1)
    return data

clock_folder=base/'input-capture-page-prepared-D6ITEQ/capture-MawbvU'
clock=bound(clock_folder/'native-thread-clock-analysis.json')
assert clock['threadClockStatus']=='FAIL' and len(clock['threadClockAnomalies'])==38 and len(clock['controls'])==8
allocation_folder=base/'input-capture-page-prepared-8MkMjF/capture-pWhM3S'
allocation=bound(allocation_folder/'renderer-allocation-analysis.json');allocation_input=bound(allocation_folder/'input-latency-analysis.json')
gate(root/'artifacts/engine-functional/N08/renderer-allocation-window/run-hEpTKi/result.json')
assert allocation['samples']==9503 and allocation['nodes']==627 and not allocation['samplesWithoutTreeNode'] and len(allocation['controls'])==8
assert len(allocation_input['negativeControls'])==5 and allocation['retirement']==dict(checked=13,alive=[])
failure=bound(base/'input-capture-page-prepared-8MkMjF/capture-dPqXlt/result.json')
gate(root/'artifacts/engine-functional/N08/renderer-allocation-stacks/run-T1UYXP/result.json',False)
failed_retirement=bound(base/'input-capture-page-prepared-8MkMjF/capture-dPqXlt/failed-retirement.json')
assert len(failure['inputs'])==116 and failure['failedRuntime']['hostScheduleOverload']['initialDebtNs']==342704592
assert failed_retirement['checked']==13 and not failed_retirement['alive']
local=bound(base/'instance-finite-loop-check-xFOqwo/analysis.json')
gate(root/'artifacts/engine-functional/N08/instance-finite-loop/run-ns6Q4I/result.json')
assert local['candidateDecision']=='ELIGIBLE_FOR_ORDINARY_TRIAL'
gpu=gate(root/'artifacts/engine-functional/R15/studio-instancing-gpu/run-9JGdN8/result.json')
assert len(gpu['cases'][0]['details']['branches'])==14 and len(gpu['cases'][0]['details']['allocationFailures'])==2
control=bound(base/'input-capture-page-prepared-8MkMjF/capture-IDPC9c/input-latency-analysis.json')
gate(root/'artifacts/engine-functional/N08/input-diagnostics-off/run-kHEwmD/result.json')
assert len(control['negativeControls'])==5
candidates=[]
for arg in sys.argv[1:]:
    folder=pathlib.Path(arg).resolve();a=bound(folder/'input-latency-analysis.json');raw=bound(folder/'result.json')
    assert len(a['negativeControls'])==5 and raw['retirement']==dict(checked=13,alive=[])
    matched=[]
    for p in (root/'artifacts/engine-functional/N08/input-diagnostics-off').glob('*/result.json'):
        data=read(p)
        if str(folder/'result.json') in data.get('artifactHashes',{}):matched.append(p)
    assert len(matched)==1;gate(matched[0]);bound(folder.parent/'prepared.json')
    candidates.append(dict(raw=str(folder/'result.json'),gate=str(matched[0]),p95Ms=a['upperBoundMs']['p95'],negativeControls=a['negativeControls'],retirement=raw['retirement']))
assert candidates
eligible=len(candidates)==2 and all(c['p95Ms']<=100 and c['p95Ms']<=control['upperBoundMs']['p95']+5 for c in candidates)
assert sha(spec['source'])==(sha(base/'instance-finite-loop-check-xFOqwo/candidate.ts') if eligible else spec['sourceSha256'])
for name in ('N08-NATIVE-THREAD-CLOCK.json','N08-RENDERER-ALLOCATION-STACKS.json','N08-RENDERER-ALLOCATION-WINDOW.json','N08-INSTANCE-FINITE-LOOP.json','N08-INSTANCE-FINITE-LOOP-ORDINARY.json'):
    bound(root/'docs/development/contracts'/name)
for name in ('analyze-native-thread-clock.py','capture-renderer-allocation-stacks.mjs','capture-renderer-allocation-window.mjs','analyze-renderer-allocation-stacks.mjs','check-instance-finite-loop.mjs'):
    bind(root/'scripts/engine-product'/name)
bind(__file__);bind(spec['source']);bind(spec['snapshot']);bound(base/'instance-finite-loop-restoration.json')
for pattern in ('native-thread-clock-*','renderer-allocation-*.log','renderer-allocation-*.mjs','renderer-allocation-contract-before-build-correction.json','instance-finite-loop-*.log'):
    for p in base.glob(pattern):
        if p.is_file():bind(p)
types=base/'instance-finite-loop-types.log';assert not types.read_text(encoding='utf8').strip()
invariant=read(root/'docs/development/contracts/N08-NATIVE-THREAD-CLOCK.json')['sourceHashes']
for p,h in invariant.items():assert sha(p)==h;bind(p,h)
record=dict(identity='n08-native-allocation-progress/1',status='FINITE_SCAN_RETAINED_AFTER_LOCAL_AND_ORDINARY_CHECKS' if eligible else 'FINITE_SCAN_REJECTED_ORDINARY_CRITERIA_AND_EXACTLY_RESTORED',qualification='NOT_RUN',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    nativeClock=dict(analysis=str(clock_folder/'native-thread-clock-analysis.json'),threadStatus='FAIL',anomalies=38,stableDurationMs=clock['stableDurationMs'],gcEnclosures=clock['gcEnclosures'],cachePartition=clock['sourceStableCachePartition']),
    allocations=dict(analysis=str(allocation_folder/'renderer-allocation-analysis.json'),samples=allocation['samples'],nodes=allocation['nodes'],durationMs=allocation['stableDurationMs'],estimatedSelfBytes=allocation['estimatedSelfBytes'],estimatedSampleBytes=allocation['estimatedSampleBytes'],unassignedSampleBytes=allocation['unassignedSampleBytes'],direct=allocation['direct'][:16],nearestStudioAncestor=allocation['nearestStudioAncestor'][:16]),
    failedFullSampling=dict(raw=str(base/'input-capture-page-prepared-8MkMjF/capture-dPqXlt/result.json'),inputs=116,overloadDebtNs=342704592,retirement=failed_retirement),local=local,ordinaryControlP95Ms=control['upperBoundMs']['p95'],ordinaryCandidates=candidates,
    retained=eligible,productionSource=str(spec['source']),productionSha256=sha(spec['source']),unchangedPresentationSources=invariant,snapshotAliases=aliases,
    checks=dict(nativeClockControls=8,allocationControls=8,originalInputControlsPerRun=5,gpuBranches=14,gpuAllocationFailures=2,localNonfiniteCasesPerImplementation=60),
    limitations=['Thread-clock inconsistency is preserved; no exact native CPU/wait subtraction or cause claimed. Wall scopes remain diagnostic only.','Allocation weights are cumulative sampled traffic, not retained heap or exact GC causality. Allocation sample and tree self totals differ523000bytes, recorded separately; no missing node IDs.','Local85.9percent allocation/64.7percent call-time reductions do not imply equal full-frame or input improvement. FullN08qualification and physical scanout/flicker verification remain separate.','Full-window allocation capture failed; first20sampling/full120input capture passed. Original failure, initial stale-build rejection and analyzer binding failure are retained.'],hashes=hashes)
out=pathlib.Path(tempfile.mkdtemp(prefix='native-allocation-progress-',dir=base))/'result.json'
out.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix())
summary='补充分配调用栈：前20输入1.981秒采样9503条/627节点，累计分配树估计625.03MB、样本625.55MB，零缺失节点，非驻留内存；原120输入/5负控/13进程回收通过。原全程采样第116输入Tick1525欠账342.7ms暂停FAIL完整保留，未放宽100ms保护。旧trace的38条线程时钟异常拒绝CPU相减；墙钟GC69.92ms中帧准备/RAF36.223ms、反序列化4.815ms，不能当作垃圾分配来源。实例记录数值some调用成为可验证热点：真实Electron局部完整调用分配减少85.88%、中位23.5降8.3ms，原/新各60非有限值、自定义/子类/负零控制及真实GPU14类行为/2分配失败通过。'
numbers='/'.join(f"{c['p95Ms']:.4f}" for c in candidates)
summary+=f'普通对照P95={control["upperBoundMs"]["p95"]:.4f}ms，候选{numbers}ms；'+('两轮符合预定100ms及相邻对照非退步标准，保留单文件索引扫描。' if eligible else '未满足预定普通标准，候选已归档并精确恢复生产。')
summary+='固定可见UI、保留WebGL缓冲、0/4ms及RAF-only未变；无完整性能或物理不闪烁资格声明。'
task['implementation']['completed'].append(summary)
task['implementation']['remaining'][0]=('保留已验证实例有限值索引扫描，继续优先处理已测量的分配/帧准备热点，' if eligible else '实例有限值索引扫描虽局部减少分配但普通标准未过，保持恢复版本，')+'不得依据some/native采样或GC包围范围冒认精确CPU占比。动画资源key、可见性和帧准备仍有累计分配；先测完整调用收益，避免重做已拒绝缓存。保持固定UI画布、preserveDrawingBuffer及RAF-only调度；完整N08矩阵、稳定输入/内存资格、听音及管理员堆采样待完成。'
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(out),retained=eligible,bindings=len(hashes),controlP95=control['upperBoundMs']['p95'],candidateP95=[c['p95Ms'] for c in candidates])))
