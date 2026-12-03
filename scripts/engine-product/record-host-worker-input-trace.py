"""Record fresh host/worker attribution; preserve every failure and qualification."""
from pathlib import Path
import shutil
exec(compile(Path('scripts/engine-product/record-screenshot-observer-control.py').read_text(encoding='utf-8').split('previous=base/')[0], 'record-screenshot-observer-control.py', 'exec'))
archive=Path(tempfile.mkdtemp(prefix='host-worker-plan-before-',dir=base));aliases={}
for prefix in ['docs/development','public/engine-product/docs/development']:
    for name in ['ENGINE-DEVELOPMENT.md','ENGINE-CHECKLIST.md','ENGINE-BASELINE.md','ENGINE-BASELINE.json','ENGINE-PLAN.json','RESET-RECORD.md']:
        source=(root/prefix/name).resolve();target=archive/prefix/name;target.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(source,target);aliases[str(source)]=str(target)
ordinary_bind=bind
def bind(path,expected=None):return ordinary_bind(aliases.get(str(Path(path).resolve()),path),expected)
previous=bound(base/'post-cutover-native-final-verification.json')
contracts=[]
for name in ['N08-HOST-INPUT-TRACE.json','N08-WORKER-INPUT-TRACE.json']:
    p=root/'docs/development/contracts'/name;c=bound(p)
    for row in c['sources']:bind(row['path'],row['sha256'])
    contracts.append(str(p))
captures=[]
for run,folder in [('run-BXO9Rs','input-capture-page-prepared-zDshBl/capture-3RbDz7'),('run-PRjz0O','input-capture-page-prepared-uUGnMs/capture-NpQs6O')]:
    path=root/'artifacts/engine-functional/N08/host-input-trace'/run/'result.json';g=gate(path);f=base/folder;r=bound(f/'result.json')
    assert len(r['inputs'])==120 and r['status']=='PASS' and r['retirement']==dict(checked=13,alive=[]) and r['exit']==dict(code=0,signal=None) and not r.get('forcedCleanup')
    assert r['webglContext']['preserveDrawingBuffer'] and not r['webglContext']['desynchronized']
    reports={}
    for name,count in [('host-input-analysis',7),('input-latency-analysis',5),('input-publication-gate-analysis',8)]:
        a=bound(f/(name+'.json'));assert len(a['negativeControls'])==count;reports[name]=str(f/(name+'.json'))
    assert a['status']=='FULL120_METADATA_ADMISSION_AND_REAL_PIXELS_VERIFIED'
    trace=bound(f/'host-input-trace.json');assert trace['overflow']==0
    captures.append(dict(gate=str(path),raw=str(f/'result.json'),input=r['inputSummary'],retired=13,events=len(trace['rows']),analyses=reports))
workerpath=base/'input-capture-page-prepared-uUGnMs/capture-NpQs6O/worker-input-analysis.json';worker=bound(workerpath);assert worker['status']=='PASS' and len(worker['negativeControls'])==5
main=read(captures[0]['analyses']['host-input-analysis'])
failed=bound(root/'artifacts/engine-functional/N08/host-input-trace/run-AUSahV/result.json');assert failed['status']=='FAIL' and len(failed['failures'])==1
failedraw=bound(base/'input-capture-page-prepared-aQDgxM/capture-Pl1R3y/result.json');assert not failedraw['inputs'] and failedraw['cleanupExit']==dict(code=0,signal=None)
helpers=['diagnostic-host-input-trace.ts','host-input-trace-transform.mjs','prepare-host-input-trace.mjs','capture-host-input-trace.mjs','prepare-host-input-trace-checked.mjs','capture-host-input-trace-checked.mjs','analyze-host-input-trace.py','worker-input-trace-transform.mjs','prepare-worker-input-trace.mjs','capture-worker-input-trace.mjs','capture-worker-input-trace-checked.mjs','analyze-worker-input-trace.py','freeze-host-input-trace.py']
for name in helpers:bind(root/'scripts/engine-product'/name)
for pattern in ['host-input-*.log','worker-input-*.log']:
    for p in base.glob(pattern):bind(p)
assert (base/'host-input-lint-checked.log').read_text(encoding='utf-8-sig').strip()==''
assert (base/'worker-input-lint.log').read_text(encoding='utf-8-sig').strip()==''
unit=read(base/'host-input-unit.log');assert unit['status']=='PASS' and len(unit['checks'])==6
bind(__file__)
record=dict(identity='n08-host-worker-input-progress/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),status='MAIN_AND_WORKER_WAIT_ATTRIBUTED_SERIALIZATION_SMALLER_THAN_NATIVE_ROUND_TRIP',productionChanged=False,qualification='NOT_RUN',previousVerification=str(base/'post-cutover-native-final-verification.json'),historicalDocumentBindings=aliases,contracts=contracts,captures=captures,workerAnalysis=str(workerpath),mainSummary=dict(total=main['totalMs'],phases=main['phasesMs'],gcOverlap=main['gcOverlapMs']),workerSummary=dict(total=worker['workerTotalMs'],phases=worker['phasesMs']),validation=dict(realInputs=240,normalRetiredProcesses=26,hostNegativeControls=14,workerNegativeControls=5,pixelNegativeControls=10,publicationNegativeControls=16,collectorChecks=6),
    failures=[dict(log=str(base/'host-input-capture.log'),reason='Preflight expected5 transformations; actual6 bundle targets perhost/control give15; exact multiset corrected before capture.'),dict(log=str(base/'host-input-capture-checked.log'),reason='Generated collector duplicate local variable; separate block scope repaired before capture.'),dict(gate=str(root/'artifacts/engine-functional/N08/host-input-trace/run-AUSahV/result.json'),raw=str(base/'input-capture-page-prepared-aQDgxM/capture-Pl1R3y/result.json'),reason='Plugin changed local code but did not return transformed module; collector unavailable,0 inputs. Returned transformations fixed in new build.',cleanupExit=failedraw['cleanupExit'],ownedRetirement='NOT_RECORDED'),dict(log=str(base/'worker-input-capture.log'),reason='Preflight expected34 edits; client andproject session each also bundled in worker,total36. Exact count/multiset corrected.'),dict(log=str(base/'host-input-lint.log'),reason='Diagnostic collector explicit any replaced by typed global cast; checked lint passed.')],
    findings=['Main host acceptance→publication mean23.129823ms: schedulerAfterQueueReturn9.575998ms, worker/native/transport/dispatch11.13263ms, adoption0.930396ms,publish1.026583ms. Main GC interval overlap0.067754ms; not exclusive CPU.',
      'Separate fresh worker cohort: main round trip11.695369ms, worker measured10.876747ms. Native request untilcomplete frame7.284933ms, presentationAdapters1.215945ms,controllerPoseAdmission1.146552ms,JSONparse0.201088ms,JSONserialize0.011918ms,UTF8andscan0.042323ms.',
      'No absolute crossclock subtraction; browser GC/deserialize earliercohort evidence remains separate. Worker GC not separately measured. Native roundtrip includes queue,pipe,execution and worker dispatch,not exclusively nativeCPU.',
      'Do not optimize tiny JSON decode or bypassvalidation. Next instrument existing bounded native compound/atomic-frame stages plus actual client dispatch/chunk arrival on currentproduction.' ],
    limitations=['Diagnostic P95s92.0398/91.3515ms include instrumentation andcapture observation, not new ordinary-production qualification or a before/after optimization claim.','No production rendering changes; preserve RAF-only,preserveDrawingBuffer=true,desynchronized=false. No fresh human flicker acceptance.','Earlier warmup overloadevidence preserved. Fullframe/60Hz/60minute/multidevice and N08-02A1/A2/A3 remain NOT_RUN. Listening/adminheap deferrals unchanged.'],hashes=hashes)
out=Path(tempfile.mkdtemp(prefix='host-worker-input-progress-',dir=base))/'result.json'
with out.open('x',encoding='utf-8') as f:json.dump(record,f,ensure_ascii=False,indent=2);f.write('\n')
planpath=root/'docs/development/ENGINE-PLAN.json';plan=read(planpath);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02');assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('完成当前生产源码独立诊断构建的宿主/Worker分段：两轮各120实际PNG与13进程正常退出，带诊断P95=92.0398/91.3515ms，生产未改。宿主接收输入至发布均值23.129823ms：队列返回后调度9.575998ms、请求回复11.13263ms、状态接纳0.930396ms、发布1.026583ms；主线程GC重叠0.067754ms。另一同批Worker120输入均值10.876747ms，其中请求至完整原生回复7.284933ms、展示适配1.215945ms、姿态接纳1.146552ms、JSON解析0.201088ms、序列化0.011918ms、UTF8/scan0.042323ms。精确审计/输入/Tick/宿主/RPC身份连接，时钟不跨域相减；14宿主、5Worker、10像素、16发布负控及6采集器检查通过。初次构建transform未返回导致0输入失败、三个预检错误和lint失败保留。Worker GC未独立测量，原生等待不冒称纯CPU。')
task['implementation']['remaining'][0]='继续细分当前Worker请求至完整原生回复的7.284933ms：复用已有有界native compound/atomic-frame诊断，记录真实客户端dispatch/首块/末块，匹配同输入/Tick区分原生模拟、姿态计算/压缩、输出写入与传输/调度，测主因后优化。宿主调度等待9.575998ms须保留固定Tick顺序/节奏；JSON解析0.201088ms不是当前主要瓶颈。WorkerGC尚未独立测量；保持一次替换、RAF-only及防闪烁设置。既有warmup过载保留；N08-02 A1/A2/A3、16.7ms整帧、连续60Hz、60分钟/多设备资格仍NOT_RUN，试听与管理员堆采样按原待验收边界。'
planpath.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(path=str(out),bindings=len(hashes),status=record['status'])))
