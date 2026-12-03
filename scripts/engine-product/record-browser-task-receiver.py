"""Bind browser queue attribution and receiver phase evidence; keep acceptance pending."""
import datetime, hashlib, json, pathlib, shutil, tempfile
root=pathlib.Path.cwd();base=root/'artifacts/engine-product/N08'
read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
def sha(p):
    with open(p,'rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
hashes={}
def bind(p):
    p=pathlib.Path(p).resolve();hashes[str(p)]=sha(p);return p
def verify(mapping):
    for file,h in mapping.items():assert sha(file)==h,(file,h);bind(file)
previous=bind(base/'callback-queue-progress-6rg3f4lq/result.json');verify(read(previous)['hashes'])
contracts=[]
for name in ['N08-BROWSER-TASK-QUEUE-TRACE','N08-PUBLICATION-RECEIVER-PHASES']:
    p=bind(root/'docs/development/contracts'/(name+'.json'));spec=read(p)
    for row in spec['sources']:
        assert sha(bind(row['path']))==sha(bind(row['snapshot']))==row['sha256']
    contracts.append(str(p))
gates=[]
for folder in ['run-a9vlZT','run-1Xgwnz']:
    p=bind(root/'artifacts/engine-functional/N08/input-tail-trace'/folder/'result.json');g=read(p)
    assert g['status']=='PASS' and not g['skips'] and not g['failures'] and not g['changedInputs'] and len(g['cases'])==1 and g['cases'][0]['status']=='PASS'
    verify(g['hashes']);verify(g['artifactHashes']);gates.append(dict(path=str(p),scope=g['scope'],cases=g['cases'],versions=g['versions']))
windows=[]
for label,folder,p95,budget,extra in [
    ('bounded-browser','input-capture-page-prepared-ywphOZ/capture-r8zqwN',142.9625,'FAIL',['callback-queue-analysis','browser-task-analysis','browser-task-source-mapping']),
    ('receiver-phases','input-capture-page-prepared-lTLtZ9/capture-pU35Fn',97.9149,'PASS',['publication-receiver-analysis'])]:
    p=bind(base/folder/'result.json');r=read(p)
    assert r['status']=='PASS' and r['retirement']==dict(checked=13,alive=[]) and r['exit']==dict(code=0,signal=None)
    assert r['webglContext']['desynchronized'] is False and r['webglContext']['preserveDrawingBuffer'] is True
    assert r['finalRuntime']['status']=='paused' and 'hostScheduleOverload' not in r['finalRuntime']
    assert abs(r['inputSummary']['p95UpperBoundMs']-p95)<.001 and r['inputSummary']['budget']==budget
    analyses={}
    for name in ['input-latency-analysis','input-tail-stage-analysis','input-gpu-timing-analysis']+extra:
        a=read(bind(p.parent/(name+'.json')));verify(a['hashes']);analyses[name]={k:v for k,v in a.items() if k!='hashes'}
    assert len(analyses['input-latency-analysis']['negativeControls'])==5 and len(analyses['input-tail-stage-analysis']['negativeControls'])==3
    gpu=analyses['input-gpu-timing-analysis'];assert len(gpu['negativeControls'])==10
    a=gpu['animation'];assert a['queries']['created']==a['queries']['deleted']==a['measured'] and not a['queries']['live'] and not a['pending']
    boundary=None
    if label=='bounded-browser':assert a['measured']==161 and not a['measuredWithoutCompletedFence']
    else:
        assert a['measured']==151 and a['measuredWithoutCompletedFence']==[151]
        trace=r['presentationInputTrace'];last=trace['gpu']['rows'][-1]
        assert last['ordinal']==151 and last['fenceId']==trace['candidates']==697 and last['status']=='MEASURED'
        events=[row for row in trace['rows'] if row[2]==697 and row[0] in [1,2,3,4]]
        assert events[0][0]==1 and all(row[0]==2 and row[3]==37147 for row in events[1:]) and len(events)>1
        boundary=dict(query=last,scalarEvents=events,status='TERMINAL_QUERY_MEASURED_AND_DELETED_HOST_FENCE_NOT_COMPLETED_AT_TRACE_STOP')
    windows.append(dict(label=label,raw=str(p),input=r['inputSummary'],commits=analyses['input-latency-analysis']['commits'],retirement=r['retirement'],animationQueries=a['queries'],terminalAnimationBoundary=boundary,analyses=analyses))
b=windows[0]['analyses']['browser-task-analysis'];p=windows[1]['analyses']['publication-receiver-analysis']
assert b['marks']==22 and b['completedJobsInWindow']==332 and len(b['negativeControls'])==11 and b['markMapping']['maximumSpreadUs']<=2
assert b['callbackContainment']['matches']=={'1':323,'0':6,'2':3}
assert p['rows']==1020 and len(p['pairedInputs'])==120 and len(p['negativeControls'])==10
for prefix in ['browser-task','publication-receiver']:
    for p in base.glob(prefix+'*.log'):
        if not p.name.endswith('-record.log'):bind(p)
    for folder in base.glob(prefix+'-build-adapter-*'):
        for p in folder.iterdir():
            if p.is_file():bind(p)
for folder in base.glob('browser-task-capture-adapter-*'):
    for p in folder.iterdir():
        if p.is_file():bind(p)
bind(base/'browser-task-before-gny_vcsy/analyzer-before-missing-function-metadata.py')
bind(base/'browser-task-before-gny_vcsy/record-before-terminal-fence-boundary.py')
for name in ['browser-task-trace-observer.mjs','capture-browser-task-trace.mjs','analyze-browser-task-trace.py','prepare-publication-receiver-phases.mjs','analyze-publication-receiver-phases.py','record-browser-task-receiver.py']:
    bind(root/'scripts/engine-product'/name)
out=pathlib.Path(tempfile.mkdtemp(prefix='browser-task-receiver-progress-',dir=base))
report=dict(identity='n08-browser-task-receiver-progress/1',status='BOUNDED_QUEUE_WORK_AND_RECEIVER_PHASES_VALIDATED_PRODUCTION_UNCHANGED',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),previous=str(previous),contracts=contracts,gates=gates,windows=windows,
    findings=[
        'First20 browser trace sealed17,113,485bytes/76,794events/22marks; explicitmark offset spread1us, no loss/overflow.2,357.8mswindow contains332complete queue intervals:140RAF,141task0,51task4. Timestamp containment has323unique,6unmatched,3ambiguous callbacks; no invented native timerID matching.',
        'task0 wait total449.4ms partitioned into13.606GC/247.385script/107.372style-layout-paint/74.885otherobserved/6.152uncovered. Nested spans are clipped and unioned; this establishes observed overlap, not OS scheduling/timer clamp/GPU causality. RAF includes vsync;task4 includes requested delay. Different job kinds and function keys cannot be added.',
        'Exact diagnostic bundle source map identifies private runtime publication receive162.795ms and React scheduled root task83.581ms within task0 windows. Function scopes may nest and include GC. Main-thread publication and UI work deserve investigation; replacing the dispatch API alone did not help in the preceding counterfactual.',
        'Separate receiver-phase build preserves production behavior and all original checks.1020serial-contiguous complete rows include779changedTick/240sameTick plus1initialboundary; all120input storeevents pair to exactly one publish interval. Totalreceiver median.9/P951.3ms; apply median.4/P95.6ms, privateownership median.5/P95.6ms. Ten corruption controls pass, nooverflow/errors/incomplete rows. Quantized zero is not zero work; deferred React excluded from synchronous publish.',
        'Browser run input142.9625msFAIL; receiver run97.9149msPASS on the unchanged production implementation with different diagnostic probes. This is not a candidate/control optimization result or stable ordinary qualification. Both original120pixel/input/ledger/audio/13processretirement pass. Browser161animation queries fully measured/paired/deleted. Receiver151measured/deleted,150completed hostfence pairs; terminal query151/fence697 remains pending at trace stop after two original pending polls and is explicitly unpaired. Normal no-flicker composition unchanged.',
        'The first browser analyzer assumed every FunctionCall had metadata and failed. Exact source and error log preserved; missing metadata is now explicitly unattributed, never guessed. Eleven corruption controls and nested union assertions pass. All diagnostic entry scripts passed node syntax checks. Initial record writer incorrectly required no terminal hostfence boundary; its failure and source are retained, and the actual final query151/fence697 pending events are now asserted and reported without claiming completion.',
        'Source inspection finds generic patch freeze followed by private ownership traversal of changed data. This is a candidate duplicate-work path, not a measured savings claim; no production rewrite or relaxed validation was made.'],
    next='Freeze a narrow contract and count the two existing ownership traversals on actual publications. If confirmed, integrate private ownership at patch construction to avoid redundant traversal while preserving generic frozen-accessor/copy semantics, cycles/DTO checks, failed-baseline isolation, ordered admission, listener delivery and resource retirement. Require original lifecycle/port/differential assertions and ordinary candidate/control input windows; reject if no measured benefit. Preserve normal composition,READ,2prechecks,all load/quality/budgets.',
    limitations=['N08-02 staysIMPLEMENTING;all3acceptanceNOT_RUN. Completeframe16.7ms,stableordinary100ms and CPU/GPU/composition qualification remain incomplete.','N06listening deferred;N08-01privilegedheap awaits actual admin terminal. Historical failure/skip/device boundaries remain.'],hashes=hashes)
result=out/'result.json';result.write_bytes((json.dumps(report,ensure_ascii=False,indent=2)+'\n').encode())
planpath=root/'docs/development/ENGINE-PLAN.json';plan=read(planpath);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
assert not any('browser-task-receiver-progress-' in e for e in task['evidence'])
shutil.copyfile(planpath,out/'ENGINE-PLAN.before.json');task['evidence'].append(result.relative_to(root).as_posix())
task['implementation']['completed'].append('完成有界浏览器任务与接收分段定位：前20输入17.11MB/76794事件/22标记，时钟偏移离散1us且零丢失；332队列区间按嵌套去重，141个0ms任务449.4ms排队中443.248ms为已观察工作，6.152ms未覆盖，不能归因为钳制/OS/GPU。源码映射确认私有publication接收和React任务；323唯一/6未匹配/3歧义时序关联显式保留。另1020条连续接收分段与120输入store事件唯一对应，779变Tick/240同Tick/1边界；接收中位0.9/P95 1.3ms，apply中位0.4、ownership中位0.5ms。11+10负控通过；初版缺FunctionCall元数据分析失败及源快照留档。两轮原120像素/ledger/audio/13进程退休通过，输入142.9625ms FAIL与97.9149ms PASS均为不同诊断探针下的未改生产逻辑，不当成优化或稳定验收。生产正常合成/READ/2预检查不变；下一步验证patch冻结后private所有权再遍历的重复成本，保留所有通用不可变及失败语义。')
task['implementation']['remaining'][0]='继续解决普通输入稳定超100ms问题；生产仍为阴影准备lv5tJF版本。浏览器332任务区间表明0ms排队主要与publication/React/绘制工作重合，不能靠换派发API或增加轮询。接收分段1020记录中apply约0.4ms、private ownership约0.5ms；下一步冻结窄契约、核对patch泛型冻结与私有遍历重复计数，再试私有所有权在patch构造时复用，保留泛型accessor复制/循环/DTO/失败baseline/准入/监听/回收。必须通过原生命周期和真实port检查、普通候选对照输入，未获收益撤回。97.9149ms仅单轮诊断PASS，保留142.9625及历史FAIL，不提升N08-02验收；N06/N08-01暂缓不变。'
planpath.write_bytes((json.dumps(plan,ensure_ascii=False,indent=2)+'\n').encode());print(json.dumps(dict(result=str(result),files=len(hashes),gates=len(gates))))
