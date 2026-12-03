"""Bind exact output partitions and the independently guarded block128 promotion."""
from pathlib import Path
import shutil
exec(compile(Path('scripts/engine-product/record-screenshot-observer-control.py').read_text(encoding='utf-8').split('previous=base/')[0], 'record-screenshot-observer-control.py', 'exec'))
archive=Path(tempfile.mkdtemp(prefix='block128-plan-before-',dir=base));aliases={}
original_bind=bind
def alias(source,snapshot,digest):
    original_bind(snapshot,digest);aliases[(str(Path(source).resolve()),digest)]=str(Path(snapshot).resolve())
for prefix in ['docs/development','public/engine-product/docs/development']:
    for name in ['ENGINE-DEVELOPMENT.md','ENGINE-CHECKLIST.md','ENGINE-BASELINE.md','ENGINE-BASELINE.json','ENGINE-PLAN.json','RESET-RECORD.md']:
        p=root/prefix/name;s=archive/prefix/name;s.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(p,s);alias(p,s,hashlib.sha256(s.read_bytes()).hexdigest())
promotionpath=base/'block128-promotion-w8rkxxv9/result.json';promotion=read(promotionpath)
for row in promotion['sources']:
    alias(row['path'],row['snapshot'],row['originalSha256']);original_bind(row['path'],row['sha256']);original_bind(row['candidate'],row['sha256'])
# Preserve the exact pre-repair bytes; the first snapshot had normalized newlines.
old=(base/'block128-integration-before-picture-repair.mjs').read_bytes().replace(b'\r\n',b'\n')
for label,data in [('original-lf',old),('original-crlf',old.replace(b'\n',b'\r\n')),('brace-fixed-crlf',old.replace(b'}}const frozen=',b'}const frozen=').replace(b'\n',b'\r\n'))]:
    p=archive/(label+'.mjs');p.write_bytes(data);alias(root/'scripts/engine-product/check-block128-integration.mjs',p,hashlib.sha256(data).hexdigest())
def bind(path,expected=None):
    return original_bind(aliases.get((str(Path(path).resolve()),expected),path),expected)
previouspath=base/'controller-demand-final-verification.json';previous=bound(previouspath)
assert previous['status']=='CURRENT_DEMAND_AND_VISIBILITY_LOCALIZED'
bound(promotionpath)
contracts=[]
for name in ['N08-TARGET-OUTPUT-PARTS','N08-OUTPUT-SUBMISSION-PARTS','N08-CERTIFICATE-BLOCK128','N08-CERTIFICATE-BLOCK128-INTEGRATION','N08-BLOCK128-PICTURE-CURRENT','N08-BLOCK128-ORDINARY','N08-BLOCK128-PROMOTED-WINDOW']:
    p=root/'docs/development/contracts'/(name+'.json');c=bound(p)
    for row in c.get('sources',[]):bind(row['path'],row['sha256'])
    contracts.append(str(p))
def checked_gate(path,count=1):
    r=bound(path);assert r['identity']=='engine-product-development/1'and r['status']=='PASS'
    assert len(r['cases'])==count and all(c['status']=='PASS'for c in r['cases'])and not r['failures']and not r['skips']and not r['changedInputs'];return r
def input_raw(folder,ordinary=False):
    r=bound(folder/'result.json');assert r['status']=='PASS'and len(r['inputs'])==120 and r['retirement']==dict(checked=13,alive=[])and r['exit']==dict(code=0,signal=None)and not r.get('forcedCleanup')
    assert r['webglContext']['preserveDrawingBuffer']and not r['webglContext']['desynchronized']and r['inputSummary']['budget']=='PASS'
    if ordinary:assert r['optionalStageReports']=='NOT_ENABLED'and all(v=='undefined'for v in r['optionalDiagnostics'].values())
    return r
captures=[]
for task,run,folder,extra,count in [
    ('target-output-parts','run-3fbuEL','input-capture-page-prepared-1bxRY2/capture-fycGBn','target-output-analysis',7),
    ('output-submission-parts','run-zCZpuz','input-capture-page-prepared-KJodM4/capture-UHXnpJ','output-submission-analysis',5)]:
    p=root/'artifacts/engine-functional/N08'/task/run/'result.json';checked_gate(p);folder=base/folder;r=input_raw(folder)
    reports={};checks=[('input-latency-analysis',5),('input-publication-gate-analysis',8),('current-presentation-queue-analysis',6),('presentation-instances-analysis',10),('target-resource-analysis',10),('target-output-analysis',7)]
    if task=='output-submission-parts':checks.append((extra,count))
    for name,n in checks:
        a=bound(folder/(name+'.json'));assert len(a['negativeControls'])==n;reports[name]=str(folder/(name+'.json'))
    assert len(read(reports['current-presentation-queue-analysis'])['queueNegativeControls'])==8
    a=read(reports[extra]);assert a['matched']==20 and not a['unmatched']
    fresh=[row for row in a['rows']if row['work'].get('output_new',0)>0]
    assert len(fresh)==(7 if task=='target-output-parts'else 12)
    assert all(row['work']['output_new']==128 and row['work']['output_certified']==1 and row['work']['output_bytes']==3145728 for row in fresh)
    captures.append(dict(gate=str(p),raw=str(folder/'result.json'),input=r['inputSummary'],analyses=reports,freshTargets=len(fresh),heldTargets=20-len(fresh),freshAcquireMeanMs=sum(row['subcosts']['selected_output_acquire']for row in fresh)/len(fresh),cohorts=a.get('cohorts')))
correctness=[]
for task,run,count in [('certificate-block128-parity-cost','run-H5OxGI',1),('block128-lifecycle','run-ZviVu3',1),('block128-original-pool','run-IxgFVk',1),('block128-picture','run-3Yv9zF',2)]:
    p=root/'artifacts/engine-functional/N08'/task/run/'result.json';r=checked_gate(p,count);d=r['cases'][0]['details']
    if task=='certificate-block128-parity-cost':assert d['comparisons']>=360 and len(d['controls'])==6 and d['pairs']==30 and d['ownedAfterClose']==0 and d['allocated']==d['deleted']
    if task=='block128-lifecycle':assert len(d['cases'])==10 and len(d['faults'])==12
    if task=='block128-original-pool':assert len(d['cases'])==10 and len(d['rangeCases'])==5 and d['actualFieldsCompared']==3145728 and d['multichunkFieldsCompared']==6291456 and d['blockingWaits']==d['ownedAfterClose']==0
    if task=='block128-picture':assert d['actualPngEqual']and d['devicePngEqual']and d['pointerEqual']and d['ownedAfterClose']==0
    correctness.append(str(p))
local=bound(base/'certificate-block128-local-2j021s/decision.json');assert local['decision']=='ELIGIBLE_FOR_INTEGRATION_VALIDATION'and local['reduction']>=.1
ordinary=[]
for label,task,run,folder in [
    ('control','cancel-numeric-production','run-X49P9m','input-capture-page-prepared-mDv38o/capture-DTCrPd'),
    ('candidate1','cancel-numeric-production','run-Lvn14u','input-capture-page-prepared-ee1lyc/capture-Ot2uCe'),
    ('candidate2','cancel-numeric-production','run-gsvI2f','input-capture-page-prepared-ee1lyc/capture-onfuFF'),
    ('promoted','block128-production','run-qh3Wni','input-capture-page-prepared-fyVvDI/capture-ZHV8Yq')]:
    p=root/'artifacts/engine-functional/N08'/task/run/'result.json';checked_gate(p);folder=base/folder;r=input_raw(folder,True)
    for name,n in [('input-latency-analysis',5),('input-publication-gate-analysis',8)]:assert len(bound(folder/(name+'.json'))['negativeControls'])==n
    ordinary.append(dict(role=label,gate=str(p),raw=str(folder/'result.json'),input=r['inputSummary']))
control=ordinary[0]['input']['p95UpperBoundMs'];assert all(row['input']['p95UpperBoundMs']<=min(100,control+5)for row in ordinary[1:])
for folder in ['block128-types-VGxehi','pending-input-types-MdDRwD']:
    r=bound(base/folder/'result.json');assert r['status']=='PASS'and not r['diagnostics']
windowgate=root/'artifacts/engine-functional/N08/block128-promoted-window/run-5m0Khm/result.json';checked_gate(windowgate)
windowpath=base/'studio-engine-profile-prepared-q09w9H/capture-A71a3N/result.json';window=bound(windowpath)
assert window['status']=='PASS'and len(window['negativeControls'])==12 and window['retirement']==dict(checked=13,alive=[])and window['exit']==dict(code=0,signal=None)and not window.get('forcedCleanup')
assert window['measurement']['drawCallbacks']==4200 and window['measurement']['drawWindow']['samples']==3600 and window['measurement']['qualification']=='NOT_RUN'
failuregate=root/'artifacts/engine-functional/N08/block128-picture/run-BCsCeB/result.json';failed=bound(failuregate);assert failed['status']=='FAIL'and failed['failures']
for pattern in ['*block128*.mjs','*block128*.py','*target-output*.mjs','*target-output*.py','*output-submission*.mjs','*output-submission*.py']:
    for p in (root/'scripts/engine-product').glob(pattern):bind(p)
for prefix in ['block128','certificate-block128','target-output','output-submission']:
    for p in base.glob(prefix+'-*.log'):
        if not any(x in p.name for x in ['record','sync','planning','verification']):bind(p)
bind(base/'block128-picture-harness-repair.json')
for row in promotion['sources']:bind(row['path'],row['sha256'])
record=dict(identity='n08-block128-progress/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),status='OUTPUT_PARTITION_AND_BLOCK128_PROMOTED_ORDINARY_VERIFIED',productionChanged=True,qualification='NOT_RUN',previousVerification=str(previouspath),historicalSourceBindings=[dict(path=p,expectedSha256=h,snapshot=s)for(p,h),s in aliases.items()],contracts=contracts,captures=captures,correctness=correctness,local=local,promotion=str(promotionpath),ordinary=ordinary,window=dict(gate=str(windowgate),raw=str(windowpath),measurement=window['measurement']),
    validation=dict(realInputs=720,normalRetirements=91,analysisNegativeExecutions=177,exactTargetInstances=40,numericalComparisons=360,localFaultControls=6,lifecycleCases=10,allocationAndCompileFaults=12,poolCases=10,poolRanges=5,pictureCases=2),
    findings=['Fresh output acquire3.586ms first cohort7fresh/13held; second3.417ms12fresh/8held. Submission2.117ms: deformation1.142ms,certificate0.975ms. No source-packing/GPU-order/validation relaxation. Readback fallback branches not executed in these targets, not free.',
      'Distinct128vertex/2048block certificate reduces isolated fullpipeline median11.65to10.40ms(10.73percent),P9513.9to12.6ms; same360parity and6fault controls. GPU storage+81920bytes;CPU+49152bytes; exactcharge/lifecycle gates passed.',
      'Predeclared ordinary controlP9595.4742ms,candidates90.8254/84.0648ms; currentpromoted120inputP9582.047ms,max106.0836ms. All fullpixel/publication controls andnormalretirements passed. These windows support nonregression, not universal speedup or physicalinput latency.',
      'Longer4200callback window has60.00003nativecommits/sec,simulationP953.6295ms,callbackP956.7ms,cadenceP9533ms/max50ms. Not completeGPUframe/OSpresentation or60FPSqualification.'],
    failuresPreserved=['Generated picture harness extra brace failed before browser execution; originalhelperbytes retained. Initial correction command and builder syntax escaping failures preserved as development failures, not timing samples.','Obsolete frozen picture reference lacked current webGlNeedsInputPresentation export. Failedcase retained; switched explicitly to current unchangedproduction snapshot, preserving pixel/pointer/device assertions.','Old promoted build helper rejected changed certificate source hash beforebuild; new helper explicitly binds acceptedcandidate hashes. No timing budget failure or repeated failedtimingwindow.'],
    limitations=['Native/GC/browser/deserialize attribution remains incomplete; prior invalidCPUtimestamps and missingevents are not imputed. Current cost scopes are exact-instance wall intervals, not CPUselftime.','No newhumanflickeracceptance; preserveDrawingBuffer=true,desynchronized=false,RAF-only0/4ms/oneinputreplacement unchanged.','N08-02A1/A2/A3 stillNOT_RUN. Hearing deferred, privilegedheap unavailable,131Rustignores retained. No installation/publication.'],
    next='Measure current promoted full-frame and quiet browser service waits with exact identity and valid clocks; callback P95 cadence33ms remains. Do not equate60native commits with60completeframes or subtract observer costs from input. Preserve strict validation, original capacity fallback and noflicker settings.',hashes=hashes)
out=Path(tempfile.mkdtemp(prefix='block128-progress-',dir=base))/'result.json';out.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
planpath=root/'docs/development/ENGINE-PLAN.json';plan=read(planpath);task=next(t for m in plan['milestones']for t in m['tasks']if t['id']=='N08-02');assert task['status']=='IMPLEMENTING'and all(a['status']=='NOT_RUN'for a in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('完成两轮输出获取/提交细分，各120输入、20精确实例；新输出获取均值3.586/3.417ms，提交2.117ms内变形1.142ms、证书0.975ms，非GC或原生自耗时。独立128顶点/2048块证书候选完整GPU流程中位11.65→10.40ms（约10.73%）、P95 13.9→12.6ms；360数值对照、6故障、10生命周期/12构造故障、10输出池/5范围及2画面对照通过。按冻结顺序普通对照P95 95.4742ms、候选90.8254/84.0648ms均通过后接入两处生产源码；生产复验120输入P95 82.047ms、max106.0836ms。GPU缓存增加81920字节、CPU49152字节且预算/回收验证通过。4200回调窗口原生提交60.00003Hz、simulation P95 3.6295ms、回调P95 6.7ms、回调间隔P95 33ms/max50ms，不代表完整60FPS。合计720输入、91正常进程退出、177分析负控执行；保留画面对照工具语法/旧接口和旧哈希构建失败，未重复失败性能窗口。防闪烁设置未变，N08资格仍NOT_RUN。')
task['implementation']['remaining'][0]='128顶点证书优化已接入生产并通过普通输入复验；下一步定位当前生产完整帧与安静浏览器服务等待，保留精确实例和有效时钟，重点解释回调间隔P95 33ms。消息反序列化/GC/浏览器未归因余量不得假定为某一项，也不得用60Hz原生提交冒充60FPS；诊断/观察开销不能直接从输入上界相减。固定Tick、RAF-only、preserveDrawingBuffer=true、desynchronized=false、一次替换、取消缓存退休及异常clear不变；保留原完整校验和容量fallback。N08-02A1/A2/A3、长时/设备资格NOT_RUN；当前普通输入max106.0836ms、历史失败、76负采样时钟、131Rust忽略、听音待验收和堆特权边界保留。'
planpath.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(path=str(out),bindings=len(hashes),status=record['status'])))
