"""Source-bound native cache/callback attribution and the rejected delay experiment."""
import datetime, hashlib, json, pathlib, re, shutil, tempfile
root=pathlib.Path.cwd();base=root/'artifacts/engine-product/N08'
read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
sha=lambda p:hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
contract_paths=[root/'docs/development/contracts'/n for n in ['N08-FENCE-CALLBACK-TRACE.json','N08-FIRST-POLL-DELAY.json']]
snapshots=[]
for p in contract_paths:snapshots.extend(read(p)['sources'])
rejected_path=base/'first-poll-delay-rejected-wcpaxqp9/snapshot.json';snapshots.append(read(rejected_path))
for name,snapshot in [('analyze-fence-callback-trace.py','fence-callback-analyzer-before-poll-boundary.py'),('analyze-fence-poll-callbacks.py','fence-poll-callbacks-before-start-boundary.py')]:
    p=base/snapshot;snapshots.append(dict(path=str(root/'scripts/engine-product'/name),snapshot=str(p),sha256=sha(p)))
hashes={};substitutions=[]
def bind(p,expected=None):
    p=pathlib.Path(p).resolve();actual=sha(p)
    if expected is not None and actual!=expected:
        row=next((r for r in snapshots if pathlib.Path(r['path']).resolve()==p and r['sha256']==expected and 'snapshot' in r),None)
        assert row,(str(p),actual,expected)
        substitutions.append(dict(source=str(p),snapshot=row['snapshot'],sha256=expected));p=pathlib.Path(row['snapshot']);actual=sha(p)
    assert expected is None or actual==expected
    hashes[str(p)]=actual;return p
def bound_json(p):
    r=read(bind(p))
    for field in ['hashes','sourceHashes','artifactHashes','projectHashes']:
        for source,h in r.get(field,{}).items():bind(source,h)
    return r
gates=[]
for log_name in ['fence-callback-capture.log','first-poll-unit.log','first-poll-window.log','first-poll-candidate-capture.log','first-poll-control-capture.log','first-poll-repeat-capture.log','first-poll-restored-unit.log','first-poll-restored-window.log']:
    log=base/log_name
    for line in log.read_text(encoding='utf8').splitlines():
        if not line.startswith('PASS '):continue
        m=re.match(r'PASS .*?: (\d+)/(\d+) .*?; (.*)$',line);assert m and m[1]==m[2]
        p=pathlib.Path(m[3])/'result.json';g=bound_json(p)
        assert g['status']=='PASS' and len(g['cases'])==int(m[1]) and all(c['status']=='PASS' for c in g['cases'])
        assert not g['failures'] and not g['skips'] and not g['changedInputs']
        gates.append(dict(path=str(p),cases=g['cases'],failures=[],skips=[]))
        for artifact in g.get('artifactHashes',{}):
            if pathlib.Path(artifact).name=='prepared.json':bound_json(artifact)
assert len(gates)==15 and sum(len(g['cases']) for g in gates)==29

p=base/'input-capture-page-prepared-1ExaaM/capture-HOfjjj/result.json';raw=read(bind(p))
assert raw['status']=='PASS' and len(raw['inputs'])==120 and raw['retirement']==dict(checked=13,alive=[])
assert raw['webglContext']['desynchronized'] is False and raw['webglContext']['preserveDrawingBuffer'] is True
a=bound_json(p.parent/'fence-callback-analysis.json');b=bound_json(p.parent/'fence-poll-callbacks.json');boundaries=bound_json(p.parent/'input-publication-waits-analysis.json')
assert a['status']=='NATIVE_CACHE_TASKS_AND_POLL_INTERVALS_VALIDATED' and len(a['negativeControls'])==9
assert len(a['fences'])==42 and a['main']['totalMs']['samples']==31 and a['animation']['totalMs']['samples']==11
assert a['nativeTasks']==87 and len(a['unassociatedNativeTasks'])==2 and a['clock']['spreadUs']<=2
assert len(b['negativeControls'])==4 and b['groups']['task0']['polls']==39 and b['groups']['task0']['ready']==5
assert b['groups']['task4']['polls']==21 and b['groups']['task4']['ready']==16 and not b['groups']['unmatched']['polls'] and not b['groups']['boundary']['polls']
assert len(boundaries['negativeControls'])+len(boundaries['originalNegativeControls'])==37
for source in boundaries['hashes']:
    if source.endswith('analysis.json'):bound_json(source)
trials=[]
for role,rel in [('candidate','TjkuDK/capture-0RveyQ'),('control','TL0d2h/capture-AFChej'),('repeat','TjkuDK/capture-VseIV3')]:
    q=base/('input-capture-page-prepared-'+rel)/'result.json';r=read(bind(q));latency=bound_json(q.parent/'input-latency-analysis.json')
    assert r['status']=='PASS' and r['optionalStageReports']=='NOT_ENABLED' and r['retirement']==dict(checked=13,alive=[])
    assert latency['status']=='COLLECTION_VALIDATED' and len(latency['negativeControls'])==5 and latency['upperBoundMs']['samples']==120
    trials.append(dict(role=role,raw=str(q),analysis=latency,p95=latency['upperBoundMs']['p95']))
improvements=[trials[1]['p95']-trials[i]['p95'] for i in [0,2]];assert all(x<0 for x in improvements)
restored=read(contract_paths[-1])['source'];assert sha(restored['path'])==restored['sha256']
for cpath in contract_paths:
    c=read(bind(cpath))
    for row in c['sources']:bind(row['path'],row['sha256'])
for name in ['capture-fence-callback-trace.mjs','analyze-fence-callback-trace.py','analyze-fence-poll-callbacks.py','check-first-poll-delay.mjs','prepare-first-poll-control.mjs']:
    bind(root/'scripts/engine-product'/name)
for snapshot in snapshots:
    if 'snapshot' in snapshot:bind(snapshot['snapshot'],snapshot['sha256'])
bind(rejected_path)
invalid=bind(p.parent/'fence-callback-analysis-before-poll-boundary.json');assert read(invalid)['status']=='INVALIDATED_POLL_BOUNDARY_TOLERANCE'
source_review=base/'gpu-sync-source-dv5pkvx1/sources.json';review=read(bind(source_review));bind(source_review.parent/'review.json')
for row in review['rows']:bind(row['source'],row['sha256'])
logs=[]
for prefix in ['fence-callback-','first-poll-']:
    for log in base.glob(prefix+'*.log'):
        if log.name.startswith('fence-callback-record'):continue
        bind(log);logs.append(str(log))
bind(pathlib.Path(__file__))
record=dict(identity='n08-fence-callback-progress/1',status='CACHE_AND_CALLBACK_WAITS_ATTRIBUTED_DELAY_TRIAL_REJECTED',qualification='NOT_RUN',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    gates=gates,diagnostic=dict(raw=str(p),inputP95=raw['inputSummary']['p95UpperBoundMs'],budget=raw['inputSummary']['budget'],native=a,callbacks=b,publication=boundaries),
    trials=trials,improvementMs=improvements,rejectedOptimization=dict(retained=False,source=restored['path'],restoredSha256=restored['sha256'],candidateSnapshot=read(rejected_path)['snapshot']),
    failedAttempts=[dict(scope='Exploratory native span inspection',reason='Assumed every native task had dur; one instantaneous I event has no duration. Complete analyzer explicitly handles X and I; zero duration does not mean absent.'),
        dict(scope='First native/poll analysis',path=str(invalid),reason='110us poll containment tolerance could select preceding poll. Invalidated; strict next-poll ordering replaces it. Original source and log retained.'),
        dict(scope='First callback association analysis',reason='Trace started with preparation already queued, so no initial schedule-start row. Corrected to explicit boundary bucket, with zero selected cohort polls in that bucket; four negative controls pass.'),
        dict(scope='Lint invocation',reason='Invoked nonexistent eslint binary; project uses oxlint. Original failed invocation retained, correct targeted oxlint passes. Typecheck passed.')],
    checks=dict(typecheckExit=0,oxlintExit=0,sourceRestoredExactly=True,baseAndCandidateSchedulerCases=14,candidateWindowCases=2,restoredSchedulerCases=7,restoredWindowCases=2),
    findings=[
        'Current source-bound ordinary build reused after5449source hashes matched. Full120input/PNG/ledger/audio/13processretirement passed; inputP95107.1519msFAIL100. First8inputs native trace10,093,676bytes/52,351events/924.9ms; all scalar marks explicitly mapped, no trace loss or scalar overflow.',
        '87native WebGL ScheduleAllowCacheUpdate tasks,85uniquely contained in42complete fence lifetimes and2capture boundaries. Association is temporal under single outstanding application fence, not an exposed decoder/query ID.',
        '31main-fence lifetimes mean7.7774ms partition into cache-task wait2.7042ms, permission-to-next-poll3.7925ms andready-poll-to-validation1.2806ms. Their P95=10.2,5.189,6.927,4.6ms respectively; independent percentiles cannot be added. Main cache wait overlaps observed renderer tasks formean2.6211ms.',
        '11animation fences mean14.7818ms partition into cache-task wait4.0961ms, permission-to-next-poll8.4312ms,validation2.2545ms. Main-thread task backlog and application polling contribute; no claim that hardware was ready immediately upon cache permission.',
        '632GpuChannelFlush flows P951.149ms,788SchedulerScheduleTask1.086ms,638CommandBufferFlush0.893ms. Trace IDs paired; these are all-context service wall intervals, not per-fence driver orhardware duration. Current tracing does not expose a hardware completion timestamp.',
        'Exact enclosing callback mapping: task0ready5/39,task4ready16/21,RAFready16/25. Counterfactual firstdelay2ms retained2attempts andRAF-only drawing, passed original/candidate lifecycle andactualpictures, but ordinary118.8876/control96.2721/repeat121.458ms regressed. Exact scheduler restored; no production optimization retained.',
        'Current synchronized non-flickering presentation settings, all GL/certificate validation, quality, authoritative ticks and original budgets unchanged. Restored currentGameScene pixels/input/idle/device/retirement pass; no new human flicker observation claimed.',
    ],next=[
        'Do not retry delaying first poll or increasing in-flight frames from these data. A short trace does not establish stable performance qualification, even though the single ordinary control measured96.2721ms.',
        'Reduce measured renderer work delaying native cache tasks or candidate preparation only after identifying its exact callsites; preserve safety/error checks. Further per-driver attribution requires matching GPU/driver completion identifiers, which the current Chromium trace does not expose.',
        'N08-02 remainsIMPLEMENTING/allacceptanceNOT_RUN; full-frame16.7ms,sustained/DPI/profile qualification and existing listening/privileged-heap deferrals remain open.',
    ],logs=logs,sourceSubstitutions=substitutions,hashes=hashes)
out=pathlib.Path(tempfile.mkdtemp(prefix='fence-callback-progress-',dir=base))/'result.json';out.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
shutil.copyfile(plan_path,out.parent/'ENGINE-PLAN.before.json');task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('完成当前源码下缓存许可/应用轮询/GPU服务流细分：前8输入924.9ms追踪10.09MB/52351事件，87原生缓存任务中85唯一落在42个完整fence寿命内、2边界显式保留，13负控通过；完整120输入与37原边界负控、13进程回收通过，诊断输入107.1519ms FAIL。31主画面fence平均7.7774ms=缓存任务等待2.7042+许可后轮询3.7925+就绪后校验1.2806；缓存等待中平均2.6211ms与渲染主线程任务重合。11动画fence平均14.7818ms，其中许可后轮询8.4312ms。GPU传递/调度/执行流P95=1.149/1.086/0.893ms，仅服务墙钟，不是驱动/GPU完成时间。0ms准备查询5/39就绪，4ms查询16/21；首检延后2ms候选经14调度及2真实窗口检查后，普通118.8876/对照96.2721/复测121.458ms更慢，已精确撤回，恢复7调度和2窗口通过。保留分析边界错误及错误lint入口，不删除失败；当前无闪烁设置和预算不变。')
task['implementation']['remaining'][0]='继续解决输入100ms/完整帧16.7ms预算，保持当前无闪烁同步RAF路径。缓存许可前已观察到渲染主线程任务占用，许可后应用轮询间隔也明显；短窗口GPU服务流约1ms P95，不证明具体驱动耗时。首检延后2ms明显回归已撤回，两帧在途也已否决，不重复调这些参数。下一步对缓存任务及候选准备受阻区间内的具体主线程调用做归因后减少工作；若要定量驱动等待，需要匹配实际GPU/驱动完成身份，当前Chromium追踪未暴露。96.2721ms单轮对照PASS不算稳定验收，持续负载/DPI/其他剖面及既有听音/管理员堆采样暂缓仍保留。'
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(out),gates=len(gates),cases=sum(len(g['cases']) for g in gates),bindings=len(hashes))))
