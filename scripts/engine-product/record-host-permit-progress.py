"""Seal the measured deadline partition without changing production scheduling."""
from pathlib import Path
import shutil
exec(compile(Path('scripts/engine-product/record-screenshot-observer-control.py').read_text(encoding='utf-8').split('previous=base/')[0], 'record-screenshot-observer-control.py', 'exec'))
archive=Path(tempfile.mkdtemp(prefix='host-permit-plan-before-',dir=base));aliases={}
for prefix in ['docs/development','public/engine-product/docs/development']:
    for name in ['ENGINE-DEVELOPMENT.md','ENGINE-CHECKLIST.md','ENGINE-BASELINE.md','ENGINE-BASELINE.json','ENGINE-PLAN.json','RESET-RECORD.md']:
        source=(root/prefix/name).resolve();target=archive/prefix/name;target.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(source,target);aliases[str(source)]=str(target)
ordinary_bind=bind
def bind(path,expected=None):return ordinary_bind(aliases.get(str(Path(path).resolve()),path),expected)
previous=bound(base/'native-retarget-final-verification.json')
contractpath=root/'docs/development/contracts/N08-HOST-PERMIT-TRACE.json';contract=bound(contractpath)
for row in contract['sources']:bind(row['path'],row['sha256'])
buildpath=base/'host-permit-probe-502d559m/result.json';built=bound(buildpath)
assert built['status']=='PASS' and built['productionChanged'] is False and len(built['runs'])==2
assert len(built['runs'][0]['cases'])==8 and all(c[1]=='ok' for c in built['runs'][0]['cases'])
for run in built['runs']:assert run['exit']==0;bind(run['log'],run['sha256'])
bind(built['binary'],built['binarySha256'])
method=bound(buildpath.parent/'method.json')
for p,h in method['generatedHashes'].items():
    # Cargo prunes the copied workspace lock for this standalone crate. The final
    # lock is already bound by the successful build, preserving both identities.
    if Path(p).name!='Cargo.lock':bind(p,h)
protocolpath=base/'host-permit-protocol-HyQdeu/result.json';protocol=bound(protocolpath)
assert protocol['status']=='PASS' and len(protocol['checks'])==7 and not protocol['failures'] and not protocol['skips']
lifecyclepath=base/'host-permit-lifecycle-G96Tgz/result.json';lifecycle=bound(lifecyclepath)
assert lifecycle['status']=='PASS' and len(lifecycle['checks'])==6 and not lifecycle['failures']
assert lifecycle['singleSessionMaxActive']==1 and lifecycle['maxActive']==2 and lifecycle['crossSessionRetiringCallbackOverlap']
gatepath=root/'artifacts/engine-functional/N08/host-permit-trace/run-QKjmTX/result.json';g=gate(gatepath)
folder=base/'input-capture-page-prepared-KkQ1L4/capture-v923bl';raw=bound(folder/'result.json')
assert g['cases'][0]['details']['raw']==str(folder/'result.json')
assert raw['status']=='PASS' and len(raw['inputs'])==120 and raw['retirement']==dict(checked=13,alive=[])
assert raw['exit']==dict(code=0,signal=None) and not raw.get('forcedCleanup')
assert raw['inputSummary']['budget']=='PASS' and raw['webglContext']['preserveDrawingBuffer'] and not raw['webglContext']['desynchronized']
reports={}
for name,count in [('host-permit-analysis',11),('host-input-analysis',7),('input-latency-analysis',5),('input-publication-gate-analysis',8)]:
    p=folder/(name+'.json');a=bound(p);assert len(a['negativeControls'])==count
    if name in ['host-permit-analysis','host-input-analysis']:assert all(c['status']=='REJECTED' for c in a['negativeControls'])
    elif name=='input-latency-analysis':
        assert a['status']=='COLLECTION_VALIDATED' and a['negativeControls']==['short-sample-count','false-budget','wrong-input-sequence','wrong-upper-bound','false-retirement']
    else:
        assert a['status']=='FULL120_METADATA_ADMISSION_AND_REAL_PIXELS_VERIFIED' and a['negativeControls']==['missing-gate','missing-ready-receipt','capture-before-ready','stale-observed-session','commit-not-after-ack','future-input-sequence','false-ready','poll-after-ready']
    reports[name]=str(p)
analysis=read(reports['host-permit-analysis']);assert analysis['status']=='PASS_BOUNDED_CLOCK_PARTITION' and analysis['inputs']==120
assert analysis['clock']['matchedAcks']==analysis['clock']['permits']==analysis['clock']['dispatches']==795 and not analysis['clock']['orphanAcks']
assert analysis['clock']['uncertaintyMs']<0.073 and analysis['waitKinds']=={'timed-timeout':116,'completion-or-control':4}
for p in base.glob('host-permit-*.log'):
    if not any(x in p.name for x in ['record','sync','planning','verification']):bind(p)
for name in ['host-permit-probe-9vm8diyw','host-permit-probe-hd_begik']:
    for p in (base/name).glob('cargo-*.log'):bind(p)
    bind(base/name/'method.json')
bind(__file__)
bind(base/'host-permit-record-schema-failure.log')
record=dict(identity='n08-host-permit-progress/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),status='DEADLINE_WAIT_ATTRIBUTED_PRODUCTION_UNCHANGED',productionChanged=False,qualification='NOT_RUN',
    previousVerification=str(base/'native-retarget-final-verification.json'),historicalDocumentBindings=aliases,contract=str(contractpath),build=str(buildpath),protocol=str(protocolpath),lifecycle=str(lifecyclepath),gate=str(gatepath),raw=str(folder/'result.json'),analyses=reports,
    measured={k:analysis[k] for k in ['clock','summary','totalWaitMs','nativeLatenessMs','waitKinds']},inputSummary=raw['inputSummary'],
    validation=dict(originalNativeCases=8,protocolChecks=7,lifecycleChecks=6,realInputs=120,normalRetirements=13,negativeControls=31),
    retainedFailures=[dict(type='DIAGNOSTIC_BUILD_CONTEXT',log=str(base/'host-permit-build-missing-read.log'),reason='Original read_frame body requires the original Read trait import; isolated initial build omitted it, then restored import without altering framing.'),dict(type='BUILDER_COUNT_ASSERTION',log=str(base/'host-permit-build-test-count.log'),reason='All eight original tests passed; builder guessed ten tests and failed its count check. Corrected to eight exact source-derived identities without changing Rust tests.'),dict(type='UNAVAILABLE_LINT_TOOL',reason='ESLint shim absent; no installation attempted. Available oxlint subsequently passed the changed JavaScript helpers.')],
    findings=['Full120 input queue-return to advance mean5.715866ms; normal pre-eligibility wait mean5.160098–5.225101ms, eligible-to-native-decision overlap0.361238–0.362453ms, native decision-to-emission0.001442ms.',
      'Emission-to-main-callback0.084461–0.150678ms includes pipe/OS/main dispatch. Callback-to-parse0.022137ms, parse-to-dispatch0.007637ms, dispatch-to-advance0.012636ms. No evidence of a many-millisecond blocked main callback in this cohort.',
      'All795 command/ACK brackets constrain monotonic clock offset to0.0729ms width. Phase intervals are correlated; do not sum independent extrema. Full native lateness maximum11.475842ms retained, with116timed waits and4completion/control cases.',
      'Normal fixedTick eligibility dominates this scheduler interval; executing early would alter authoritative timing and is not a valid optimization. Return focus to remaining postcommit preparation/presentation and native animation/world commit costs.',
      'Ordinary game Release binary and production native/host/renderer sources unchanged; isolated scheduler copy adds observations only. Previous retarget cache remains rejected and isolated.'],
    limitations=['Diagnostic window P95 includes capture/decode observation; not physical input-to-photon latency or production qualification.','No new human flicker acceptance. RAF-only, preserveDrawingBuffer=true, desynchronized=false and bounded replacement retained.','N08-02 A1/A2/A3 remain NOT_RUN; full performance/device qualification, listening and privileged heap sampling remain outstanding. Previous failures and131 Rust ignores retained.'],hashes=hashes)
out=Path(tempfile.mkdtemp(prefix='host-permit-progress-',dir=base))/'result.json'
with out.open('x',encoding='utf-8') as f:json.dump(record,f,ensure_ascii=False,indent=2);f.write('\n')
planpath=root/'docs/development/ENGINE-PLAN.json';plan=read(planpath);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('完成原生调度许可时钟区间归因：隔离复制原生产纯调度核与Windows等待实现，仅加只读时间观测；8原测试、7协议、6生命周期检查通过（单会话最大并行1，退休跨会话回调重叠2单列）。完整120输入/PNG、13正常进程退出，诊断P95=92.6478ms/max=99.9721ms。795命令ACK/许可/回调一一关联，时钟偏移区间宽0.0729ms；入队返回到advance均值5.715866ms中，正常Tick未到期等待5.160098–5.225101ms，到期至原生决策重叠0.361238–0.362453ms，发出到主回调0.084461–0.150678ms，回调解析0.022137ms。116定时等待与4完成/控制等待分列，完整原生迟到max11.475842ms保留；31负控通过。保留初次诊断构建遗漏Read导入与八测试被误计十项的工具失败，原断言未削弱。生产源与普通Release未变，不能提前执行Tick来减少正常等待。')
task['implementation']['remaining'][0]='调度等待已按全120输入归因，约90%是固定Tick到期前正常等待，当前证据不支持主回调多毫秒阻塞；不要提前Tick或改变60Hz权威时序。下一步回到提交后画面准备/发布链，细分剩余浏览器原生任务、消息反序列化与GC，优先减少经同输入实测确认的重复工作；原生动画推进1.706ms/世界提交0.908ms仍可进一步分解。重定向缓存候选保持隔离拒绝推广。保持RAF-only、preserveDrawingBuffer=true、desynchronized=false及一次替换防闪烁；N08-02 A1/A2/A3和完整性能资格仍NOT_RUN，既有失败/131Rust忽略及试听/管理员堆采样边界不变。'
planpath.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(path=str(out),bindings=len(hashes),status=record['status'])))
