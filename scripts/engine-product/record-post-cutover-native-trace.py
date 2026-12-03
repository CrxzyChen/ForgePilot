"""Bind fresh production attribution without promoting deferred qualification."""
from pathlib import Path
import shutil
exec(compile(Path('scripts/engine-product/record-screenshot-observer-control.py').read_text(encoding='utf-8').split('previous=base/')[0], 'record-screenshot-observer-control.py', 'exec'))
# Planning documents are about to advance; retain the exact measured revision.
archive=Path(tempfile.mkdtemp(prefix='post-cutover-plan-before-',dir=base));aliases={}
for prefix in ['docs/development','public/engine-product/docs/development']:
    for name in ['ENGINE-DEVELOPMENT.md','ENGINE-CHECKLIST.md','ENGINE-BASELINE.md','ENGINE-BASELINE.json','ENGINE-PLAN.json','RESET-RECORD.md']:
        source=(root/prefix/name).resolve();target=archive/prefix/name;target.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(source,target);aliases[str(source)]=str(target)
ordinary_bind=bind
def bind(path,expected=None):return ordinary_bind(aliases.get(str(Path(path).resolve()),path),expected)
previous=bound(base/'pending-input-production-final-verification.json')
previous_progress=read(bind(previous['progress'],previous['hashes'][previous['progress']]))
for row in previous_progress['changed']:bind(row['path'],row['sha256'])
contracts=[]
for suffix in ['NATIVE-TRACE','INSTANCE-ANALYSIS','TRACE-REPEAT','PRECOMMIT']:
    path=root/'docs/development/contracts'/('N08-POST-CUTOVER-'+suffix+'.json');c=bound(path)
    for row in c['sources']:bind(row['path'],row['sha256'])
    contracts.append(str(path))
failed_gate=root/'artifacts/engine-functional/N08/post-cutover-native-trace/run-KzSkUl/result.json';failed=bound(failed_gate)
assert failed['status']=='FAIL' and len(failed['failures'])==1 and not failed['skips'] and not failed['changedInputs']
failed_path=base/'input-capture-page-prepared-7OekJ4/capture-BGI3Yq/result.json';failure=bound(failed_path)
assert failure['status']=='FAIL' and len(failure['inputs'])==0 and failure['cleanupExit']==dict(code=0,signal=None)
assert failure['failedRuntime']['hostScheduleOverload']['initialDebtNs']==106350341 and failure['failedRuntime']['tick']==478
failed_ledger=bound(failed_path.parent/'ledger.json');assert failed_ledger['report']['afterTick']==478
g=gate(root/'artifacts/engine-functional/N08/post-cutover-native-trace/run-5VTV46/result.json')
folder=base/'input-capture-page-prepared-7OekJ4/capture-sirYXG';raw=bound(folder/'result.json');seal=bound(folder/'browser-task-result.json')
assert raw['status']=='PASS' and len(raw['inputs'])==120 and raw['exit']==dict(code=0,signal=None) and raw['retirement']==dict(checked=13,alive=[]) and not raw.get('forcedCleanup')
assert raw['webglContext']['preserveDrawingBuffer'] and not raw['webglContext']['desynchronized']
assert seal['status']=='SEALED' and seal['bytes']<=33554432 and not seal['dataLossOccurred']
reports={}
for name,count in [('input-latency-analysis',5),('input-publication-gate-analysis',8),('current-presentation-queue-analysis',6),('presentation-instances-analysis',10),('retained-browser-queue-analysis',9),('gl-state-query-analysis',8),('publication-input-phases-relative',7),('publication-target-wait',5),('post-cutover-precommit',6),('post-cutover-cancellation',4)]:
    r=bound(folder/(name+'.json'));assert len(r['negativeControls'])==count;reports[name]=r
assert len(reports['current-presentation-queue-analysis']['queueNegativeControls'])==8
assert reports['input-latency-analysis']['budget']=='PASS'
unit=read(base/'post-cutover-instance-unit.log');u=bound(unit['path']);assert u['status']=='PASS' and len(u['negativeControls'])==4
for path in (root/'scripts/engine-product').glob('*post-cutover*'):bind(path)
for path in base.glob('post-cutover-*.log'):
    if not any(s in path.name for s in ['record','sync','planning','verification']):bind(path)
bind(__file__)
phases=reports['publication-input-phases-relative'];wait=reports['publication-target-wait'];native=reports['gl-state-query-analysis'];instances=reports['presentation-instances-analysis'];precommit=reports['post-cutover-precommit'];cancel=reports['post-cutover-cancellation']
assert wait['uncoveredMs']==0 and cancel['canceled']==instances['canceled']==25
record=dict(identity='n08-post-cutover-native-progress/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),status='NEW_PRODUCTION_WAIT_REDUCED_REMAINING_PRECOMMIT_HANDOFF_LOCALIZED',qualification='NOT_RUN',productionChanged=False,
    previous=previous['progress'],previousVerification=str(base/'pending-input-production-final-verification.json'),historicalDocumentBindings=aliases,contracts=contracts,
    raw=str(folder/'result.json'),traceBytes=seal['bytes'],input=raw['inputSummary'],normalRetiredProcesses=13,
    analyses={k:str(folder/(k+'.json')) for k in reports},
    first20=dict(rendererEntryToPublicationMeanMs=phases['meanMs'],phaseMeanMs={k:v['totalMs']/20 for k,v in phases['phases'].items()},exclusiveMeanMs={k:sum(v['exclusiveMs'][k] for v in phases['phases'].values())/20 for k in next(iter(phases['phases'].values()))['exclusiveMs']},targetWaitPhaseMeansMs=wait['phaseMeansMs'],uncoveredTargetWaitMs=wait['uncoveredMs'],precommit=precommit['first20']),
    full120=dict(scalarSummary=reports['current-presentation-queue-analysis']['summary'],createdInstances=instances['created'],published=instances['published'],canceled=cancel['canceled'],cleanupWallMs=cancel['cleanupMs'],precommit=precommit['all120']),
    native=dict(calls=native['calls'],totals=native['totals'],negativeClockAnomalies=len(native['threadExceedsWall'])),
    failures=[dict(gate=str(failed_gate),raw=str(failed_path),reason='Firstdiagnosticwarmup paused atTick478with106350341ns initialdebt beforeanyinput; one unchanged predeclaredrepeat passed. Failure retained, no stabilityqualification.',cleanupExit=failure['cleanupExit'],allOwnedProcessRetirement='NOT_RECORDED_IN_FAILED_WARMUP'),
        dict(reason='Initial builder derivation anchor ambiguous beforefilewrites; missing-helperlint retained. Exact originalrenderer-loop anchor used.',log=str(base/'post-cutover-native-lint.log')),
        dict(reason='Nativeanalysis invoked before requiredbrowserreport, andbrowseranalyser initiallyreceiveddirectory instead ofrawJSON; executionfailuresretained andsameanalyzers rerun with correctdependency/argument.',logs=[str(base/'post-cutover-native-native-analysis.log'),str(base/'post-cutover-native-browser-analysis.log')])],
    findings=['Freshsame20input cohort mean42.16ms rendererentry→GLpublication:23.94precommit,3.405targetstartwait,12.14activeprep,1.76suspended,0.85readyRAF; canceledoldwork now explicitly counted.',
        'Precommit splits3.525ms until commandreturn and20.415ms fromreturn to renderercommit. Nativeintercompletion17.166445ms includes3.069755ms measuredsimulation, in a separate clockdomain and not additive rendererphases.',
        'GC2.00365ms/deserialize0.7312ms/getError3.7516ms perinput; neither GC nor deserialize dominates. Scriptremainder includes uninstrumentednative; uncovered6.85875ms is not proof ofidle.',
        '25actual canceled candidates and replacementlinks,0.900000ms cumulative cancellationcleanup overfull120, original10instance and4additionalcancellationnegativecontrols pass. Canceledlifetime is alreadyspenttime, notsavedlatency.'],
    nextAction='Instrument native session host request/admission, nextTick dispatch/return and committedstate delivery with exactinput/tick identities. Separate scheduler delay, nativework and callback/message delivery before optimizing. Also investigate firstwarmup overload withlongercontinuousqualification; do not change fixed60Hz or100msdebt/inputbudgets.',
    limitations=['One diagnosticrepeat succeeded afteronewarmupfailure; ordinaryproduction79.171ms result belongsprior turn. This81.0757ms instrumentedrun is not newordinaryqualification.','Freshphase means apply to first20; full120 andselectednativecalls have differentcohorts.','Native residual14.09669ms is not claimed idle/driver; no cross-domain subtraction or physicalscanout measurement.','N06actual listening andN08adminsampling still explicitlydeferred; N08-02 A1/A2/A3,fullframe/longduration/multidevice remain NOT_RUN.','Production/no-flicker code unchanged thisturn.'],hashes=hashes)
out=Path(tempfile.mkdtemp(prefix='post-cutover-native-progress-',dir=base))/'result.json'
with out.open('x',encoding='utf-8') as stream:json.dump(record,stream,ensure_ascii=False,indent=2);stream.write('\n')
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('完成新生产源码的取消/替换观测与同批输入归因，生产代码未改：初次诊断warmup在Tick478因106.350341ms欠账暂停、0输入，按事前记录只补一次同参数复测；复测120实际PNG/13进程退出通过，带诊断P95=81.0757ms，21,388,825字节trace无丢失，初次失败不抹去。全120记录594实例/568发布/25取消，累计取消清理0.9ms；原10实例负控、额外4取消负控与4合成区间负控通过。新前20输入入口→GL发布均值42.16ms：提交前23.94ms、目标开始等待3.405ms、实际准备12.14ms、挂起1.76ms、readyRAF0.85ms；GC2.00365ms/反序列化0.7312ms/getError3.7516ms，4047原生调用的212个时钟异常保留。提交前进一步分为命令返回前3.525ms、返回后到renderer提交20.415ms；对应原生相邻完成17.166445ms中simulation3.069755ms，跨时钟不相减、不宣称剩余为idle。原像素/门控/队列/浏览器/原生/输入区间负控全部通过，资格不升级。')
task['implementation']['remaining'][0]='在当前生产版本上继续沿输入确认→下一Tick准入/请求→原生返回→提交状态交付记录精确输入/Tick身份，定位新同批20输入的20.415ms确认后等待；renderer提交前总23.94ms，原生计算3.069755ms与相邻完成17.166445ms属于另一时钟，不能直接相减。目标帧启动前等待新值3.405ms，保持现有一次替换、RAF-only和防闪烁设置。新增warmup过载（Tick478、欠账106.350341ms）保留为稳定性失败；一次复测成功不代替连续60Hz/16.7ms整帧/全宿主/60分钟/设备资格。N08-02 A1/A2/A3仍NOT_RUN，试听与管理员堆采样按原待验收边界。'
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(path=str(out),bindings=len(hashes),status=record['status'])))
