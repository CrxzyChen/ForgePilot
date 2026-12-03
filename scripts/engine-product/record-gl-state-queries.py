"""Record query attribution and bounded service-handler evidence without production claims."""
import datetime
import hashlib
import json
import pathlib
import tempfile

root=pathlib.Path.cwd();base=root/'artifacts/engine-product/N08';hashes={};memo={}
def read(path):return json.loads(pathlib.Path(path).read_text(encoding='utf-8-sig'))
def bind(path,expected=None):
    path=pathlib.Path(path).resolve();before=path.stat();key=(str(path),before.st_size,before.st_mtime_ns)
    if key not in memo:
        with path.open('rb') as stream:memo[key]=hashlib.file_digest(stream,'sha256').hexdigest()
        after=path.stat();assert(before.st_size,before.st_mtime_ns)==(after.st_size,after.st_mtime_ns)
    assert expected is None or memo[key]==expected,(str(path),expected,memo[key])
    hashes[str(path)]=memo[key];return path
def bound(path):
    r=read(bind(path))
    for group in ('hashes','sourceHashes','artifactHashes','projectHashes'):
        for name,digest in r.get(group,{}).items():bind(name,digest)
    return r
def gate(path):
    r=bound(path);assert r['identity']=='engine-product-development/1' and r['status']=='PASS'
    assert len(r['cases'])==1 and r['cases'][0]['status']=='PASS' and not r['failures'] and not r['skips'] and not r['changedInputs']
    return r

previous=base/'gl-native-thread-clock-progress-569o56g1/result.json'
receipt=read(bind(base/'gl-native-thread-final-verification.json'));bind(previous,receipt['hashes'][str(previous)]);bound(previous)
contracts=[]
for name in ('N08-GL-STATE-QUERIES','N08-GL-SERVICE-OVERLAP','N08-GL-SERVICE-DETAILS','N08-GL-SERVICE-FOCUSED','N08-GPU-SERVICE-HANDLERS'):
    path=root/'docs/development/contracts'/f'{name}.json';c=bound(path)
    if isinstance(c['sources'],list):
        for row in c['sources']:bind(row['path'],row['sha256'])
    else:
        for source,digest in c['sources'].items():bind(source,digest)
    contracts.append(str(path))
captures=[]
for name,run,folder_name in [('gl-state-queries','run-paikrA','capture-nl8MN5'),('gl-service-focused','run-ZStm6A','capture-mzSfo0')]:
    path=root/'artifacts/engine-functional/N08'/name/run/'result.json';g=gate(path)
    folder=pathlib.Path(g['cases'][0]['details']['raw']).parent;assert folder.name==folder_name
    raw=bound(folder/'result.json');seal=bound(folder/'browser-task-result.json');config=bound(folder/'browser-task-config.json')
    assert raw['status']=='PASS' and len(raw['inputs'])==120 and raw['exit']==dict(code=0,signal=None)
    assert raw['retirement']==dict(checked=13,alive=[]) and not raw.get('forcedCleanup')
    assert raw['webglContext']['preserveDrawingBuffer'] and not raw['webglContext']['desynchronized']
    assert seal['status']=='SEALED' and not seal['dataLossOccurred'] and seal['bytes']<=33554432
    assert len(bound(folder/'input-latency-analysis.json')['negativeControls'])==5
    queue=bound(folder/'current-presentation-queue-analysis.json')
    assert len(queue['negativeControls'])==6 and len(queue['queueNegativeControls'])==8
    assert len(bound(folder/'presentation-instances-analysis.json')['negativeControls'])==10
    captures.append(dict(name=name,gate=str(path),folder=str(folder),input=raw['measurement']['input'],traceBytes=seal['bytes'],categories=config['categories']))
first=pathlib.Path(captures[0]['folder']);focused=pathlib.Path(captures[1]['folder'])
assert len(bound(first/'retained-browser-queue-analysis.json')['negativeControls'])==9
native=bound(first/'gl-state-query-analysis.json');joint=bound(first/'gl-state-query-joint-analysis.json');service=bound(first/'gl-service-overlap-analysis.json')
assert native['calls']==4947 and len(native['negativeControls'])==8 and len(native['threadExceedsWall'])==278
assert joint['cycles']==115 and joint['cycleTotalMs']==2648 and len(joint['negativeControls'])==10
assert len(service['negativeControls'])==7
totals={k:sum(v['exclusiveMs'][k] for v in joint['phases'].values()) for k in joint['phases']['activeStep']['exclusiveMs']}
assert abs(sum(totals.values())-2648)<1e-7
focused_browser=bound(focused/'focused-browser-queue-analysis.json')
assert len(focused_browser['negativeControls'])==9 and focused_browser['wholeWindow']['gcMs'] is None
focused_native=bound(focused/'focused-gl-state-query-analysis.json')
assert focused_native['calls']==4490 and len(focused_native['negativeControls'])==8
assert focused_native['totals']['gcOverlapMs'] is None and len(focused_native['threadExceedsWall'])==369
handlers=bound(focused/'gpu-service-handler-analysis.json')
assert len(handlers['negativeControls'])==7 and handlers['availabilityControl']=='missing-handler-tdur-increases-unavailable-count'
assert handlers['clockAvailability']['gpuTasks']['missingThreadDuration']==18
assert handlers['clockAvailability']['handlers']['missingThreadDuration']==1
category_path=root/'artifacts/engine-functional/N08/gpu-trace-categories/run-qNVwwP/result.json'
categories=gate(category_path)['cases'][0]['details'];assert categories['categories']==288
for path in ('gl-state-queries-helper.log','gl-state-queries-semantics.log'):
    r=read(bind(base/path));assert r['status']=='PASS' and len(r['checks'])==(10 if 'helper' in path else 21)
for suffix in ('gl-state-queries-lint','gl-state-queries-semantics-lint','gl-state-queries-categories-lint','gl-state-queries-service-lint','gl-state-focused-lint'):
    assert (base/f'{suffix}.log').read_text(encoding='utf-8-sig').strip()==''
failure_path=root/'artifacts/engine-functional/N08/gl-service-details/run-XlEauz/result.json'
failure=bound(failure_path);assert failure['status']=='FAIL' and failure['failures'] and len(failure['cases'])==1
failed=base/'input-capture-page-prepared-XGfMjn/capture-PfgwId'
failed_raw=bound(failed/'result.json');assert failed_raw['status']=='FAIL' and 'BROWSER_TASK_TRACE_CAPACITY' in failed_raw['error']
retirement=bound(failed/'failed-capture-retirement.json');bind(failed/'result.json',retirement['rawSha256'])
assert retirement['checked']==13 and not retirement['alive'] and retirement['cleanupExit']==dict(code=0,signal=None)
for path in failed.iterdir():
    if path.is_file():bind(path)
assert (failed/'browser-task-trace.json').stat().st_size==33554432
assert 'AssertionError' in (base/'gl-state-focused-service.log').read_text(encoding='utf-8-sig')
for pattern in ('gl-state-queries-*.log','gl-state-focused-*.log'):
    for path in base.glob(pattern):
        if not any(word in path.name for word in ('record','planning','sync','final-verification')):bind(path)
for name in ('analyze-focused-service-overlap.py','check-gl-state-query-semantics.mjs','probe-gpu-trace-categories.mjs'):
    bind(root/'scripts/engine-product'/name)
bind(__file__)
record=dict(identity='n08-gl-state-queries-progress/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    status='NATIVE_WAIT_FOR_COMMAND_AND_GPU_HANDLER_SPLIT_MEASURED',qualification='NOT_RUN',productionChanged=False,
    previous=str(previous),contracts=contracts,captures=captures,
    queryAnalysis=str(first/'gl-state-query-analysis.json'),queryTotals=native['totals'],queryGroups=native['groups'],
    jointAnalysis=str(first/'gl-state-query-joint-analysis.json'),cycles=115,cycleTotalMs=2648,
    exclusiveMs=totals,exclusivePercent={k:v/2648*100 for k,v in totals.items()},
    serviceAnalysis=str(first/'gl-service-overlap-analysis.json'),serviceGroups=service['groups'],
    focusedNativeAnalysis=str(focused/'focused-gl-state-query-analysis.json'),focusedTotals=focused_native['totals'],
    handlerAnalysis=str(focused/'gpu-service-handler-analysis.json'),handlerGroups=handlers['groups'],clockAvailability=handlers['clockAvailability'],
    categoryProbe=dict(gate=str(category_path),categories=categories['categories'],selected=categories['selected']),
    controls=dict(eachCapture=dict(input=5,scalar=6,scheduling=8,instances=10,browser=9,native=8),queryJoint=10,queryService=7,focusedHandlers=7,missingClockAvailability=1,marker=10,expandedMethodSemantics=21),
    failures=[dict(gate=str(failure_path),raw=str(failed/'result.json'),reason='32MiB trace bound exceeded; partialtrace is not timing evidence.',retirement=retirement),
              dict(log=str(base/'gl-state-focused-service.log'),reason='Strict complete-CPU observer rejected18missing GPUtask tdur fields. Preserved; separate wall-only handler analysis reports18missing task and1missing handler clocks explicitly, no imputed CPU.')],
    nextAction='Separate ordinary Studio raster/compositing workload from capturePage observer workload before reducing renderer updates. Main-draw getError overlaps WebGL work, fence-ready getError overlaps renderer-main handler work; no blanket removal of error checks.',
    limitations=['Full-capture query partition and focused service capture are separate cohorts; no percentile/subcategory subtraction across captures.',
      'GPUprocess handler CPU-side service walltime is not GPUhardware execution. No unique request/commandbuffer correlation establishes causality.',
      'Focusedtrace intentionally omitsGC/Blink categories; these are NOT_COLLECTED/null, never zero. Original completequerytrace supplies its own GC/deserialization evidence.',
      'The service trace does not yet identify whether RendererMainThread work comes from normal Studio paint or capturePage measurement.',
      'Current production and no-flicker policy unchanged. No new speedup, repeatedordinary qualification,16.7msfullframe,physicalscanout,multi-device or60minute acceptance.'],hashes=hashes)
out=pathlib.Path(tempfile.mkdtemp(prefix='gl-state-queries-progress-',dir=base))/'result.json'
with out.open('x',encoding='utf-8') as stream:json.dump(record,stream,ensure_ascii=False,indent=2);stream.write('\n')
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path)
task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('新增7文件全状态查询诊断：首20输入4947调用、26.55MB无丢失，115完整周期2648ms中新增状态查询1.961%、错误检查8.836%、GC4.143%、反序列化1.824%。getError/活动状态等待与GPU进程命令服务明显重叠；147次栅栏后检查142.492ms中123.389ms重叠命令服务，不能当作硬件GPU耗时。扩展服务类别首次触发原32MiB上限，保留失败与13进程退出证据；另行收窄至toplevel/user_timing/gpu，在25.29MB完成20输入服务追踪和120完整输入，GC/反序列化明确未采集。4490调用中栅栏后getError63.776ms含61.670ms原生WaitForCmd；GPU处理重叠WebGL1.189ms、RendererMainThread26.436ms、RasterWorker3.457ms。主绘制getError73.345ms则与WebGL40.246ms重叠。严格CPU分析遇18条缺失时钟而失败，独立墙钟分析保留全部缺失/异常并通过7负控及1可用性控制。两次完整诊断P9594.9525/94.2735ms、26进程正常退出，不是新优化或普通重复资格；生产校验、防闪烁路径不变。')
task['implementation']['remaining'][0]='已通过实际WaitForCmd及GPU处理器分区把同步等待细分：栅栏后getError主要重叠RendererMainThread/Raster任务，主绘制检查主要重叠WebGL；普通状态查询仅1.961%不支持优先新增小缓存。下一步控制capturePage测量观察开销，区分Studio普通重绘与截图触发的GPU命令工作，再针对真实来源减少重复提交；不得把截图开销或GPU进程CPU当硬件GPU执行。32MiB失败和缺失线程时钟保留，服务聚焦采样GC/Blink未采集。保持NativeUI2、preserveDrawingBuffer:true/desynchronized:false、RAF-only、0/4ms两次准备及完整校验；普通输入重复/16.7ms整帧/全宿主/60分钟/设备资格未完成。'
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(path=str(out),bindings=len(hashes),status=record['status'])))
