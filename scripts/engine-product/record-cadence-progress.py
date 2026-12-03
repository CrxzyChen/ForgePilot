"""Bind selective browser evidence, its failed predecessor and unchanged production."""
from pathlib import Path
import shutil
exec(compile(Path('scripts/engine-product/record-screenshot-observer-control.py').read_text(encoding='utf-8').split('previous=base/')[0], 'record-screenshot-observer-control.py', 'exec'))
archive=Path(tempfile.mkdtemp(prefix='cadence-plan-before-',dir=base));aliases={};oldhashes={}
for prefix in ['docs/development','public/engine-product/docs/development']:
    for name in ['ENGINE-DEVELOPMENT.md','ENGINE-CHECKLIST.md','ENGINE-BASELINE.md','ENGINE-BASELINE.json','ENGINE-PLAN.json','RESET-RECORD.md']:
        p=(root/prefix/name).resolve();s=archive/prefix/name;s.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(p,s);aliases[str(p)]=str(s);oldhashes[str(p)]=hashlib.sha256(s.read_bytes()).hexdigest()
original_bind=bind
def bind(path,expected=None):
    key=str(Path(path).resolve())
    return original_bind(aliases[key]if key in aliases and expected==oldhashes[key]else path,expected)
previouspath=base/'block128-final-verification.json';previous=bound(previouspath)
assert previous['status']=='OUTPUT_PARTITION_AND_BLOCK128_PROMOTED_ORDINARY_VERIFIED'
contracts=[]
for name in ['N08-CADENCE-BROWSER-WINDOW','N08-CADENCE-ANALYSIS','N08-CADENCE-BROWSER-SELECTIVE','N08-CADENCE-ANALYSIS-CENSUS']:
    p=root/'docs/development/contracts'/(name+'.json');c=bound(p);contracts.append(str(p))
    if 'volumeEvidence'in c:bind(c['volumeEvidence'],c['volumeSha256'])
gatepath=root/'artifacts/engine-functional/N08/cadence-browser-selective/run-rNMpyn/result.json';g=gate(gatepath)
folder=base/'studio-engine-profile-prepared-gvLuZW/capture-fWvXBY';raw=bound(folder/'result.json')
assert raw['status']=='PASS'and raw['retirement']==dict(checked=14,alive=[])and raw['exit']==dict(code=0,signal=None)and not raw.get('forcedCleanup')
assert len(raw['runningProcesses']['processes'])==14 and len(raw['negativeControls'])==12 and raw['measurement']['drawCallbacks']==4200
assert raw['rendererHardware']['attributes']['preserveDrawingBuffer']and not raw['rendererHardware']['attributes']['desynchronized']
seal=bound(folder/'cadence-browser-result.json');analysis=bound(folder/'cadence-analysis.json');fences=bound(folder/'cadence-fences-analysis.json')
assert seal['status']=='SEALED'and seal['bytes']==18348259 and not seal['dataLossOccurred']and seal['scalar']['frames']==256 and seal['scalar']['overflow']==0 and len(seal['scalar']['rows'])==5171
assert analysis['status']=='EXACT256RAF_WALL_SPAN_DIAGNOSTIC'and len(analysis['negativeControls'])==9
assert len(fences['negativeControls'])==5 and fences['counts']=={'previous-main-frame-pending':83,'animation-output-pending':35,'new-animation-output-submitted':1,'unclassified':0}
assert analysis['summary']['longGaps']==analysis['summary']['longGapsWithPendingRAF']==93 and analysis['summary']['longGapsWithoutPendingRAF']==0
assert analysis['browser']['messageNames']=={'SerializedScriptValueFactory::deserialize':667}
failedgatepath=root/'artifacts/engine-functional/N08/cadence-browser-window/run-v6WT3p/result.json';failedgate=bound(failedgatepath)
assert failedgate['status']=='FAIL'and len(failedgate['cases'])==1 and failedgate['failures']
failedfolder=base/'studio-engine-profile-prepared-gvLuZW/capture-hmo3K4';failed=bound(failedfolder/'result.json')
assert 'bytes<=33554432'in failed['error']and failed['cleanupExit']==dict(code=0,signal=None)and not failed.get('forcedCleanup')
retirement=bound(failedfolder/'failed-retirement.json');bind(failedfolder/'result.json',retirement['rawSha256']);assert not retirement['matchingLiveProcesses']
for name in ['cadence-browser-config.json','cadence-browser-trace.json','truncated-volume-inventory.json']:bind(failedfolder/name)
for pattern in ['*cadence*.mjs','*cadence*.py']:
    for p in(root/'scripts/engine-product').glob(pattern):bind(p)
for p in base.glob('cadence-*.log'):
    if not any(x in p.name for x in ['record','sync','planning','verification']):bind(p)
oldwindowpath=base/'studio-engine-profile-prepared-q09w9H/capture-A71a3N/result.json';oldwindow=bound(oldwindowpath);frames=oldwindow['draws']['frames']
oldgaps=[dict(gap=frames[i]['drawStartMs']-frames[i-1]['drawStartMs'],previousCost=frames[i-1]['drawEndMs']-frames[i-1]['drawStartMs'])for i in range(600,4200)]
long=[r for r in oldgaps if r['gap']>25];short=[r for r in oldgaps if r['gap']<=25];assert len(long)==910
browser=analysis['browser']['wholeWindow'];ms=analysis['windowMs']
record=dict(identity='n08-cadence-progress/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),status='PENDING_MAIN_FRAME_WAIT_LOCALIZED_WITH_BROWSER_SPANS',productionChanged=False,qualification='NOT_RUN',previousVerification=str(previouspath),historicalSourceBindings=aliases,contracts=contracts,
    gate=str(gatepath),raw=str(folder/'result.json'),analysis=str(folder/'cadence-analysis.json'),fences=str(folder/'cadence-fences-analysis.json'),
    validation=dict(diagnosticRAFs=256,scalarRows=5171,traceBytes=18348259,longWindowCallbacks=4200,normalRetirements=14,negativeControlExecutions=26),
    originalWindow=dict(raw=str(oldwindowpath),longGaps=len(long),totalGaps=len(oldgaps),longPreviousCostMeanMs=sum(r['previousCost']for r in long)/len(long),shortPreviousCostMeanMs=sum(r['previousCost']for r in short)/len(short)),
    findings=dict(windowMs=ms,summary=analysis['summary'],pendingCounts=fences['counts'],observedFenceReadiness=fences['observedReadiness'],browserWholeWindow=browser,gcWindowPercent=browser['gcMs']/ms*100,deserializeWindowPercent=browser['messageMs']/ms*100),
    failedAttempt=dict(gate=str(failedgatepath),raw=str(failedfolder/'result.json'),cleanup=str(failedfolder/'failed-retirement.json'),reason='Original6categorytrace exceeded32MiB. Reject timing conclusions. Truncatedprefix is volumeinventory only. Revisedmethod removes allprocess toplevel category; same256RAF and32MiB bound. Failedcleanup exit0 andno matchinglive process; no birthcensus collected, not14or13identityretirement.'),
    failuresPreserved=['Original fullcategory trace capacity failure; selectivecategory capture is separately frozen, not retry of failedperformancequalification.','Original analyzer hardcoded13priorowners; actual14birthidentifiedownersallretired. Revisedanalyzer binds exactobservedcensus withadditionalnegativecontrol; originalfailure andsource retained, samecaptureanalyzed.'],
    limitations=['Only scalarcurrentcallbacks and trace X wallspans. Async b/e and missingthread CPUclocks not invented; no hardwareGPU duration.','No toplevel RunTask inselectivetrace; uncovered cannot mean idle. NestedGC/message/script/layout/other union priorities explicit. Deserialization count667, notallmessagehandling.','Diagnostic4200callback cadenceP9554.6ms/max69ms retained; previousordinary33ms is notpairedcomparison. Do not claim throughput improvement or physicalinput qualification.','No production changes or newhumanflickeracceptance. Currentblock128/RAF-only/preserveDrawingBuffertrue/desynchronizedfalse/0and4ms/oneinputreplacement unchanged.','N08A1/A2/A3NOT_RUN; hearingdeferred,heapprivilege absent,131Rustignores andallhistorical failures retained.'],
    next='Profile currentmain-frame GPU shadow/main/overlay submissions with boundednonblockingqueries andoriginalworkload. Separate actualGPUelapsed from firstobserved fence readiness and polling cadence. Do not bypassmainbackpressure, removevalidation orchangeGCparameters basedonunknownwalltime.',hashes=hashes)
out=Path(tempfile.mkdtemp(prefix='cadence-progress-',dir=base))/'result.json';out.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
planpath=root/'docs/development/ENGINE-PLAN.json';plan=read(planpath);task=next(t for m in plan['milestones']for t in m['tasks']if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING'and all(a['status']=='NOT_RUN'for a in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('当前128顶点生产基线完成256RAF/5171被动事件与18,348,259字节浏览器时间线关联，窗口4.4049秒。RAF间隔P95 17.2ms，137成功/119待完成；93个>25ms画面更新间隔全部包含待完成RAF。119待完成分为83上一主帧未完成、35动画输出未完成、1新动画输出提交，无未分类；主帧首次观察就绪均值12.494ms/P95 20.1ms、动画13.063ms/P95 25ms，包含轮询调度且不是纯GPU时间。窗口观测GC126.319ms（约2.87%）、667次消息反序列化54.36ms（约1.23%）；未覆盖时间仍未知。4200回调/12原负控、14实际出生身份进程正常退出，9浏览器关联负控和5fence负控通过；诊断长窗回调间隔P95 54.6ms/max69ms保留，不作优化对照。首轮全类别跟踪超过32MiB而拒绝；明确新方法去除跨进程toplevel高频类别、保留256RAF与32MiB，不以截断数据给耗时结论。旧分析器固定13进程错误保留，修正为实际完整身份清单并加负控后同数据通过。生产及防闪烁配置未改，资格NOT_RUN。')
task['implementation']['remaining'][0]='当前被动跟踪显示主要待完成路径为上一主帧（83/119），其次动画输出（35/119），长画面间隔并非RAF本身迟到；下一步用有界非阻塞GPU查询细分当前主帧阴影/主绘制/覆盖层实际GPU耗时，并与fence首次观察就绪/轮询调度分开。不可绕过主帧背压或数值校验，不按未知耗时调整GC；当前GC/消息反序列化只说明该4.4秒诊断窗口的一小部分，其他未覆盖区间保持未知。诊断长窗回调间隔P95 54.6ms不是与前轮普通33ms的配对性能结论。固定Tick、RAF-only、preserveDrawingBuffer=true、desynchronized=false、0/4ms最大两任务、一次输入替换和取消缓存复用保持；N08A1/A2/A3、长时/设备资格仍NOT_RUN，听音/堆特权/131Rust忽略/失败基线保留。'
planpath.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(path=str(out),bindings=len(hashes),status=record['status'])))
