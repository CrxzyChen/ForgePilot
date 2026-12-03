"""Current CPU attribution, explicit profiler limits and rejected private dispatch trial."""
import datetime,hashlib,json,pathlib,statistics,tempfile
root=pathlib.Path.cwd();base=root/'artifacts/engine-product/N08';hashes={};seen=set();captured=[]
def read(p):return json.loads(pathlib.Path(p).read_text(encoding='utf8'))
def sha(p):
    with pathlib.Path(p).open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
contract=root/'docs/development/contracts/N08-PRIVATE-CHILD-PROOF.json';spec=read(contract);source=spec['sources'][0];candidate=pathlib.Path(source['snapshot']).with_name('candidate-native-runtime-publication.ts')
aliases={(source['path'],sha(candidate)):str(candidate)}
def bind(p,expected=None):
    p=pathlib.Path(p).resolve();key=str(p);actual=hashes.get(key) or sha(p)
    if expected is not None and actual!=expected:
        frozen=aliases.get((key,expected));assert frozen,(key,expected,actual);assert sha(frozen)==expected;hashes[frozen]=expected
        row=dict(original=key,sha256=expected,capturedAs=frozen)
        if row not in captured:captured.append(row)
        return pathlib.Path(frozen)
    hashes[key]=actual;return p
def bound(p):
    p=bind(p);r=read(p)
    if p in seen:return r
    seen.add(p)
    for kind in ('hashes','sourceHashes','artifactHashes','projectHashes'):
        for name,h in r.get(kind,{}).items():
            q=bind(name,h)
            if q.name=='prepared.json':bound(q)
    return r
def gate(p,count):
    g=bound(p);assert g['status']=='PASS' and not g['failures'] and not g['skips'] and not g['changedInputs'];assert len(g['cases'])==count and all(c['status']=='PASS' for c in g['cases']);return g
previous=base/'effects-current-queue-progress-lqp78dl_/result.json';bind(previous)
current=root/'docs/development/contracts/N08-EFFECTS-CURRENT-CPU.json';c=bound(current)
for p,h in c['sourceHashes'].items():bind(p,h)
map_path=base/'input-capture-page-prepared-D6ITEQ/capture-iMx2k1/native-wait-callback-map.json';mapped=bound(map_path)
assert abs(sum(r['exclusiveCacheMs'] for r in mapped['rows'])-47.77299914550772)<1e-6
folder=base/'input-capture-page-prepared-D6ITEQ/capture-EXOvqA';raw=read(bind(folder/'result.json'));assert raw['status']=='PASS' and len(raw['inputs'])==120 and raw['retirement']==dict(checked=13,alive=[])
assert raw['webglContext']['preserveDrawingBuffer'] and not raw['webglContext']['desynchronized']
cpu_gate=root/'artifacts/engine-functional/N08/effects-current-cpu/run-H83yNF/result.json';gate(cpu_gate,1);bound(folder.parent/'prepared.json')
fence=bound(folder/'fence-callback-analysis.json');cpu=bound(folder/'cache-task-cpu-analysis.json');pub=bound(folder/'input-publication-waits-analysis.json')
assert len(fence['negativeControls'])==9 and len(cpu['negativeControls'])==4 and len(pub['negativeControls'])+len(pub['originalNegativeControls'])==37
assert cpu['samples']==6866 and len(cpu['timestampAnomalies'])==66 and len(cpu['excludedFences'])==1
assert cpu['observedCacheWaitMs']>=cpu['sampledCacheWaitMs'] and len(fence['unassociatedNativeTasks'])==2
check=root/'artifacts/engine-functional/N08/private-child-proof/run-EPC0f8/result.json';g=gate(check,7)
work=g['cases'][0]['details'];assert work['completeValuesEqual'] and work['hostClosed'] and work['snapshots']==137 and work['original']==work['candidate']
timing_path=next(pathlib.Path(p) for p in g['artifactHashes'] if p.endswith('receiver-timing.json'));timing=read(bind(timing_path));rows=timing['rounds'][timing['warmupRounds']:];assert len(timing['rounds'])==12 and timing['warmupRounds']==2
before=statistics.median(r['originalMs'] for r in rows);after=statistics.median(r['candidateMs'] for r in rows);percent=100*(before-after)/before;assert percent<10
assert sha(source['path'])==source['sha256'];bind(source['snapshot'],source['sha256']);bind(candidate);bind(contract)
for name in ('capture-effects-current-cpu.mjs','analyze-current-cache-task-cpu.mjs','check-private-child-proof.mjs'):bind(root/'scripts/engine-product'/name)
# Bind unchanged upstream analysis and the exact adaptations for reproducibility.
for name in ('capture-cache-task-cpu.mjs','analyze-cache-task-cpu.mjs','check-private-cycle-path-delta.mjs'):bind(root/'scripts/engine-product'/name)
for pattern in ('effects-current-cpu-*.log','private-child-proof-*.log','effects-current-callback-map.log'):
    for p in base.glob(pattern):
        if p.name!='effects-current-cpu-record.log':bind(p)
bind(base/'effects-current-cpu-contract-before-source-list.json');bind(pathlib.Path(__file__))
record=dict(identity='n08-effects-current-cpu-progress/1',status='CURRENT_CPU_ATTRIBUTION_VALIDATED_PRIVATE_CHILD_PROOF_REJECTED_RESTORED',qualification='NOT_RUN',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),previous=str(previous),noProfilerCallbacks=dict(path=str(map_path),rows=mapped['rows']),cpu=dict(gate=str(cpu_gate),raw=str(folder/'result.json'),analysis=str(folder/'cache-task-cpu-analysis.json'),samples=cpu['samples'],profileWindowMs=(cpu['profileEnd']-cpu['profileStart'])/1000,observedCacheWaitMs=cpu['observedCacheWaitMs'],sampledCacheWaitMs=cpu['sampledCacheWaitMs'],timestampAnomalies=cpu['timestampAnomalies'],unattributedProfileMs=cpu['unattributedProfileMs'],excludedFences=cpu['excludedFences'],unassociatedNativeTasks=fence['unassociatedNativeTasks'],groupedSelf=cpu['groupedSelf'],input=raw['measurement']['input'],retirement=raw['retirement']),trial=dict(contract=str(contract),gate=str(check),cases=g['cases'],timing=str(timing_path),rounds=12,warmupRounds=2,beforeMedianMs=before,candidateMedianMs=after,improvementPercent=percent,requiredImprovementPercent=10,decision='REJECTED_AND_EXACTLY_RESTORED',candidateSnapshot=str(candidate),restoredSha256=sha(source['path']),extendedTiming='NOT_RUN: inherited checker ran12rounds/2warmup instead of the contract planned21/3. This shorter preliminary screen shows no benefit; no favorable claim or adoption. Planned extended timing and ordinary windows were stopped.',ordinaryInputTrial='NOT_RUN'),capturedSourceBindings=captured,limitations=['CPU profiling is diagnostic and perturbs timing; diagnostic inputP95141.2824msFAIL is retained and cannot replace ordinary measurements.','Of455.568ms sampled cache-wait weight,211.318ms is(program),42.488ms ismark and24.889ms isGC. Do not attribute program to native ownership or pretend marker cost is production work.','Mapped private ownership65.532ms self weight is an estimate; inclusive receive141.671ms and React38.536ms overlap ancestors and must not be summed as disjoint CPU.','Current no-profiler callback map is a separate875.7ms window, not a paired causal comparison with the CPU capture.','Initial capture failedbeforelaunch because contract sources list was missing; corrected before capture and original contract/log retained. First analyzer invocation preceded fence-analysis completion and failedENOENT; successful rerun uses completed analysis, not a recapture.','Trial contract described5original cases and21rounds/3warmup; actual inherited checker contains6semantic cases plus timing andran12rounds/2warmup. Actual coverage and shorter unsuccessful preliminary screen are reported; no acceptance criterion is declared satisfied by reduced sampling.','All production sources in the frozen current contract match after restoration. Fixed visible UI presenter, preserved synchronized WebGL,RAF-only and0/4ms scheduler remain unchanged; no new temporal flicker qualification.'],next=['Ownership remains a major source-mapped cost but tested recursive-call shortcut did not improve complete receiver throughput. Do not repeat rejected cycle,collection or generic field-delta changes blindly.','Prioritize a measured end-to-end reduction of publication admission or candidate-frame scheduling; keep all isolation and validation obligations. Full N08-02 matrix and input stability remain unfinished.','Owner listening and elevated heap sampling deferrals unchanged; no install or publication.'],hashes=hashes)
out=pathlib.Path(tempfile.mkdtemp(prefix='effects-current-cpu-progress-',dir=base))/'result.json';out.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
p=root/'docs/development/ENGINE-PLAN.json';plan=read(p);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02');assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('当前无CPU采样窗口的JS等待映射到消息接收23.488ms及React同步更新14.661ms；补当前16输入时钟括号CPU诊断，6866样本/66时间异常显式保留，1歧义栅栏排除/2原生任务未关联，9原生+4CPU+37发布负控通过，完整120输入及13进程回收。样本缓存等待455.568ms中私有深层所有权self65.532ms，但(program)211.318ms、mark42.488ms不可冒认为业务CPU；诊断输入P95141.2824msFAIL保留。针对已证明子对象的递归入口前置跳过试验，136实际Tick/137状态完整一致及6语义+1计时用例通过；继承检查器实际12轮/2热身的初筛中位原84.324ms、候选84.395ms，无改善，未进入合同计划21轮扩展或普通输入，已精确恢复源码。合同原写5用例/21轮与实际覆盖差异明确记录，不宣称性能资格通过。')
task['implementation']['remaining'][0]='保留副作用定向订阅、固定UI画布、同步保留WebGL和0/4ms RAF-only调度；新CPU定位显示私有所有权是明确源码热点，但已证明子节点调用跳过无收益已恢复。继续面向实际发布接收/候选帧调度降低端到端工作，避免重复已拒绝微优化；普通输入稳定性、完整帧/GPU/剖面重复/DPI/内存资格仍待验。CPU采样中未归因(program)、标记开销和时间异常不能冒充可节省业务耗时；听音和管理员堆采样暂缓不变。'
p.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8');print(json.dumps(dict(result=str(out),bindings=len(hashes),trial='REJECTED_AND_RESTORED',improvementPercent=percent)))
