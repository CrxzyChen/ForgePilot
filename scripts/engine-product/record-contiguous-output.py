"""Bind ordinary contiguous output integration, failures, lifecycle and input measurements."""
import datetime
import hashlib
import json
import pathlib
import re
import shutil
import tempfile

root=pathlib.Path.cwd();base=root/'artifacts/engine-product/N08'
read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'));hashes={};substitutions=[];archives={}
def sha(p):
    with open(p,'rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def bind(p):
    p=pathlib.Path(p).resolve();hashes[str(p)]=sha(p);return p
def archive(p):
    p=bind(p);archives[sha(p)]=p
for pattern in ['contiguous-output-before-*','contiguous-output-first-failed-*','contiguous-output-hint-current-*']:
    for folder in base.glob(pattern):
        if folder.is_dir():
            for p in folder.iterdir():
                if p.is_file():archive(p)
for name in ['contiguous-output-check-before-count-fix.mjs','contiguous-output-check-before-partial-boundary.mjs',
             'contiguous-output-window-before-reporting.mjs','contiguous-output-before-reporting-contract.json']:
    archive(base/name)
def verify(mapping):
    for p,expected in mapping.items():
        if sha(p)==expected:bind(p)
        else:
            assert expected in archives,(p,expected)
            q=archives[expected];assert sha(q)==expected
            row=dict(source=p,expectedSha256=expected,snapshot=str(q))
            if row not in substitutions:substitutions.append(row)

contract_path=bind(root/'docs/development/contracts/N08-CONTIGUOUS-CONTROLLER-OUTPUT.json');contract=read(contract_path)
hint_path=bind(root/'docs/development/contracts/N08-CONTIGUOUS-OUTPUT-READ-HINT.json');hint=read(hint_path)
previous=bind(root/contract['baseline'])
gates=[]
for name,expected in [
    ('original-async','PASS'),('gpu-current','FAIL'),('gpu-bind-fixed','PASS'),('gpu-ranges','PASS'),
    ('window','FAIL'),('window-reporting','PASS'),('input','PASS'),('tail','PASS'),
    ('read-hint-gpu','PASS'),('read-hint-window','PASS'),('read-hint-tail','PASS'),
    ('adjacent-original','PASS'),('read-hint-repeat','PASS'),('admission','PASS'),
]:
    log=bind(base/('contiguous-output-'+name+'.log'))
    matches=re.findall(r'D:\\game-creator\\artifacts\\engine-functional\\[^\r\n;]+\\run-[A-Za-z0-9]+',log.read_text(encoding='utf8'));assert len(matches)==1,(name,matches)
    path=bind(pathlib.Path(matches[0])/'result.json');g=read(path)
    assert g['status']==expected and not g['skips'] and not g['changedInputs']
    assert bool(g['failures'])==(expected=='FAIL')
    assert all(c['status'] in ['PASS','FAIL'] for c in g['cases'])
    if expected=='PASS':assert all(c['status']=='PASS' for c in g['cases'])
    verify(g['hashes']);verify(g['artifactHashes'])
    gates.append(dict(name=name,path=str(path),status=expected,scope=g['scope'],cases=g['cases'],failures=g['failures']))
by_name={g['name']:g for g in gates}
original=by_name['original-async']['cases'][0]['details'];assert len(original['cases'])==10 and original['ownedAfterClose']==0
gpu=by_name['read-hint-gpu']['cases'][0]['details']
assert len(gpu['cases'])==10 and len(gpu['rangeCases'])==4 and gpu['fullOutputValidation'] is True and gpu['blockingWaits']==0
assert [gpu[k] for k in ['actualFieldsCompared','multichunkFieldsCompared']]==[3145728,6291456]
assert gpu['rangeCases'][-1]['fields']==6287360 and gpu['rangeCases'][-1]['polls']>=2
assert gpu['ownedAfterClose']==0 and gpu['pool']['copiedOutputBytes']==0 and gpu['pool']['directOutputBytes']>0
assert gpu['pool']['residentGpuPayloadBytes']==gpu['pool']['residentOutputArenas']==gpu['pool']['spareOutputArenaBytes']==0
admission=by_name['admission']['cases'][0]['details'];assert admission['negativeCases']==6 and admission['contexts']==2 and admission['ownedAfterClose']==0
window=by_name['read-hint-window']['cases'][0]['details']
assert window['actualPngEqual'] and window['pointerEqual'] and window['devicePngEqual'] and window['ownedAfterClose']==0
assert window['sceneRegions']==[672,672,672]
before,game,scene=[read(bind(p)) for p in window['paths']]
for s in game['samples']:
    assert s['selected']['gpu']['copiedOutputBytes']==0 and s['selected']['gpu']['directOutputBytes']>0
    assert s['selected']['gpu']['residentStagingGpuBytes']==0 and s['selected']['gpu']['residentOutputArenas']>0
    assert s['visibility']['mainSubmissions']>0 and s['visibility']['shadowSubmissions']>0
assert before['samples'][-1]['selected']['gpu']['copiedOutputBytes']==9437184
assert before['samples'][-1]['selected']['gpu']['residentStagingGpuBytes']==3145728
assert game['samples'][-1]['selected']['gpu']['directOutputBytes']==9437184

windows=[]
for label,folder,all120 in [
    ('copy-hint-standard','input-capture-page-prepared-0sV8EQ/capture-sbr4EQ',False),
    ('copy-hint-all120','input-capture-page-prepared-0sV8EQ/capture-lQrK8q',True),
    ('read-hint-all120','input-capture-page-prepared-rJDXUY/capture-KKUP6J',True),
    ('adjacent-original','input-capture-page-prepared-6WZWcf/capture-xOkfsu',True),
    ('read-hint-repeat','input-capture-page-prepared-rJDXUY/capture-z9ZXF7',True),
]:
    path=bind(base/folder/'result.json');raw=read(path);latency=read(bind(path.parent/'input-latency-analysis.json'))
    assert raw['status']=='PASS' and raw['retirement']==dict(checked=13,alive=[])
    assert raw['webglContext']['desynchronized'] is False and raw['finalRuntime']['status']=='paused' and 'hostScheduleOverload' not in raw['finalRuntime']
    assert latency['status']=='COLLECTION_VALIDATED' and latency['budget']=='FAIL' and latency['upperBoundMs']['samples']==120 and len(latency['negativeControls'])==5
    verify(latency['hashes'])
    row=dict(label=label,raw=str(path),input=latency['upperBoundMs'],budget=latency['budget'],commits=latency['commits'],
        initialReadiness=raw['renderReadiness'],resolvedReadiness=raw['coldReadiness'][-1])
    assert raw['coldReadiness'][-1]['retry'] is False and raw['coldReadiness'][-1]['tick']=='1'
    if all120:
        stage=read(bind(path.parent/'input-tail-stage-analysis.json'));timing=read(bind(path.parent/'input-gpu-timing-analysis.json'))
        assert stage['status']=='ALL120_STAGES_VALIDATED' and len(stage['negativeControls'])==3
        assert timing['status']=='MEASURED_NOT_QUALIFIED' and len(timing['negativeControls'])==10
        assert timing['animation']['queries']['created']==timing['animation']['queries']['deleted'] and not timing['animation']['measuredWithoutCompletedFence']
        verify(stage['hashes']);verify(timing['hashes'])
        row.update(stages=stage['stages'],animation={k:v for k,v in timing['animation'].items() if k!='pairs'})
    windows.append(row)
assert len(windows[1]['animation']['pending'])==1
assert all(not windows[i]['animation']['pending'] for i in [2,3,4])
switch=read(bind(base/'contiguous-output-baseline-switch.json'))
for r in switch['sources']:assert sha(bind(r['path']))==r['currentSha256']
production=[dict(path=str(bind(r['path'])),sha256=sha(r['path'])) for r in contract['sources']]
skinner=pathlib.Path(contract['sources'][0]['path']).read_text(encoding='utf8');old=pathlib.Path(contract['sources'][0]['snapshot']).read_text(encoding='utf8')
shader=lambda s:s[s.index('const vertexShader ='):s.index('export class WebGlSkinner')]
assert shader(skinner)==shader(old)
for p in base.glob('contiguous-output-*.log'):bind(p)
for name in ['check-contiguous-output.mjs','check-contiguous-output-window.mjs','check-contiguous-arena-admission.mjs','record-contiguous-output.py']:bind(root/'scripts/engine-product'/name)
out=pathlib.Path(tempfile.mkdtemp(prefix='contiguous-output-progress-',dir=base))
report=dict(identity='n08-contiguous-output-progress/1',status='ORDINARY_CONTIGUOUS_OUTPUT_IMPLEMENTED_INPUT_BUDGET_NOT_MET',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    previous=str(previous),contract=str(contract_path),readHintContract=str(hint_path),productionSources=production,archivedSourceSubstitutions=substitutions,gates=gates,windows=windows,
    workEvidence=dict(before=before['samples'][-1]['selected']['gpu'],current=game['samples'][-1]['selected']['gpu'],mainAndShadow=game['samples'][-1]['visibility']),
    findings=[
        'Ordinary selectedSkinModelsTransaction now calls beginAsyncContiguousBatch.128controller outputs occupy disjoint64byte-aligned ranges in one private arena, with no gather copies. Whole-output readback/finite/bounds validation still precedes publication; large arenas read bounded chunks including a chunk boundary inside a row. Original synchronous andindividual async methods keep their behavior. No publicSDK/IR orshader arithmetic/scheduler change.',
        'Each lease carries immutable offset/length; mainposition,normal,tangent,outline andshadow bindings honor the offset. An arena remains fully charged while any row is live; only whollyunleased storage may recycle,atmostone spare. Mixedcached/new rows,heldoldpublications,duplicate release,budget rejection,reuse,latefailures,cancel anddevice recovery retain isolation.',
        'Original individual async10subcases pass. Contiguous variant preserves those assertions with range-aware reads,plus4range groups:3,145,728normal+6,291,456multichunk+6,287,360partial-row fields.6actual admission negatives cover forgedtoken,foreigncontext,size,mixedcontexts,requestbudget anddisposedkernel; two actualcontexts,exact simple outputs,bindingrestore andstrictsingledeletion pass. Allresources retire;no blocking clientWaitSync flags/timeouts.',
        'First actual contiguousGPU run failedGL1282 because allocation leftCOPY_WRITE bound to the output; binding is now restored before transform feedback. First window gate failed because new arena counters were omitted from the aggregate report; counters now propagate. Both failing gates, two earlier adapter errors,generatedsources andexact earlier production/contract bytes are preserved. No original assertion was removed.',
        'Actual frozen/current wholewindow PNG,input/Scene672regions,5200msidle anddevice recovery pass,including672shadow submissions. Three fixture snapshots:old9MiB gather copies and3MiB staging;new9MiB directoutput,0gather and0staging. This is work/storage evidence,not globalmemory qualification.',
        'InitialDYNAMIC_COPY arena ordinaryinputP95=133.7911/126.6198msFAIL;all120GPU P95=6.643712ms,readback/validationP95=9.1ms. One finalquery remainedunmeasured andwas retired,not fabricated. DYNAMIC_READ matches mandatoryCPUreadback:twoall120windowsP95=111.2778/109.6351msFAIL,GPU P50=4.645376/4.60032ms,P95=7.031808/6.915072ms,validationP95=4.6/4.6ms. All326queries retired. Hint doesnot guaranteephysicalplacement.',
        'Interleaved frozenoriginalall120windowP95=141.3976msFAIL,GPU P50=6.836736/P95=18.784256ms,validationP95=4.5ms. Current sevenfiles were restoredafterit andhash-verified. Togetherwithzero-copy counters,this supports retaining theworkreduction; it doesnot provea universalend-to-endspeedup or100msqualification. Earlier106.8632msoriginalwindow remainsvalidhistory.',
        'All600inputs preserve pixel/identity/ledger/warmup and13process retirement perwindow. Initial one-pixelwide pre-ready VIEWPORT_REQUEST_INVALID/retry remainsvisible inrawrecords forbotholdandnew; eachresolves atTick1 beforemeasurement. No startupqualification isclaimed. Normalcomposition andowner-confirmedno wholewindowflicker remain.',
    ],
    next='Continue ordinary animation submission optimization:128separate transform-feedback draws remain although gathering isgone. Evaluate instanced grouping bycompatible private input kernel withper-instance palette/morph data andcontiguous output ranges. Freeze grouping/output-order/ownership/resourcebudget contracts,keepall8weightterms,originalfailures,fulloutputvalidation andordinarylifecycle. GPU/CPU/input separately measured;100msbudget andquality/scale unchanged.',
    limitations=['N08-02 remainsIMPLEMENTING andall3acceptanceNOT_RUN. Currentbestcandidate109.6351msstillFAIL100ms;fullframe/defaultinput/crossprofile/physicalscanout/memory qualification incomplete.',
        'N06 owner-deferred listening andadminheapterminal dependency unchanged. No install,publication,packaging oruserclient replacement.'],hashes=hashes)
result=out/'result.json';result.write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance']);assert not any('contiguous-output-progress-' in p for p in task['evidence'])
shutil.copyfile(plan_path,out/'ENGINE-PLAN.before.json');task['evidence'].append(result.relative_to(root).as_posix())
task['implementation']['completed'].append('普通controller入口接入私有连续输出范围，128个输出不再汇集复制；主画面/法线/切线/轮廓/阴影传递偏移，整块保有期间全额计费，仅整块无租约时复用。原异步10子项保留，新路径同断言及4组范围/跨行检查通过，共15724544字段；另6项真实双上下文准入负例、整窗像素/输入/静止/设备/回收通过。保留初次GL1282绑定错误、漏传聚合计数的窗口失败和2次适配器错误。旧3帧9MiB复制+3MiB汇集缓冲，新路径均为0；采用DYNAMIC_READ后两轮120输入P95=111.2778/109.6351ms仍FAIL，GPU中位数4.645376/4.60032ms、验证P95约4.6ms。相邻原路径141.3976ms/GPU中位数6.836736ms；七文件已恢复新实现。初版COPY提示及1个未完成但已回收查询完整保留，未宣称全面性能资格。')
task['implementation']['remaining'][0]='继续减少普通动画提交：连续输出已消除汇集复制，但仍有128次独立transform-feedback绘制。评估按兼容私有输入kernel合并实例提交及每实例palette/morph数据，先冻结分组/范围顺序/所有权/资源预算，保留8项权重、完整校验、原失败和实际生命周期；不得按场景对象开分支。当前候选输入P95=109.6351ms仍超100ms，GPU中位数4.60032ms；宿主/查询/真实呈现分别判定。保持无闪烁设置、2次预检查、质量/规模/预算及跨档位/物理呈现/内存设备暂缓。'
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(result),files=len(hashes),gates=len(gates),windows=len(windows),sources=len(production))))
