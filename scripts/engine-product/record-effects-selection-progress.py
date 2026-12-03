"""Adopt only after the frozen ordinary comparison and lifecycle checks pass."""
import datetime, hashlib, json, pathlib, tempfile

root=pathlib.Path.cwd();base=root/'artifacts/engine-product/N08';hashes={};seen=set();captured=[]
def read(p):return json.loads(pathlib.Path(p).read_text(encoding='utf8'))
contract=root/'docs/development/contracts/N08-EFFECTS-SELECTION.json';spec=read(contract);original=spec['sources'][0]
aliases={(original['path'],original['sha256']):original['snapshot']}
def sha(p):
    with pathlib.Path(p).open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def bind(p,expected=None):
    p=pathlib.Path(p).resolve();key=str(p);actual=hashes.get(key)
    if actual is None:actual=sha(p)
    if expected is not None and actual!=expected:
        frozen=aliases.get((key,expected));assert frozen,(key,expected,actual)
        assert sha(frozen)==expected;hashes[frozen]=expected
        item=dict(original=key,sha256=expected,capturedAs=frozen)
        if item not in captured:captured.append(item)
        return pathlib.Path(frozen)
    hashes[key]=actual;return p
def bound(p):
    p=bind(p);r=read(p)
    if p in seen:return r
    seen.add(p)
    for kind in ('hashes','sourceHashes','artifactHashes','projectHashes'):
        for path,h in r.get(kind,{}).items():
            q=bind(path,h)
            if q.name=='prepared.json':bound(q)
    return r
def gate(name,run,cases):
    p=root/'artifacts/engine-functional/N08'/name/run/'result.json';r=bound(p)
    assert r['status']=='PASS' and not r['failures'] and not r['skips'] and len(r['cases'])==cases
    assert all(c['status']=='PASS' for c in r['cases'])
    return str(p),r

gates=[]
for name,run,count in [('effects-selection-window','run-2pDwYx',2),('effects-selection-window','run-7bhSVo',2),('effects-selection','run-rwj649',3)]:
    p,_=gate(name,run,count);gates.append(p)
audio_path=root/'artifacts/engine-product/N02/audio-commits-Awcwdu/result.json';audio=bound(audio_path)
assert audio['status']=='PASS' and audio['exit']==0 and len(audio['probe']['cases'])==5 and not audio['changed']
assert audio['probe']['released']==['project:first','project:second']
inputs=[]
for label,parent,capture,run in [('candidate1','input-capture-page-prepared-8MkMjF','capture-qloaMS','run-AFMb58'),
    ('control','input-capture-page-prepared-xjGGuR','capture-B9m6jy','run-hWECXJ'),
    ('candidate2','input-capture-page-prepared-8MkMjF','capture-OhTmI6','run-As1I9K')]:
    p,g=gate('input-diagnostics-off',run,1);gates.append(p)
    folder=base/parent/capture;r=read(bind(folder/'result.json'));a=bound(folder/'input-latency-analysis.json')
    assert r['status']=='PASS' and len(r['inputs'])==120 and r['retirement']==dict(checked=13,alive=[])
    assert len(a['negativeControls'])==5
    bound(base/parent/'prepared.json')
    inputs.append(dict(label=label,gate=p,raw=str(folder/'result.json'),analysis=str(folder/'input-latency-analysis.json'),
        measurement=r['measurement']['input'],negativeControls=a['negativeControls'],commits=a['commits'],retirement=r['retirement']))
control=inputs[1]['measurement']['p95UpperBoundMs']
improvements=[control-inputs[i]['measurement']['p95UpperBoundMs'] for i in (0,2)]
assert all(x>=3 for x in improvements) and all(inputs[i]['measurement']['budget']=='PASS' for i in (0,2))
assert inputs[1]['measurement']['budget']=='FAIL'

# The last capture is single-run sustained validation, not another input trial.
log=base/'effects-selection-sustained-window.log';lines=log.read_text(encoding='utf8').splitlines()
receipt=json.loads(next(s for s in reversed(lines) if s.startswith('{"raw":')))
sustained_raw=pathlib.Path(receipt['raw']);s=read(bind(sustained_raw))
gate_folder=next(s.split('; ')[1] for s in lines if s.startswith('PASS profile-hardware-window:'))
sp,sg=gate('profile-hardware-window',pathlib.Path(gate_folder).name,1);gates.append(sp)
assert s['status']=='PASS' and s['retirement']==dict(checked=13,alive=[]) and len(s['negativeControls'])==12
assert s['measurement']['profile']['preset']=='mixed' and s['measurement']['profile']['objects']==1198
assert s['draws']['failedDraws']==0 and len(s['draws']['frames'])==4200
hardware=s['rendererHardware'];assert hardware['attributes']['preserveDrawingBuffer'] and not hardware['attributes']['desynchronized']
frames=s['draws']['frames'][600:];rate=(len(frames)-1)*1000/(frames[-1]['drawStartMs']-frames[0]['drawStartMs'])
sustained=dict(gate=sp,raw=str(sustained_raw),measurement=s['measurement'],hardware=hardware,
    pending=s['draws']['pending'],attempts=s['draws']['attempts'],successfulCallbackRate=rate,rateIntervals=3599,
    negativeControls=12,retirement=s['retirement'])
assert 59.9<s['measurement']['commitWindow']['commitsPerSecond']<60.1

baseline=bound(root/'docs/development/contracts/N08-STABLE-CADENCE-PRESENTATION.json')
unchanged={p:h for p,h in baseline['hashes'].items() if '/studio/' in p.replace('\\','/') and p!=original['path']}
for p,h in unchanged.items():bind(p,h)
production=[root/'studio/electron/renderer/WorkbenchRuntimeEffects.tsx',root/'studio/electron/renderer/workbench-runtime-effects-source.ts']
for p in production:bind(p)
assert sha(original['path'])!=original['sha256']
for name in ('check-effects-selection-window.mjs','check-effects-selection.mjs','prepare-effects-selection-control.mjs'):
    bind(root/'scripts/engine-product'/name)
bind(contract);bind(original['snapshot']);bind(pathlib.Path(__file__))
for p in base.glob('effects-selection-*.log'):
    # Redirected producer stdout is completed after this report is serialized.
    # The final verifier binds that log separately, avoiding an unsealed hash.
    if p.name!='effects-selection-record.log':bind(p)
bind(base/'effects-selection-type-before-jatwn6tj/workbench-runtime-effects-source.ts')
record=dict(identity='n08-effects-selection-progress/1',status='SCOPED_EFFECTS_SUBSCRIPTION_ADOPTED_AFTER_ORDINARY_CANDIDATE_CONTROL_REPEAT',
    createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),qualification='NOT_RUN',
    previous='artifacts/engine-product/N08/native-partition-progress-mktjnouh/result.json',gates=gates,
    work=dict(stablePublications=600,stableComponentRenders=dict(before=600,after=0),freshEmptyAudioPublications=600,
        emptyAudioComponentRenders=dict(before=600,after=0),resourceListIterations=dict(before=600,after=0),resourceListSize=200),
    inputs=inputs,improvementsMs=improvements,requiredImprovementMs=3,sustained=sustained,
    lifecycle=dict(selectorCases=3,originalPreviewChecks=7,actualElectronAudioCases=5,audioReport=str(audio_path),
        audioScope='Actual React/store with lease recorder; not new physical listening or device qualification.'),
    production=dict(changed=[str(p) for p in production],hashes={str(p):sha(p) for p in production},unchangedPresentation=unchanged),
    capturedSourceBindings=captured,
    findings=[
        'Complete runtime subscription made resource/legacy effects render on every unrelated publication. Fresh empty audio arrays also invalidated immutable resource projection. Per-component selector now observes only consumed resources/events/status/observation path and preview retry revision.',
        'Empty arrays are normalized without retaining mutable empty storage; subsequently populated reused arrays are observed. Only proven immutable nonempty event/resource projections are reused. Mutable populated graphs still recompute. No whole-world snapshot is held in selected output; only current comparison state is retained.',
        'Pending/failed preview retries preserve original snapshot/projection triggers. New assetPreview map rebuilds the source. Reliable native audio still subscribes directly to every store publication; no Tick or audio commit is coalesced by this selector.',
        'Actual Electron component: both600-publication cohorts drop600renders tozero; fresh-empty-audio cohort drops600iterations of200resources tozero. Original7preview/mutable/recovery checks plus3selector lifecyclecases and5nativeaudioleasecases pass.',
        'Ordinary fullWorkbench120input candidate93.4445msPASS/control128.6182msFAIL/samecandidate96.7698msPASS. Both exceedpredeclared3ms improvement;5corruptioncontrols and13processretirements each. Inputincludesallcaptureobservationtime,notkeyboard/scanout. This is narrowmixedDPI1 evidence,notfullN08qualification.',
        'Current mixed1198object4200callback window additionally bindsactualGPU,original600warmup/3600measured,12clockcontrols,pausedhold,zero drawfailures and13retiredprocesses. Native commit rateapproximately60Hz; callback rate isnotphysicaldisplayFPS orcompleteGPUframe.',
        'Initial diagnostic probe omitted TSX loader and failedbeforelaunch; corrected. Initial selector type narrowing failedtypes/lint; pre-fix source andlogs preserved, finaltypes/lint pass. No runtimefailureorbudgetwasremoved.',
        'Fixedpresenter,preserveDrawingBuffertrue,desynchronizedfalse,RAF-onlypublication andtwo0/4msprep tasks unchanged. StaticPNG inspection supportscompleteUI/gamepicture butdoesnotconstituteindependenttemporal flickermeasurement.'
    ],next=[
        'Keep adopted selector and use the current build as next baseline. Remaining N08-02 fullpreset/repetition/DPI/completeframeGPU,input and memory qualification isstillNOT_RUN.',
        'Continue actualframe-deadline/presentation bottleneck work iffullscope remains overbudget; do notinfer allcurrenthardwareindependentlatency from this narrowcomparison.',
        'Owner listening and privileged heap sampling deferrals remain unchanged; no installation or publication.'
    ],hashes=hashes)
out=pathlib.Path(tempfile.mkdtemp(prefix='effects-selection-progress-',dir=base))/'result.json'
out.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
p=root/'docs/development/ENGINE-PLAN.json';plan=read(p);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('采用资源/传统音频副作用定向订阅，消除无关Tick触发的React更新及新空音频数组导致的资源投影失效；原生音频仍逐次可靠订阅，不合并提交。实际Electron两组各600发布均由600渲染降为0，新空音频数组组200资源列表遍历600→0；原7预览/可变图/失败重试、3选择器生命周期及5音频租约用例通过，类型/lint通过。普通混合DPI1各120输入候选P9593.4445msPASS、相邻原实现128.6182msFAIL、同构建复测96.7698msPASS，分别改善35.17/31.85ms，满足预定双轮至少3ms；每轮原5负控/13进程回收通过。另当前混合1198对象4200回调持续窗实绑GPU，原600热身/3600测量及12负控/13回收通过，模拟约60Hz；完整帧和全矩阵资格仍待验。固定UI画布、同步保留WebGL、RAF-only及0/4ms准备任务保持。')
task['implementation']['remaining'][0]='已保留副作用定向订阅：当前普通混合DPI1两次120输入P9593.44/96.77ms通过，相邻原实现128.62ms失败；局部资格不能替代完整剖面/重复/DPI、GPU/完整帧16.7ms及内存验收。下一步以当前源码和新持续窗为基线推进N08-02完整测量，继续定位仍然超预算的呈现截止等待；不恢复已拒绝微优化，不降低负载或预算。保持固定UI画布、同步保留WebGL与RAF-only；听音及管理员堆采样继续按用户要求暂缓。'
p.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(out),bindings=len(hashes),adopted=True,inputImprovementsMs=improvements,sustainedCallbackRate=rate)))
