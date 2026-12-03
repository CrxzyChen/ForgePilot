"""Bind actual measurements and preserve failed diagnostics without upgrading gates."""
import datetime, hashlib, json, pathlib, tempfile

root=pathlib.Path.cwd();base=root/'artifacts/engine-product/N08';hashes={};seen=set()
def read(p):return json.loads(pathlib.Path(p).read_text(encoding='utf8'))
def bind(p,expected=None):
    p=pathlib.Path(p).resolve();key=str(p)
    if key not in hashes:
        with p.open('rb') as f:hashes[key]=hashlib.file_digest(f,'sha256').hexdigest()
    assert expected is None or hashes[key]==expected,(p,expected,hashes[key])
    return p
def bound(p):
    p=bind(p);r=read(p)
    if p in seen:return r
    seen.add(p)
    for kind in ('hashes','sourceHashes','artifactHashes','projectHashes'):
        for file,h in r.get(kind,{}).items():
            file=bind(file,h)
            if file.name=='prepared.json':bound(file)
    return r
def gate(name,run,status='PASS'):
    p=root/'artifacts/engine-functional/N08'/name/run/'result.json';r=bound(p)
    assert r['status']==status and len(r['cases'])==1 and not r['skips']
    if status=='PASS':assert r['cases'][0]['status']=='PASS' and not r['failures']
    else:assert r['failures']
    return str(p)

windows=[]
specs=[('studio-engine-profile-window','run-pfDDS4','studio-engine-profile-prepared-f70Fo3','capture-Y7PwX9'),
       ('studio-engine-profile-window','run-IrlMGL','studio-engine-profile-prepared-T4XGsC','capture-AHpiDq'),
       ('profile-hardware-window','run-SdDIIH','studio-engine-profile-prepared-f70Fo3','capture-uN0Ndf'),
       ('profile-hardware-window','run-uj7nIg','studio-engine-profile-prepared-T4XGsC','capture-y73VHM')]
for name,run,parent,capture in specs:
    g=gate(name,run);p=base/parent/capture/'result.json';r=read(bind(p));bound(base/parent/'prepared.json')
    assert r['status']=='PASS' and r['retirement']==dict(checked=13,alive=[])
    assert len(r['negativeControls'])==12 and r['draws']['failedDraws']==0
    frames=r['draws']['frames'][600:];assert len(frames)==3600
    interval_ms=frames[-1]['drawStartMs']-frames[0]['drawStartMs']
    hardware=r.get('rendererHardware')
    if hardware:
        assert hardware['attributes']['preserveDrawingBuffer'] and not hardware['attributes']['desynchronized']
    windows.append(dict(raw=str(p),gate=g,preset=r['measurement']['profile']['preset'],measurement=r['measurement'],
        successfulCallbackRate=(len(frames)-1)*1000/interval_ms,rateIntervals=len(frames)-1,rateIntervalMs=interval_ms,
        attempts=r['draws']['attempts'],pending=r['draws']['pending'],hardware=hardware,negativeControls=12))
assert windows[2]['hardware']['unmaskedRenderer']==windows[3]['hardware']['unmaskedRenderer']

prior=base/'input-capture-page-prepared-lZs7P3';partitions=[]
for capture in ('capture-Y6nA8J','capture-Y5n8KO'):
    a=bound(prior/capture/'native-wait-partition-analysis.json');m=bound(prior/capture/'native-wait-callback-map.json')
    assert len(a['negativeControls'])==4 and len(a['originalNegativeControls'])==14
    partitions.append(dict(path=str(prior/capture/'native-wait-partition-analysis.json'),windowMs=a['windowMs'],
        cacheWaitMs=a['cacheWaitUnion']['totalMs'],exclusiveMs=a['cacheWaitUnion']['exclusiveMs'],
        decodeExcludingGC=a['deserialize']['excludingGC'],mappedCallbacks=m['rows'],negativeControls=18))
frame=bound(prior/'capture-Y5n8KO/current-frame-boundary-analysis.json')
assert len(frame['rows'])==120 and len(frame['negativeControls'])==4 and frame['originalNegativeControls']==37

port=base/'input-capture-page-prepared-xi03nH/capture-50JL6O'
port_gate=gate('port-stage-trace','run-DEoyED')
stage=bound(port/'port-stage-analysis.json');raw=read(bind(port/'result.json'))
assert stage['stageCount']==796 and len(stage['negativeControls'])==5 and stage['originalNegativeControls']==14
assert raw['retirement']==dict(checked=13,alive=[]) and raw['inputSummary']['budget']=='FAIL'
assert len(raw['presentationInputTrace']['rows'])>16384 and raw['presentationInputTrace']['overflow']==0
# Preserve the failed old optional causal-trace cap. Run its unchanged full PNG,
# ledger and five corrupt-input controls separately, without removing trace data.
input_source=root/'scripts/engine-product/analyze-input-latency.py'
namespace={'__file__':str(input_source)}
import sys
previous_argv=sys.argv
sys.argv=[str(input_source),str(port/'result.json')]
try:
    prefix=input_source.read_text(encoding='utf8').split("\ntrace=raw.get('presentationInputTrace');causal=None\n")[0]
    assert 'negative=[]' in prefix
    exec(compile(prefix,str(input_source),'exec'),namespace)
finally:sys.argv=previous_argv
assert len(namespace['negative'])==5
input_check=dict(identity='n08-port-stage-pixel-ledger-check/1',status='PIXELS_LEDGER_AND_FIVE_CONTROLS_PASS_OLD_OPTIONAL_TRACE_CAP_FAIL',
    qualification='NOT_RUN',input=raw['measurement']['input'],negativeControls=namespace['negative'],
    retainedOptionalTraceFailure=dict(log=str(base/'port-stage-input-analysis.log'),rows=len(raw['presentationInputTrace']['rows']),oldLimit=16384,currentFenceLimit=32768),
    hashes={str(bind(p)):hashes[str(pathlib.Path(p).resolve())] for p in [input_source,port/'result.json',port/'ledger.json',*namespace['files']]})
check_path=port/'port-stage-pixel-ledger-check.json'
with check_path.open('x',encoding='utf8') as f:json.dump(input_check,f,indent=2);f.write('\n')
bind(check_path)
failed_gate=gate('port-stage-trace','run-EXVTxd','FAIL')
failure=base/'input-capture-page-prepared-xEbh32/capture-KESu4o'
failed=read(bind(failure/'result.json'));retired=read(bind(failure/'verified-retirement.json'))
assert failed['status']=='FAIL' and len(failed['inputs'])==0 and retired['checked']==13 and not retired['alive']

contract=bound(root/'docs/development/contracts/N08-STABLE-CADENCE-PRESENTATION.json')
production={p:h for p,h in contract['hashes'].items() if '/studio/' in p.replace('\\','/')}
production.update({str(root/'studio/presentation/selected-animation-actors.ts'):'c68bb10d9c19eb4ae1d9b79e6d680cce23ea8ae25ad5aa4aff7e27063a1a1cae',
    str(root/'studio/electron/renderer/studio-animation-control-cache.ts'):'5c3e0714bad2092b747b7288149e642880e483c056d1d54d7a47862f4a353d43'})
for p,h in production.items():bind(p,h)
for name in ('N08-CURRENT-PRESET-CADENCE.json','N08-PRESET-HARDWARE-BINDING.json','N08-NATIVE-WAIT-PARTITION.json','N08-PORT-STAGE-TRACE.json'):bind(root/'docs/development/contracts'/name)
for name in ('analyze-current-frame-boundary.py','check-profile-hardware-window.mjs','analyze-native-wait-partition.py','map-native-wait-callbacks.mjs','prepare-port-stage-trace.mjs','prepare-port-stage-trace-with-observers.mjs','capture-port-stage-trace.mjs','analyze-port-stage-trace.py'):bind(root/'scripts/engine-product'/name)
for pattern in ('current-preset-*.log','current-react-boundary*.log','native-wait-*.log','port-stage-*.log','native-partition-targeted-lint.log'):
    for p in base.glob(pattern):bind(p)
bind(base/'current-preset-hardware.json');bind(pathlib.Path(__file__))
record=dict(identity='n08-native-partition-progress/1',status='NATIVE_DECODE_GC_BROWSER_AND_PORT_STAGES_MEASURED_NO_PRODUCTION_OPTIMIZATION',
    createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),qualification='NOT_RUN',
    previous='artifacts/engine-product/N08/actor-revision-progress-ia87gu8t/result.json',windows=windows,partitions=partitions,
    frameBoundary=dict(path=str(prior/'capture-Y5n8KO/current-frame-boundary-analysis.json'),commitToFrame=frame['commitToFrameMs'],frameToCandidate=frame['frameToCandidateMs'],negativeControls=41),
    portStages=dict(gate=port_gate,path=str(port/'port-stage-analysis.json'),groups=stage['groups'],windowMs=stage['windowMs'],stages=796,
        input=raw['measurement']['input'],negativeControls=19,pixelLedgerCheck=str(check_path)),
    failures=dict(missingObserver=dict(gate=failed_gate,raw=str(failure/'result.json'),retirement=str(failure/'verified-retirement.json')),
        quantizedZeroDurationParentJoin=str(base/'port-stage-partition-analysis.log'),oldOptionalInputTraceCap=str(base/'port-stage-input-analysis.log')),
    production=dict(changed=False,preservedHashes=production),
    findings=[
        'Exact120same-Tick joins: admitted store to viewport assignment mean0.250833ms/P950.4ms; frame to candidate mean9.989167ms. Earlier serial candidate/main-fence occupancy, not React delivery alone, dominates this boundary.',
        'Current3d windows successfulcallback rates43.7314 and30.6612/s with1504 and3608 pending attempts;2d59.9501 and53.8102/s withzero pending. All native600-to4200 intervals remainapproximately60Hz. Keep slower repeats. Rates use3599intervals among3600 measuredcallbacks; not physical FPS or GPU elapsed time.',
        'Only latter two windows bind actual RTX3060LaptopANGLE/D3D11 adapter. First pair only has inventory and cannot inherit that binding. Standard2d antialiasfalse and3d antialiastrue are original preset differences. No causal GPU or power attribution fromthese uncontrolled repeats.',
        'Two existing no-CPU traces contain176/185 explicit deserialize spans. ExcludingGC mean0.18060/0.18897ms acrossallmessages; runtimeport getters separately~0.435/0.447ms. Cachewait unions attribute20.809/21.496ms toexplicitdeserialize and6.776/4.371ms toGC; completewindows are946.801/1027.2ms. Do notaddwholewindowcosttopercallbacklatency.',
        'Mapped cache-wait callback enclosure: publicationport37.953/47.174ms,Reactmicrotasks25.183/28.934ms. These includeJS anduntracednativecalls,notpure native CPU. Layout/paint26.018/29.549ms. No evidenceGC dominates cacheblocking.',
        'NewnoCPUcapture resolves796stagepairs across92publications.76patchmerges average0.538158ms;92controllerunpacks0.169565ms;76deltavalidations0.113158ms;92finalpayloadownership0.045652ms. Patchmerge40.9mswhole/27.2mscachewait islargestmeasuredpublicationstage, stillnotasingletens-of-ms blocker. Decode,GC andnestedstages partitioned exclusively.',
        'Newdiagnostic120inputP95114.5298msFAIL retained; originalpixel/ledger/fivecontrols pass. Old inputanalyzer optionaltrace16384cap fails onthislongerdiagnostic; unchanged current32768fencebound and9controls pass. Neitherfailure norbudget is waived.',
        'First diagnostic build omittedexistingfence/hostobservers; capturefailedbeforeinputs. Rebuiltwiththeexistingobserverbuilder andpreservedfailedraw; all13ownedprocesses independentlyverifiedretired. Initialstageparentjoin failedonsix0.1ms-quantizedzerodurationchildren; monotonebegin-tokenorder resolvesownership whilekeepingstrict timecontainment.',
        'Productionunchanged. FixedvisibleUIcanvas,preservedsynchronizedWebGLandRAF-onlypublication retained. Inspectednewmixedreadinessand2dcompletewindowPNG; staticimages do notproveabsence oftemporalflicker.',
    ],
    next=[
        'Investigate whether ordinary publication work and browser tasks miss frame/cache deadlines using minimal stage evidence; prioritize measurable repeated work insidepatchmerge, but do notrepeatrejectedfor-in/cycle/arrayowner/fieldtransporttrial withoutnewmechanism andcostevidence.',
        'Require unchangedordinarycandidate/control/repeatinputevidence beforeclaiminglatencygain. Local0.54msstage doesnotjustify disablingvalidation,raisingheaplimits orchangingno-flickerpresentation.',
        'N08-02 remainsIMPLEMENTING withallacceptanceNOT_RUN. Fullpresetrepetitions,DPI,completeframe/GPU/inputandmemoryqualification remainoutstanding; userlisteningandprivilegedheapdeferrals unchanged.'
    ],hashes=hashes)
out=pathlib.Path(tempfile.mkdtemp(prefix='native-partition-progress-',dir=base))/'result.json'
out.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
p=root/'docs/development/ENGINE-PLAN.json';plan=read(p);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('继续按同线程实测区间细分原生等待：两份无CPU采样记录176/185个明确反序列化区间，扣GC均0.1806/0.1890ms；缓存等待内解码20.809/21.496ms、GC6.776/4.371ms，主要应用包围区间映射到端口37.953/47.174ms及React25.183/28.934ms，不能称为原生自耗时。新增诊断构建完成92次发布796阶段配对：补丁合并均0.538ms、控制器解包0.170ms、成员校验0.113ms、最终所有权0.046ms；原9+5及新5负控通过。120输入P95114.5298msFAIL、旧可选trace16384上限FAIL保留，独立原PNG/ledger/5负控通过；首轮缺观察器启动失败及13进程回收保留。另120同Tick加入viewport均0.251ms、P950.4ms；普通3D/2D各两窗均4200回调、原12负控及13回收，原生约60Hz；3D成功回调43.73/30.66Hz、2D59.95/53.81Hz，后两窗实绑同RTX3060。生产及防闪烁路径未改，不升级资格。')
task['implementation']['remaining'][0]='已将明确反序列化/GC/浏览器任务与发布内部阶段分开，GC仅占两份缓存等待约2–4%，补丁合并均0.54ms是发布内最大阶段但非已证明的全链路单点瓶颈；继续针对主线程工作叠加后的帧截止/缓存许可等待定位可消除重复工作，须通过普通候选/对照/复测再采用。不要重复已失败for-in、循环守卫、数组所有权或字段传输试验；不因局部耗时跳过校验、调整堆参数或改RAF-only。保留固定UI画布和同步保留WebGL，全部较慢重复及诊断P95114.53ms失败；完整帧、多剖面/重复/DPI及内存资格待验，听音/管理员堆采样暂缓。'
p.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(out),bindings=len(hashes),productionChanged=False,portStageCount=796)))
