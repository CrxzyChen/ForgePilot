"""Bind current native roundtrip and system attribution without qualification."""
from pathlib import Path
import shutil
exec(compile(Path('scripts/engine-product/record-screenshot-observer-control.py').read_text(encoding='utf-8').split('previous=base/')[0], 'record-screenshot-observer-control.py', 'exec'))
archive=Path(tempfile.mkdtemp(prefix='native-roundtrip-plan-before-',dir=base));aliases={}
for prefix in ['docs/development','public/engine-product/docs/development']:
    for name in ['ENGINE-DEVELOPMENT.md','ENGINE-CHECKLIST.md','ENGINE-BASELINE.md','ENGINE-BASELINE.json','ENGINE-PLAN.json','RESET-RECORD.md']:
        source=(root/prefix/name).resolve();target=archive/prefix/name;target.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(source,target);aliases[str(source)]=str(target)
ordinary_bind=bind
def bind(path,expected=None):return ordinary_bind(aliases.get(str(Path(path).resolve()),path),expected)
previous=bound(base/'host-worker-input-final-verification.json')
contracts=[]
for name in ['N08-NATIVE-ROUNDTRIP-TRACE.json','N08-NATIVE-SYSTEM-COST-TRACE.json']:
    p=root/'docs/development/contracts'/name;c=bound(p)
    for row in c['sources']:bind(row['path'],row['sha256'])
    contracts.append(str(p))
captures=[];analyses=[]
for gate_name,run,folder in [('native-roundtrip-trace','run-llgCHH','input-capture-page-prepared-I5VToM/capture-iwljoe'),('native-system-cost-trace','run-7tngiU','input-capture-page-prepared-AsmJyH/capture-R6Eyr1')]:
    gp=root/'artifacts/engine-functional/N08'/gate_name/run/'result.json';g=gate(gp);f=base/folder;r=bound(f/'result.json')
    assert r['status']=='PASS' and len(r['inputs'])==120 and r['retirement']==dict(checked=13,alive=[]) and r['exit']==dict(code=0,signal=None) and not r.get('forcedCleanup')
    assert r['inputSummary']['budget']=='PASS' and r['webglContext']['preserveDrawingBuffer'] and not r['webglContext']['desynchronized']
    reports={}
    for name,count in [('host-input-analysis',7),('native-roundtrip-analysis',6),('input-latency-analysis',5),('input-publication-gate-analysis',8)]:
        a=bound(f/(name+'.json'));assert len(a['negativeControls'])==count;reports[name]=str(f/(name+'.json'))
    native=read(reports['native-roundtrip-analysis']);assert native['inputs']==120 and native['nativeSamples']==64 and native['matchedInputs']>=1 and native['nativeTickRange']==[601,664]
    analyses.append(native)
    captures.append(dict(gate=str(gp),raw=str(f/'result.json'),input=r['inputSummary'],retiredProcesses=13,reports=reports,nativeSamples=64,matchedInputs=native['matchedInputs'],unmatchedInputs=native['unmatchedInputs']))
systempath=base/'input-capture-page-prepared-AsmJyH/capture-R6Eyr1/native-system-cost-analysis.json';system=bound(systempath)
assert system['status']=='PASS' and system['inputs']==120 and len(system['negativeControls'])==6 and not system['negativeResidualRows']
for pattern in ['*native-roundtrip*.mjs','*native-roundtrip*.py','*native-system-cost*.mjs','*native-system-cost*.py']:
    for p in (root/'scripts/engine-product').glob(pattern):bind(p)
for pattern in ['native-roundtrip-*.log','native-system-cost-*.log']:
    for p in base.glob(pattern):
        if not any(x in p.name for x in ['record','sync','planning','verification']):bind(p)
assert (base/'native-roundtrip-lint.log').read_text(encoding='utf-8-sig').strip()==''
assert (base/'native-system-cost-lint.log').read_text(encoding='utf-8-sig').strip()==''
preflight=read(base/'native-roundtrip-binary-preflight.log');assert preflight['status']==0 and preflight['stdout']==preflight['stderr']==''
bind(__file__);native=analyses[0]
record=dict(identity='n08-native-roundtrip-progress/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),status='NATIVE_PROCESSING_DOMINATES_FRAMEWORK_TICK_WORK_LOCALIZED',productionChanged=False,qualification='NOT_RUN',previousVerification=str(base/'host-worker-input-final-verification.json'),historicalDocumentBindings=aliases,contracts=contracts,captures=captures,systemAnalysis=str(systempath),native64=native['native64'],matchedNative=native['matchedNative'],workerTransport=native['transportMs'],workerGcOverlap=native['workerGcOverlapMs'],systemSummary=system['summary'],systems=system['systems'],validation=dict(realInputs=240,retiredProcesses=26,nativeRecords=256,nativePairs=128,negativeControlChecks=58),failures=[],
    findings=['First cohort all120 worker mean6.8703975ms untilcomplete frame splits0.0174967ms serialize-end→dispatch,6.7844392ms dispatch→firstchunk,0.0662508ms first→lastchunk,0.0022108ms last→UTF8. WorkerGC overlapmean0.100425ms.',
      'First64native Ticks601..664: simulation3.7172703ms; advance+pose5.8294234ms, signed residual2.1121531ms; poseencode0.4950156ms; handler6.3805578ms; frameprepare0.1833422ms; pipeflush0.0943219ms; release0.0000984ms. Nativewall is not CPUthreadtime.',
      'Only7of120firstcohort inputTicks matchboundednative64; matchednative simulation4.5580857ms,advance+pose residual2.5639ms,poseencode0.5878571ms. Unmatched113explicit. No means substituted acrosscohorts or absolute crossclock subtraction.',
      'Second ordinary costObservation/1 cohort120: callbacktotal0.5991217ms vs sameTick simulation3.8765125ms; signed framework/observer residual3.2773908ms. Renderingfixturecallback0.4789917ms,combined0.0773942ms,inputfeedback0.0424783ms. No negative residualrows.',
      'Primary next target is framework work outsidecallbacks: animation clocks,backend phases andcommit/derivedstate. Non-simulation advance/pose residual needs selection/preflight/sample attribution before any reuse optimization. Existingsourceposecache already present; do not reimplement or remove validation.' ],
    limitations=['Two diagnosticP95s89.7468/90.5059ms; maxima99.7562/124.8754ms retained. No causal speedup or new ordinaryproductionqualification.','Native trace64 window and input120 window distinct; exact matched subsets reported.','All no-flicker production code unchanged; no newhuman visual acceptance.','Previous failures remain bound through prior receipt. N08-02 A1/A2/A3,full16.7msframe/60Hz/60minute/multidevice remainNOT_RUN; user listening/adminheap deferrals unchanged.'],hashes=hashes)
out=Path(tempfile.mkdtemp(prefix='native-roundtrip-progress-',dir=base))/'result.json'
with out.open('x',encoding='utf-8') as f:json.dump(record,f,ensure_ascii=False,indent=2);f.write('\n')
planpath=root/'docs/development/ENGINE-PLAN.json';plan=read(planpath);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02');assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('完成原生往返/系统回调进一步归因，生产不变：两轮各120实际PNG及13进程正常退出，诊断P95=89.7468/90.5059ms，max=99.7562/124.8754ms保留；58负控检查通过。第一轮Worker请求至完整回复6.870398ms拆为发送准入0.017497、dispatch至首块6.784439、首末块0.066251、末块至UTF8 0.002211ms；WorkerGC重叠0.100425ms。原生64个Tick601–664模拟均值3.717270ms、advance+pose扣模拟的有符号余量2.112153ms、姿态编码0.495016ms、回复编码0.183342ms、写入0.094322ms；只有7个输入匹配此窗口，113未匹配明确保留，同批7个值另列，不跨时钟相减。第二轮使用正式costObservation/1：同120输入模拟3.876513ms，系统回调0.599122ms，回调以外框架/观察余量3.277391ms，渲染夹具回调0.478992ms。主要排查方向为框架动画推进/后端/提交与派生状态，以及advance/pose内部；不得把整个余量称作姿态或纯CPU，也不删除校验。')
task['implementation']['remaining'][0]='针对同输入原生模拟3.876513ms中的回调外余量3.277391ms，先细分框架动画推进、其他后端、commit_selected_delta及派生状态维护；同时将advance+pose非模拟余量2.112153ms细分为选择准入/矩阵提取/姿态采样，定位重复工作后实施候选与普通入口对照。现有源姿态缓存已实现，不重复建设；保持失败/取消/校验与固定Tick语义、一次替换及RAF-only防闪烁设置。原生64窗仅匹配7输入，不能用不同样本均值直接相减；主线程调度等待约9.58ms保留单独归因。N08-02 A1/A2/A3、16.7ms整帧、连续60Hz、60分钟/多设备资格仍NOT_RUN；既有过载失败及试听/管理员堆采样待验收边界保留。'
planpath.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(path=str(out),bindings=len(hashes),status=record['status'])))
