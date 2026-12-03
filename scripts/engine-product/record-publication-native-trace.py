"""Preserve diagnostic budget failure and bind fresh input-specific attribution."""
from pathlib import Path
exec(compile(Path('scripts/engine-product/record-screenshot-observer-control.py').read_text(encoding='utf-8').split('previous=base/')[0],'record-screenshot-observer-control.py','exec'))
previous=base/'input-publication-gate-progress-b8a47yu4/result.json'
receipt=read(bind(base/'input-publication-final-verification.json'));bind(previous,receipt['hashes'][str(previous)]);bound(previous)
contracts=[]
for name in ('N08-PUBLICATION-NATIVE-TRACE','N08-PUBLICATION-INPUT-ANALYSIS','N08-PUBLICATION-INPUT-RELATIVE-CLOCK'):
    path=root/'docs/development/contracts'/f'{name}.json';c=bound(path)
    for source in c['sources']:bind(source['path'],source['sha256'])
    contracts.append(str(path))
gate_path=root/'artifacts/engine-functional/N08/publication-native-trace/run-7GJ1sB/result.json';g=gate(gate_path)
folder=Path(g['cases'][0]['details']['raw']).parent;assert folder.name=='capture-GYSSdx'
raw=bound(folder/'result.json');seal=bound(folder/'browser-task-result.json')
assert raw['status']=='PASS' and len(raw['inputs'])==120 and raw['exit']==dict(code=0,signal=None)
assert raw['retirement']==dict(checked=13,alive=[]) and not raw.get('forcedCleanup')
assert raw['webglContext']['preserveDrawingBuffer'] and not raw['webglContext']['desynchronized']
assert seal['status']=='SEALED' and not seal['dataLossOccurred'] and seal['bytes']<=33554432
reports={}
for name,count in [('input-latency-analysis',5),('input-publication-gate-analysis',8),('current-presentation-queue-analysis',6),('presentation-instances-analysis',10),('retained-browser-queue-analysis',9),('gl-state-query-analysis',8),('gl-state-query-joint-analysis',10),('publication-input-phases-relative',7),('publication-target-wait',5)]:
    r=bound(folder/f'{name}.json');assert len(r['negativeControls'])==count;reports[name]=r
assert len(reports['current-presentation-queue-analysis']['queueNegativeControls'])==8
assert reports['input-latency-analysis']['budget']==raw['inputSummary']['budget']=='FAIL'
assert raw['inputSummary']['p95UpperBoundMs']>100
precision=bound(folder/'publication-clock-precision-audit.json')
assert precision['originalConservationResidualMs']>precision['strictToleranceMs'] and precision['inputRowsIdentical']
assert 'AssertionError' in (base/'publication-native-input-phases.log').read_text(encoding='utf-8-sig')
assert (base/'publication-native-lint.log').read_text(encoding='utf-8-sig').strip()==''
for path in base.glob('publication-native-*.log'):
    if not any(w in path.name for w in ('record','planning','sync','final-verification')):bind(path)
bind(__file__)
phases=reports['publication-input-phases-relative'];wait=reports['publication-target-wait'];native=reports['gl-state-query-analysis'];queue=reports['current-presentation-queue-analysis']
assert phases['inputs']==20 and wait['uncoveredMs']==0
assert native['calls']==4404 and len(native['threadExceedsWall'])==241
mean_phases={k:v['totalMs']/20 for k,v in phases['phases'].items()}
mean_categories={k:sum(v['exclusiveMs'][k] for v in phases['phases'].values())/20 for k in next(iter(phases['phases'].values()))['exclusiveMs']}
record=dict(identity='n08-publication-native-trace-progress/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    status='INPUT_SPECIFIC_NATIVE_BROWSER_AND_PRIOR_FRAME_WAIT_ATTRIBUTED_BUDGET_FAILED',qualification='NOT_RUN',productionChanged=False,
    previous=str(previous),contracts=contracts,gate=str(gate_path),raw=str(folder/'result.json'),traceBytes=seal['bytes'],input=raw['inputSummary'],
    analyses={k:str(folder/f'{k}.json') for k in reports},full120RendererSummary=queue['summary'],
    first20=dict(meanInputToGlPublicationMs=phases['meanMs'],phaseMeanMs=mean_phases,exclusiveMeanMs=mean_categories,targetWaitMeanMs=wait['meanMs'],targetWaitPhaseMeansMs=wait['phaseMeansMs'],uncoveredTargetWaitMs=wait['uncoveredMs']),
    native=dict(calls=native['calls'],totals=native['totals'],negativeClockAnomalies=len(native['threadExceedsWall'])),
    checks=dict(originalPixel=5,publicationGate=8,scalar=6,scheduling=8,instances=10,browser=9,native=8,joint=10,inputPhases=7,targetWait=5,actualInputPixels=120,ownedRetirements=13),
    failures=[dict(reason='Diagnostic input P95 exceeds original100ms budget; collection success is not performance qualification.',p95Ms=raw['inputSummary']['p95UpperBoundMs'],budget='FAIL'),
        dict(reason='Original absolute-clock phase sum exceeded strict1e-7ms conservation tolerance by floating-point cancellation. Separate relative-clock revision keeps every assertion/tolerance and input row; original failure preserved.',log=str(base/'publication-native-input-phases.log'),precisionAudit=str(folder/'publication-clock-precision-audit.json'),residualMs=precision['originalConservationResidualMs'])],
    findings=['Same20inputs mean64.39ms rendererentry-to-GLpublication:27.105beforecommit,21.405commit-to-targetstart,11.385activepreparation,2.385readyRAF,2.035suspendedpreparation,0.075finaltail.',
        'Sameinputintervals GC2.48855ms,deserialize0.9792ms,selectedgetError4.69615ms,otherselectedGL2.00105ms perinput. Scriptremainder27.04805ms includes uninstrumentednative; uncovered21.8302ms is not evidence ofidle/GPU.',
        'All21.405ms targetstartwait mapped:9.6until previousmainfence observedready,0.775afterready;olderframe4.195active,4.075suspended,2.705readyRAF,0.055finaltail. No unassigned gap in this wait cohort.',
        'Full120 scalar rendererentry→commit p50 28.1ms;commit→GLpublication21.3ms;entry→GLpublication49.7ms. These distributions differ from diagnosticfirst20 and quantiles cannot be added.',
        'Reduced screenshot observer does not remove input latency; currentbound guarantees intact. No production/no-flicker changes.'],
    nextAction='Inspect and freeze a candidate for the serialized previous-frame completion / pending-old-frame path, using this fresh input-specific21.405ms breakdown. Prior drawCPUoverlap failure remains rejected; any new trial needs distinct justification and current ordinary gated/control measurements. Preserve bounded ownership, detached snapshots, validation and RAF-only publication. Also retain the27.105ms precommit cost as an independent target, not part ofGLtime.',
    limitations=['Instrumented20-inputcohort only; ordinary repeat qualification,16.7msfullframe,60minute,multi-device and physicalscanout remain NOT_RUN.',
        'Renderer clock begins at runtimeInput call and ends at GLpublication marker; excludes earlierIPC and latercompositing/scanout.',
        'Observedready intervals include polling/scheduling; no hardwareGPU completion or unique command causal attribution.',
        'Production source unchanged; no claim of fresh visual no-flicker acceptance or production speedup.'],hashes=hashes)
out=Path(tempfile.mkdtemp(prefix='publication-native-progress-',dir=base))/'result.json'
with out.open('x',encoding='utf-8') as stream:json.dump(record,stream,ensure_ascii=False,indent=2);stream.write('\n')
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path)
task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('完成发布门控后的新同批输入原生/浏览器归因：完整120实际PNG与13进程退出通过，前20跟踪25,386,542字节无丢失；带诊断P95=106.2592ms超过100ms，保留FAIL。4404原生调用wall252.152ms/thread54.937ms，241时钟异常保留。前20输入从renderer入口到GL发布均值64.39ms，按同一输入拆分提交前27.105ms、提交到目标帧开始21.405ms、实际准备11.385ms、readyRAF2.385ms、挂起准备2.035ms和尾部0.075ms；反序列化0.9792ms/GC2.48855ms/getError4.69615ms，脚本余项并非纯JS。21.405ms全部对应实际实例：上一主帧观察ready前9.6ms、ready后0.775ms，旧帧active4.195ms/挂起4.075ms/RAF2.705ms/尾部0.055ms。旧绝对时钟分析因1.087e-7ms浮点消去残差失败，独立相对原点版本保留原1e-7ms严格断言并通过7负控，输入行完全相同；另5目标等待负控及全部原分析负控通过。生产和防闪烁策略不变，N08资格不升级。')
task['implementation']['remaining'][0]='基于发布门控后的同批输入分解，优先检查目标帧启动前21.405ms的串行关系：上一主帧完成观察9.6ms+检查0.775ms，仍挂起旧帧合计11.03ms。冻结新候选前明确快照/资源所有权、旧帧完成与RAF-only发布约束；历史drawCPUoverlap等失败保持拒绝，不因新观察器自动恢复。新试验须有独立依据、实际生命周期与普通门控/对照测量。另27.105ms提交前成本作为独立目标保留，不能计为GPU；GC/反序列化均非本批主要等待。带诊断120输入P95=106.2592ms预算FAIL仍在，普通重复/16.7ms整帧/全宿主/60分钟/设备资格未完成。'
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(path=str(out),bindings=len(hashes),status=record['status'])))
