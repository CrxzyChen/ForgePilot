"""Seal scoped diagnostics and keep ordinary performance qualification pending."""
import datetime, hashlib, json, pathlib, tempfile
root=pathlib.Path.cwd();base=root/'artifacts/engine-product/N08';hashes={};seen=set()
def read(p): return json.loads(pathlib.Path(p).read_text(encoding='utf8'))
def sha(p):
    with pathlib.Path(p).open('rb') as f: return hashlib.file_digest(f,'sha256').hexdigest()
def bind(p,expected=None):
    p=pathlib.Path(p).resolve();actual=hashes.get(str(p)) or sha(p)
    assert expected is None or actual==expected,(str(p),expected,actual)
    hashes[str(p)]=actual;return p
def bound(p):
    p=bind(p);r=read(p)
    if p in seen:return r
    seen.add(p)
    for key in ('hashes','sourceHashes','artifactHashes','projectHashes'):
        for name,h in r.get(key,{}).items():
            q=bind(name,h)
            if q.name=='prepared.json':bound(q)
    return r
def gate(p):
    g=bound(p);assert g['status']=='PASS' and len(g['cases'])==1 and g['cases'][0]['status']=='PASS'
    assert not g['failures'] and not g['skips'] and not g['changedInputs'];return g

stage_folder=base/'studio-engine-profile-prepared-bjERlG/capture-hKzpIt'
stage_contract=root/'docs/development/contracts/N08-CURRENT-OUTPUT-ACQUISITION-STAGES.json';bound(stage_contract)
stage=bound(stage_folder/'output-acquisition-analysis.json');stage_gate=root/'artifacts/engine-functional/N08/current-output-acquisition/run-KRdFfi/result.json';sg=gate(stage_gate)
bound(stage_folder.parent/'prepared.json')
assert len(stage['negativeControls'])==8 and len(stage['originalClockNegativeControls'])==12
assert stage['counts']==dict(begun=3654,evicted=3526,failed=0,active=[])
assert stage['groups']['newOutput']['rows']==33 and stage['groups']['reusedOutput']['emptyRequests']==95
assert stage['gpuRetirement']==dict(created=3659,deleted=3659,pending=0,active=False,disposed=True)
folder=base/'input-capture-page-prepared-D6ITEQ/capture-MawbvU'
contract=root/'docs/development/contracts/N08-NATIVE-EXECUTION-CPU.json';bound(contract)
gp=root/'artifacts/engine-functional/N08/native-execution-cpu/run-h8eLWW/result.json';cg=gate(gp);bound(folder.parent/'prepared.json')
raw=bound(folder/'result.json');assert len(raw['inputs'])==120 and raw['retirement']==dict(checked=13,alive=[])
assert raw['webglContext']['preserveDrawingBuffer'] and not raw['webglContext']['desynchronized']
fence=bound(folder/'fence-callback-analysis.json');native=bound(folder/'native-message-tasks-analysis.json');cpu=bound(folder/'cache-task-cpu-analysis.json')
combined=bound(folder/'native-execution-cpu-analysis.json');steady=bound(folder/'native-execution-steady-analysis.json')
all_callbacks=bound(folder/'native-execution-all-callback-map.json');program_callbacks=bound(folder/'native-execution-program-callback-map.json')
for name in ('all','program'):bound(folder/f'native-execution-{name}-callbacks.json')
assert [len(r['negativeControls']) for r in (fence,native,cpu,combined)]==[9,5,4,7]
assert len(steady['controls'])==4 and len(combined['anomalies'])==4 and not fence['excludedFences'] and len(fence['unassociatedNativeTasks'])==1
assert combined['samples']==2415 and raw['measurement']['input']['budget']=='FAIL'
assert abs(sum(r['exclusiveCacheMs'] for r in all_callbacks['rows'])-116.55999926757872)<1e-6
assert abs(sum(r['exclusiveCacheMs'] for r in program_callbacks['rows'])-44.292999389648436)<1e-6
scripts=('output-acquisition-stage-observer.ts','check-output-acquisition-stage-observer.mjs','prepare-current-output-acquisition.mjs','capture-current-output-acquisition.mjs','analyze-current-output-acquisition.py','capture-native-execution-cpu.mjs','analyze-native-execution-cpu.py','analyze-native-execution-steady.py')
for name in scripts:bind(root/'scripts/engine-product'/name)
for dirname in ('native-execution-analysis-cb2h3pvu','native-execution-callbacks-gr6d9m59'):
    for p in (base/dirname).iterdir():
        if p.is_file():bind(p)
for pattern in ('current-output-acquisition-*.log','output-acquisition-*.log','native-execution-*.log'):
    for p in base.glob(pattern):
        if p.name not in ('native-execution-record.log','native-execution-final.log'):bind(p)
bind(base/'output-acquisition-analyzer-before-zero-request-fix.py')
bind(pathlib.Path(__file__))
previous=base/'current-main-gpu-phase-progress-6kp5s36x/result.json';bind(previous)
record=dict(identity='n08-native-execution-progress/1',status='ACQUISITION_STAGES_AND_SAME_CLOCK_NATIVE_SCOPES_MEASURED',qualification='NOT_RUN',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),previous=str(previous),
    outputAcquisition=dict(contract=str(stage_contract),gate=str(stage_gate),raw=str(stage_folder/'result.json'),analysis=str(stage_folder/'output-acquisition-analysis.json'),counts=stage['counts'],groups=stage['groups'],fullWindow=stage['fullWindow'],hardware=stage['hardware'],gpuRetirement=stage['gpuRetirement'],negativeControls=stage['negativeControls'],originalClockNegativeControls=stage['originalClockNegativeControls'],retirement=stage['retirement']),
    nativeExecution=dict(contract=str(contract),gate=str(gp),raw=str(folder/'result.json'),analysis=str(folder/'native-execution-cpu-analysis.json'),stableAnalysis=str(folder/'native-execution-steady-analysis.json'),samples=combined['samples'],originalProgram=steady['originalProgram'],originalCache=steady['originalCache'],stableBoundsUs=steady['stableBoundsUs'],stableDurationMs=steady['stableDurationMs'],stableGroups=steady['stableGroups'],stableCache=steady['stableCache'],profilerStartupDevToolsSpan=steady['profilerStartupDevToolsSpan'],callbacks=all_callbacks['rows'],programCallbacks=program_callbacks['rows'],timestampAnomalies=combined['anomalies'],unattributedProfileMs=combined['unattributedProfileMs'],excludedFences=fence['excludedFences'],unassociatedNativeTasks=fence['unassociatedNativeTasks'],negativeControls={name:r['negativeControls'] for name,r in [('fence',fence),('message',native),('cpu',cpu),('crossPartition',combined)]},stableChecks=steady['controls'],input=raw['measurement']['input'],retirement=raw['retirement']),
    retainedProductionChange=False,
    checks=dict(observerFakeClockCases=10,observerLog=str(base/'output-acquisition-observer-check-validated.log'),stageCollectorCases=sg['cases'],nativeCollectorCases=cg['cases']),
    failures=[dict(kind='diagnostic_observer_initial_node_strip_only_error',log=str(base/'output-acquisition-observer-check.log'),resolution='Explicit constructor field replaces unsupported parameter property; validated10fakeclockcases.'),dict(kind='analysis_initial_zero_request_rejection',snapshot=str(base/'output-acquisition-analyzer-before-zero-request-fix.py'),log=str(base/'output-acquisition-zero-request-reproduction.log'),resolution='Real no-pending path includes95zero-request acquisitions. Corrected analyzer admits nonnegative counts and explicitly reports emptyRequests; no positive reuse claim or discarded rows.'),dict(kind='diagnostic_input_budget',p95Ms=raw['measurement']['input']['p95UpperBoundMs'],budget='FAIL',ordinaryQualification='NOT_RUN')],
    findings=['New-output CPU terminal33acquisitions mean3.015ms/P954ms: certificate_submit1.027msmean, deformation_submit0.970ms, admission0.470ms,certificate_read0.448ms. Earlier3526completedrows evicted;95terminalzero-request returns are not95usefuloutputcachehits. Yieldwaitmean10.561ms is not GPUexecution time.',
    'Current full4200callback diagnostic on actualRTX3060Laptop: native59.9993Hz,simP955.1887ms,callbackCPU P9512.4ms,cadenceP9550ms. Diagnostic overhead and unequal cohorts prevent comparing this as a candidate/control improvement.',
    'Same-window CPU2415samples/first8inputs plusfull120inputs. Original(program)cacheweight308.007ms includes a174.922ms DevToolsSession span whollyinsideProfiler.start brackets. This is profiler startup scope, not production work; original untrimmed data retained.',
    'Stable1125.683ms supplementary window:cachewaitunion265.313ms,callbackresidual116.560ms,explicitdecode38.739ms,GC12.419ms,layoutpaint36.482ms,otherbrowser35.299ms. These are cumulativewall scopes,notoneinput latency. GC/deserialize are not the largest observed class.',
    'Stable(program)cacheweight131.101ms containsbrowserlayoutpaint35.428ms,otherbrowser34.432ms,callbackresidual44.293ms; only0.105ms sampledprogram alignswithdecode because decode is largelyweightedundergetter/JSsamples. Program alone is not allnativeexecution.',
    'Source-mapped stablecallbackenclosures:runtime-portreceive65.543ms,Reactrootmicrotask35.528ms,RAF7.634ms. Programsubsetwithinreceive17.055ms andReact16.152ms doesnotidentify a specific native builtin. Continue narrow call-site measurement before changing validation.',
    'No production optimization adopted from diagnostic counts. Historical uniform caching already failed ordinary latency acceptance; do not repeat it merely because certificate submission is measured. Fixedpresenter,preserved synchronizedWebGL,RAF-onlyand0/4msmax2tasks unchanged.'],
    visual=dict(path=str(stage_folder/'workbench.png'),inspection='Complete Studio shell and neutral scene visible, paused6973/combined6972. Static image doesnot prove temporal flicker absence.'),
    limitations=stage['limitations']+combined['limitations']+steady['limitations'],next=['Measure bounded native builtin/self work within receive andReact enclosures, separating diagnostic protocol overhead from product work. Do not treat callback or(program)scope as exact native self time.','Only retain a new production change after relevant correctness/lifecycle checks and ordinary samebudget input candidate/control/repeat show benefit. FullN08qualification remains pending.','Listening and administratorheap deferrals unchanged; no install/package/publication.'],hashes=hashes)
out=pathlib.Path(tempfile.mkdtemp(prefix='native-execution-progress-',dir=base))/'result.json'
out.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
path=root/'docs/development/ENGINE-PLAN.json';plan=read(path);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('新增输出获取分段实际4200回调诊断：3654次获取、末128保留，其中33新输出CPU均值3.015ms/P954ms，证书提交1.027ms、变形提交0.970ms、证书读取0.448ms；另95次为空请求，不能冒充有效缓存命中。10观察器用例、8分段负控及12原时钟负控通过，3659查询/13进程全部回收。补同窗口CPU/解码/GC/浏览器诊断，2415样本、4时间异常保留，原(program)308.007ms中174.922ms对应Profiler.start括号内DevTools调用。完整原始数据保留，稳定1125.683ms补充范围的缓存等待265.313ms中回调116.560ms、解码38.739ms、GC12.419ms、布局绘制36.482ms；回调映射到消息接收65.543ms、React同步更新35.528ms。9+5+4+7负控及4稳态检查通过，120输入诊断P95102.814msFAIL保留、13进程回收；不冒充普通输入资格。生产源码未变，不闪烁呈现约束保留。')
task['implementation']['remaining'][0]='保持副作用定向订阅、固定UI画布、同步保留WebGL和0/4ms RAF-only调度。排除已识别的CPU采样启动DevTools开销后，缓存等待主要仍在消息接收和React回调范围；继续定位其中未归因原生内置调用，解码/GC并非最大已测类别。新输出提交阶段约2ms但不能据此重试已拒绝uniform缓存或删校验。只在正确性/生命周期及普通输入候选-对照-复测证明收益后保留优化；完整N08矩阵、稳定输入/内存资格与听音/管理员堆采样暂缓不变。'
path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(out),bindings=len(hashes),productionChanged=False,diagnosticInputP95Ms=raw['measurement']['input']['p95UpperBoundMs'])))
