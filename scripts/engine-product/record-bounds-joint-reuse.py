"""Bind the rejected allocation-heavy variant and verified fixed-storage promotion."""
from pathlib import Path
import shutil
exec(compile(Path('scripts/engine-product/record-screenshot-observer-control.py').read_text(encoding='utf-8').split('previous=base/')[0], 'record-screenshot-observer-control.py', 'exec'))
aliases={};original_bind=bind
def alias(path,snapshot,digest):
    original_bind(snapshot,digest);aliases[(str(Path(path).resolve()),digest)]=str(Path(snapshot).resolve())
archive=Path(tempfile.mkdtemp(prefix='bounds-joint-plan-before-',dir=base))
for prefix in ['docs/development','public/engine-product/docs/development']:
    for name in ['ENGINE-DEVELOPMENT.md','ENGINE-CHECKLIST.md','ENGINE-BASELINE.md','ENGINE-BASELINE.json','ENGINE-PLAN.json','RESET-RECORD.md']:
        p=root/prefix/name;s=archive/prefix/name;s.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(p,s)
        alias(p,s,hashlib.sha256(s.read_bytes()).hexdigest())
contractpath=root/'docs/development/contracts/N08-BOUNDS-JOINT-REUSE.json'
for row in read(contractpath)['sources']:alias(row['path'],row['snapshot'],row['sha256'])
correctionpath=base/'bounds-joint-lint-before-truyn7_r/correction.json'
for row in read(correctionpath)['sources']:alias(row['path'],row['snapshot'],row['before'])
manifestpath=base/'bounds-joint-reuse-candidate.json';manifest=read(manifestpath)
for row in manifest['sources']:alias(row['path'],row['candidate'],row['sha256'])
def bind(path,expected=None):
    return original_bind(aliases.get((str(Path(path).resolve()),expected),path),expected)
previouspath=base/'studio-repetitions-final-verification.json';previous=bound(previouspath)
assert previous['status']=='THREE_REPETITIONS_EACH_CURRENT_STUDIO_PRESET_COVERED'
contracts=[]
for name in ['N08-BOUNDS-JOINT-REUSE','N08-BOUNDS-JOINT-REUSE-FLAT','N08-BOUNDS-JOINT-ORDINARY','N08-BOUNDS-JOINT-WINDOW']:
    p=root/'docs/development/contracts'/(name+'.json');bound(p);contracts.append(str(p))
bound(manifestpath);bound(correctionpath)
assert bound(base/'bounds-joint-reuse-comment-equivalence.json')['status']=='IDENTICAL_EMITTED_CODE'
proof=bound(base/'bounds-joint-production-comment-equivalence.json');assert proof['status']=='IDENTICAL_EMITTED_CODE'
for row in proof['sources']:
    current=original_bind(row['path'],row['after'])
    assert hashes[str(current)]==row['after']
promotionpath=Path(read(base/'bounds-joint-reuse-promotion.log')['path']);promotion=bound(promotionpath)
assert promotion['status']=='EXACT_CANDIDATE_PROMOTED_PENDING_PRODUCTION_VERIFICATION'
def checked(path,count=1):
    r=bound(path);assert r['status']=='PASS'and len(r['cases'])==count and all(c['status']=='PASS'for c in r['cases'])
    assert not r['failures']and not r['skips']and not r['changedInputs'];return r
rejectedpath=root/'artifacts/engine-functional/N08/bounds-joint-reuse/run-fbKLDO/result.json'
localpath=root/'artifacts/engine-functional/N08/bounds-joint-flat/run-uipYVz/result.json'
rejected=checked(rejectedpath)['cases'][0]['details'];local=checked(localpath)['cases'][0]['details']
assert rejected['decision']=='REJECT_LOCAL_BENEFIT_NOT_ESTABLISHED'and rejected['timing'][0]['reduction']<0
assert local['decision']=='ELIGIBLE_FOR_ORDINARY_TRIAL'and local['timing'][0]['reduction']>=.10
for result in [rejected,local]:
    assert result['verify']['cases']==2474 and result['verify']['rejected']==29 and result['verify']['fullFrames']==20
    work=result['verify']['work'];assert len(work)==20
    assert all(r['baseline']==16384 and r['candidate']==3488 for r in work if r['mode']=='recorded')
    assert all(r['baseline']==r['candidate']==16384 for r in work if r['mode']=='all-changing')
    assert all(r['entries']==128 and r['bytes']==130224 for r in work)
lifetimepath=root/'artifacts/engine-functional/N08/bounds-joint-lifetime/run-5v7ScF/result.json'
lifetime=checked(lifetimepath)['cases'][0]['details']
for key,corners in [('baseline',163840),('candidate',34880)]:
    a=lifetime[key];assert a['comparisons']==2560 and a['computedJointCorners']==corners
    assert a['reusedBounds']==1280 and a['foreignRejections']==4 and a['afterClearBytes']==0
currentpath=root/'artifacts/engine-functional/N08/bounds-joint-current-cache/run-rPHNlO/result.json'
currentcheck=checked(currentpath)['cases'][0]['details']
assert currentcheck==lifetime
original_bind(root/'scripts/engine/check-r15-controller-frame-bounds-reuse.ts')
testlint=bound(base/'bounds-joint-reuse-maintained-test-lint-baseline.json')
assert len(testlint['currentFindings'])==3 and len(testlint['relocatedSnapshotAdditionalDiagnostics'])==7
picturepath=root/'artifacts/engine-functional/N08/bounds-joint-picture/run-p8c2Yf/result.json'
picture=checked(picturepath,2)['cases'][0]['details']
assert picture['actualPngEqual']and picture['pointerEqual']and picture['devicePngEqual']and picture['ownedAfterClose']==0
assert picture['asyncProbe']['fences']==picture['asyncProbe']['deleted']==23
assert picture['asyncProbe']['readbacksBeforeReady']==picture['asyncProbe']['ownedSyncs']==0
renderer=[]
for role,folder,corners,memory in [('baseline','before',4096,97456),('candidate','game',872,130224)]:
    path=base/'game-picking-check-1gcj29'/folder/'studio.json';raw=bound(path);sample=raw['samples'][0]['selected']
    assert sample['controllerCull']['parts']==128 and sample['controllerCull']['jointCornerTransforms']==corners
    assert sample['numeric']['controllerBounds']['retainedBytesEstimate']==memory
    renderer.append(dict(role=role,path=str(path),firstFrame=sample['controllerCull'],bounds=sample['numeric']['controllerBounds']))
types=bound(base/'block128-types-87QtXB/result.json');assert types['status']=='PASS'and not types['diagnostics']
ordinary=[]
for role,suffix in [('control','control'),('candidate1','candidate1'),('candidate2','candidate2'),('production','production-input')]:
    lines=(base/f'bounds-joint-reuse-{suffix}.log').read_text(encoding='utf-8-sig').splitlines()
    summary=json.loads(next(l for l in reversed(lines)if l.startswith('{')))
    gp=Path(next(l.split('; ')[-1]for l in lines if l.startswith('PASS ')))/'result.json';checked(gp)
    rp=Path(summary['raw']);raw=bound(rp)
    assert raw['status']=='PASS'and len(raw['inputs'])==120 and raw['retirement']==dict(checked=13,alive=[])
    assert raw['exit']==dict(code=0,signal=None)and not raw.get('forcedCleanup')
    assert raw['webglContext']['preserveDrawingBuffer']and not raw['webglContext']['desynchronized']
    assert raw['optionalStageReports']=='NOT_ENABLED'and all(v=='undefined'for v in raw['optionalDiagnostics'].values())
    for name,count in [('input-latency-analysis',5),('input-publication-gate-analysis',8)]:
        assert len(bound(rp.parent/(name+'.json'))['negativeControls'])==count
    ordinary.append(dict(role=role,gate=str(gp),raw=str(rp),input=raw['inputSummary']))
limit=min(100,ordinary[0]['input']['p95UpperBoundMs']+5)
assert all(r['input']['p95UpperBoundMs']<=limit for r in ordinary[1:])
lines=(base/'bounds-joint-reuse-production-window.log').read_text(encoding='utf-8-sig').splitlines()
summary=json.loads(next(l for l in reversed(lines)if l.startswith('{')))
wp=Path(summary['raw']);window=bound(wp)
wg=Path(next(l.split('; ')[-1]for l in lines if l.startswith('PASS ')))/'result.json';checked(wg)
assert window['status']=='PASS'and window['measurement']['drawCallbacks']==4200 and len(window['negativeControls'])==12
assert window['retirement']==dict(checked=13,alive=[])and window['exit']==dict(code=0,signal=None)and not window.get('forcedCleanup')
assert window['measurement']['commitWindow']['intervals']==3600 and window['measurement']['drawWindow']['samples']==3600
assert window['rendererHardware']['attributes']['preserveDrawingBuffer']and not window['rendererHardware']['attributes']['desynchronized']
assert window['pause']['afterHold']==dict(tick=window['pause']['tick'],status='paused')
assert window['audioClosed']['liveCursors']==0 and window['audioClosed']['starts']==window['audioClosed']['stops']
bound(base/'bounds-joint-lifetime-preflight-h2tyq1k5/result.json')
bound(base/'bounds-joint-promotion-preflight-failure.json')
for pattern in ['*bounds-joint*.mjs','*bounds-joint*.py']:
    for p in(root/'scripts/engine-product').glob(pattern):bind(p)
for p in base.glob('bounds-joint-reuse-*.log'):
    if not any(v in p.name for v in ['record','sync','planning','verification']):bind(p)
report=dict(identity='n08-bounds-joint-reuse-progress/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    status='FIXED_STORAGE_JOINT_BOUNDS_REUSE_PROMOTED_ORDINARY_VERIFIED',productionChanged=True,qualification='NOT_RUN',
    previousVerification=str(previouspath),historicalSourceBindings=[dict(path=p,expectedSha256=h,snapshot=s)for(p,h),s in aliases.items()],
    contracts=contracts,promotion=str(promotionpath),rejectedLocal=dict(gate=str(rejectedpath),details=rejected),
    retainedLocal=dict(gate=str(localpath),details=local),lifetime=dict(gate=str(lifetimepath),details=lifetime),
    maintainedTest=dict(gate=str(currentpath),details=currentcheck,lintBaseline=testlint['status']),
    picture=dict(gate=str(picturepath),details=picture,rendererWork=renderer),ordinary=ordinary,
    window=dict(gate=str(wg),raw=str(wp),measurement=window['measurement']),
    stillImageReview=dict(path=str(wp.parent/'workbench.png'),observation='Current mixed fixture and Studio shell visible in paused end-state; no blank viewport/error overlay in the still. Not temporal flicker acceptance.'),
    validation=dict(realInputs=480,longWindowCallbacks=4200,normalRetirements=65,inputAndWindowNegativeExecutions=64,
                    localVariants=2,exactCasesPerVariant=2474,rejectedInputsPerVariant=29,fullFramesPerVariant=20,
                    originalCacheComparisonsPerArm=2560,currentMaintainedCacheComparisonsPerArm=2560,
                    originalForeignRejectionsPerArm=4,retiredSyncs=23,pictureCases=2),
    findings=[
        'Frame-owned per-cold-part fixed400f64+16u8 storage reuses exact validated joint contribution. Original uncached transform remains available; all256lanes andfinaloverflow validated. Actual corner work decreases without changing bounds or culling.',
        'First allocation-heavy variant rejected: recorded completework1.025to1.200ms; all-changing1.060to2.755ms. Fixed-storage variant recorded1.055to0.845ms(19.905percent lower);all-changing1.110to1.245ms(12.162percent overhead),retained explicitly.',
        'Neutral all-joint fixture corners16384to3488perframe; actual Game renderer4096to872withidenticalpixels/pointer. Chargedcache97456to130224bytes,withinoriginal128KiB,128rows;clear/frame/resource/device lifetime checked.',
        'ControlordinaryP9586.3068ms,candidates86.5724/78.3741ms,production85.7888ms(max107.9575ms). Supports local work reduction and retained end-to-end nonregression; not a substantial input-speedup claim.'],
    failuresPreserved=[
        'Allocation-heavy candidate slower, never promoted; same frozen local retention criterion rejects it.',
        'Original historical R15 current-source preflight failed before cache/browser cases. Immutable original fixture artifacts are subsequently hash-bound; this does not assert historical process acceptance against current runtime.',
        'Initial inline promotion preflight expected separately generated analyzer files and failed before writes. Original analyzers passed on the same three captures; no timing recapture.',
        'Diagnostic tuple inference lint and inherited fixed16slot-array lint preserved. JSDoc/suppression comments only; identical emitted code verified, final targeted lint passes.'],
    limitations=[
        'No new human temporal whole-Studio flicker acceptance. Preservation/desynchronized=false/RAF-only/mainbarrier/0and4msmax2tasks unchanged.',
        'Production modules and new helpers pass targeted lint. Maintained legacy cache case keeps three preexisting any findings; archived snapshot also has seven relocation-induced import/type diagnostics, none represented as a passing lint invocation.',
        'Current fullsource mixed production input/window verified. Previous nine-window mixed/3d/2d repetitions belong to the immediately preceding source and cannot establish current repeated qualification.',
        'N08A1/A2/A3 NOT_RUN; full16.7msframe,Player/relevantDPI/repetitions/longrun andphysicalpresentation remain incomplete. Hearing,privilegedheap,131Rustignoresandhistoricalfailures retained.'],
    next='Continue remaining GPU submission/completion and browser scheduling attribution on current baseline; do not repeat resolved palette/bounds duplication or failed allocation-heavy/timer experiments. Retain flicker protections and all actual full-load validation.',hashes=hashes)
out=Path(tempfile.mkdtemp(prefix='bounds-joint-reuse-progress-',dir=base))/'result.json'
out.write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
planpath=root/'docs/development/ENGINE-PLAN.json';plan=read(planpath)
task=next(t for m in plan['milestones']for t in m['tasks']if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING'and all(a['status']=='NOT_RUN'for a in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append(
    '已接入帧内同冷资源/同关节精确矩阵的包围盒贡献复用，固定400f64+16u8存储计入原128KiB预算，全部256矩阵标量及最终溢出校验保留；原无缓存接口不变，实际角点工作计数在命中时为0。首版临时数组候选完整准备1.025→1.200ms变慢已拒绝；固定存储版本1.055→0.845ms（19.9%），全变化输入1.110→1.245ms（12.2%开销）保留。两版本各2474精确/错误病例、20帧全量比较；原缓存双臂各2560比较及容量/外来身份/清理通过。中立16关节角点16384→3488，实际Game渲染4096→872、图像/指针/设备一致；缓存估算97456→130224字节，23同步对象全回收。普通对照输入P95 86.3068ms，两候选86.5724/78.3741ms，生产85.7888ms/max107.9575ms，通过事前非回归门槛；另原4200回调通过，共480输入、65出生身份进程正常退出、64输入/长窗负控。全部采样前失败、较慢候选及lint修复留档，未重采性能失败。防闪烁设置不变，N08资格NOT_RUN。')
task['implementation']['remaining'][0]=(
    '当前包围盒固定存储复用已通过真实Game/Scene、缓存生命周期、普通输入和mixed4200回调；继续处理剩余GPU提交/完成观察与浏览器调度等待，不重复骨骼矩阵/包围盒重复计算或失败轮询方案。局部完整准备下降19.9%不能泛化为整体输入提速，生产P95 85.7888ms/max107.9575ms、全变化输入约12.2%局部开销保留。上一版mixed/3d/2d各三轮属于前一源码，本版跨负载/Player/相关DPI/重复/完整帧/长时资格仍待完成。保持固定Tick、完整负载/校验、主帧屏障、RAF-only、preserveDrawingBuffer=true、desynchronized=false、0/4ms最多两任务。N08 A1/A2/A3 NOT_RUN，听音/堆特权/131Rust忽略/历史失败不变。')
planpath.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(path=str(out),bindings=len(hashes),status=report['status'])))
