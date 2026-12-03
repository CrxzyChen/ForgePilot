"""Bind owner-proof adoption, real ordinary measurements and remaining qualification."""
from pathlib import Path
import shutil
exec(compile(Path('scripts/engine-product/record-screenshot-observer-control.py').read_text(encoding='utf-8').split('previous=base/')[0], 'record-screenshot-observer-control.py', 'exec'))
aliases={};original_bind=bind
def alias(path,snapshot,digest):
    original_bind(snapshot,digest);aliases[(str(Path(path).resolve()),digest)]=str(Path(snapshot).resolve())
archive=Path(tempfile.mkdtemp(prefix='palette-owned-plan-before-',dir=base))
for prefix in ['docs/development','public/engine-product/docs/development']:
    for name in ['ENGINE-DEVELOPMENT.md','ENGINE-CHECKLIST.md','ENGINE-BASELINE.md','ENGINE-BASELINE.json','ENGINE-PLAN.json','RESET-RECORD.md']:
        p=root/prefix/name;s=archive/prefix/name;s.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(p,s)
        alias(p,s,hashlib.sha256(s.read_bytes()).hexdigest())
promotionpath=Path(read(base/'palette-owned-promotion-pointer.json')['path']);promotion=read(promotionpath)
for r in promotion['before']:alias(r['path'],r['snapshot'],r['sha256'])
testbefore=read(base/'palette-owned-maintained-test-before.json');alias(testbefore['path'],testbefore['snapshot'],testbefore['sha256'])
preflight=read(base/'palette-owned-build-preflight-failure.json');alias(preflight['source'],preflight['snapshot'],preflight['sha256'])
def bind(path,expected=None):return original_bind(aliases.get((str(Path(path).resolve()),expected),path),expected)
previouspath=base/'palette-inverse-probes-final-verification.json';previous=bound(previouspath)
assert previous['status']=='INVERSE_ASSERTION_REUSE_MEASURED_BOTH_CANDIDATES_REJECTED'
def checked(path,count):
    r=bound(path);assert r['status']=='PASS'and len(r['cases'])==count and all(c['status']=='PASS'for c in r['cases'])
    assert not r['failures']and not r.get('skips',[])and not r['changedInputs'];return r
stagepath=root/'artifacts/engine-functional/N08/palette-owned-stages/run-A3x6A0/result.json'
stage=checked(stagepath,1)['cases'][0]['details'];assert stage['status']=='MEASURED_BATCH_STAGES'
assert stage['checks']==dict(frames=10,matricesPerFrame=512,paletteByteComparisons=1280,ownedFrozen=True)
bound(stage['contract'])
localpath=root/'artifacts/engine-functional/N08/palette-owned-admission/run-IdoxGq/result.json';local=checked(localpath,1)['cases'][0]['details']
assert local['decision']=='ELIGIBLE_FOR_ORDINARY_TRIAL'
assert local['verify']==dict(bytePairs=3200,errors=18,customCases=14,ownershipControls=7,heldFrame=True,outputIsolation=True)
assert all(t['reduction']>=.10 for t in local['timing']if t['scope']=='first-read'and t['mode']=='recorded')
wirepath=root/'artifacts/engine-functional/N08/palette-owned-wire-negative/run-tRDLt5/result.json';wire=checked(wirepath,1)['cases'][0]['details']
assert wire==dict(errors=16,recoveries=16,zeroFrames=6,receiverFiniteAffineRetained=True,inverseErrorsRetained=True)
picturepath=root/'artifacts/engine-functional/N08/palette-owned-picture/run-q6J27F/result.json';picture=checked(picturepath,2)['cases'][0]['details']
assert picture['actualPngEqual']and picture['pointerEqual']and picture['devicePngEqual']and picture['ownedAfterClose']==0
assert picture['asyncProbe']['fences']==picture['asyncProbe']['deleted']==23
assert picture['asyncProbe']['readbacksBeforeReady']==picture['asyncProbe']['ownedSyncs']==0
types=bound(base/'block128-types-QEK034/result.json');assert types['status']=='PASS'and not types['diagnostics']
architecturepath=root/'artifacts/r10-architecture/P68-01/run-9CeK7y/result.json';architecture=checked(architecturepath,4)
regressionpath=root/'artifacts/engine-functional/R15/studio-controller-number-wire/run-AkIYtl/result.json';regression=checked(regressionpath,4)
assert regression['cases'][0]['details']['bitwiseNumericFields']==196511
assert regression['cases'][1]['details']['rejected']==2048 and regression['cases'][2]['details']['rejected']==27
assert regression['cases'][3]['details']==dict(frames=6,matrices=3072,forgeries=6156,callerBufferDetached=True,transferredAliasDetached=True)
ordinary=[]
for role in ['control','candidate1','candidate2','production']:
    lines=(base/f'palette-owned-{role}-input.log').read_text(encoding='utf-8-sig').splitlines()
    summary=json.loads(next(l for l in reversed(lines)if l.startswith('{')))
    gp=Path(next(l.split('; ')[-1]for l in lines if l.startswith('PASS ')))/'result.json';checked(gp,1)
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
windowpath=root/'artifacts/engine-functional/N08/palette-owned-window/run-851PgU/result.json';checked(windowpath,1)
wp=base/'studio-engine-profile-prepared-ULYYDz/capture-4JXl5n/result.json';window=bound(wp)
assert window['status']=='PASS'and window['measurement']['drawCallbacks']==4200 and len(window['negativeControls'])==12
assert window['retirement']==dict(checked=13,alive=[])and window['exit']==dict(code=0,signal=None)and not window.get('forcedCleanup')
assert window['measurement']['commitWindow']['intervals']==3600 and window['measurement']['drawWindow']['samples']==3600
assert window['rendererHardware']['attributes']['preserveDrawingBuffer']and not window['rendererHardware']['attributes']['desynchronized']
assert window['pause']['afterHold']==dict(tick=window['pause']['tick'],status='paused')
assert window['audioClosed']['liveCursors']==0 and window['audioClosed']['starts']==window['audioClosed']['stops']
bound(promotionpath);bound(base/'palette-owned-admission-candidate.json');bound(base/'palette-owned-build-preflight-failure.json')
bind(preflight['generated']);bind(base/'palette-owned-maintained-test-before.json')
for r in promotion['sources']:
    original_bind(r['path'],r['sha256']);bind(r['candidate'],r['sha256'])
contracts=[]
for name in ['N08-PALETTE-OWNED-ADMISSION','N08-PALETTE-OWNED-WINDOW']:
    p=root/'docs/development/contracts'/(name+'.json');bound(p);contracts.append(str(p))
lint=bound(base/'palette-owned-lint-baseline.json');testlint=bound(base/'palette-owned-maintained-test-lint-baseline.json')
assert len(lint['currentFindings'])==2 and len(lint['relocatedSnapshotAdditionalDiagnostics'])==51
assert testlint['findings']==4 and len(testlint['lineComparisons'])==3
assert not(base/'palette-owned-helper-lint.log').read_text(encoding='utf-8-sig').strip()
for pattern in ['*palette-owned*.mjs','*palette-owned*.py']:
    for p in(root/'scripts/engine-product').glob(pattern):bind(p)
for p in base.glob('palette-owned-*.log'):
    if not any(v in p.name for v in ['record','sync','planning','verification']):bind(p)
sourcecheck=bound(base/'demand-matrix-reuse-source-check.json')
changed={r['path']for r in promotion['sources']}
for p,h in sourcecheck['sources'].items():
    if p not in changed:original_bind(p,h)
report=dict(identity='n08-palette-owned-admission-progress/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    status='PRIVATE_FINITE_PROOF_ADOPTED_ORDINARY_INPUT_AND_LONG_WINDOW_VERIFIED',productionChanged=True,qualification='NOT_RUN',
    previousVerification=str(previouspath),historicalSourceBindings=[dict(path=p,expectedSha256=h,snapshot=s)for(p,h),s in aliases.items()],
    contracts=contracts,stage=dict(gate=str(stagepath),details=stage),local=dict(gate=str(localpath),details=local),
    wire=dict(gate=str(wirepath),details=wire),picture=dict(gate=str(picturepath),details=picture),
    types=str(base/'block128-types-QEK034/result.json'),architecture=str(architecturepath),regression=str(regressionpath),
    productionSources={r['path']:r['sha256']for r in promotion['sources']},promotion=str(promotionpath),
    ordinary=ordinary,retentionLimitMs=limit,window=dict(gate=str(windowpath),raw=str(wp),measurement=window['measurement']),
    validation=dict(stageFrames=10,stageMatrixCount=512,localByteComparisons=3200,invalidPoseComparisons=18,customComparisons=14,
        postPackNegativeWires=16,postFailureRecoveries=16,signedZeroFrames=6,maintainedCases=4,maintainedBitwiseFields=196511,
        maintainedInvalidInputs=2075,ownedMatrixProofs=3072,rejectedProofForgeries=6156,pictureCases=2,architectureCases=4,
        inputWindows=4,inputSamples=480,inputNegativeExecutions=52,windowCallbacks=4200,windowWarmup=600,windowMeasured=3600,
        windowNegativeControls=12,normalProcessRetirements=65),
    findings=[
        'Current installed owner microdiagnostic:512matrix finite scan median mutable0.055ms versus owned frozen0.180ms; copying0.010ms both, original inverse on copied arrays0.070ms. Complete materializedprepare mutable0.320ms/frozen0.420ms; first lazy read0.520ms. Separate batch stages, not additive CPU attribution or ordinary input timing.',
        'Private packet-owner WeakSet marks only frozen16lane matrices materialized from its detached fully admitted wire. Read-only query cannot mint proof. Keep mutable spreadcopy and full inverse/conditioning/overflow assertion. Generic raw/canonical-owned callers retain original checks/readorder. Weak proof retains no matrix keys.',
        'Local21alternating rounds including first field materialization: recorded1part0.660to0.545ms(17.42percent),4part0.655to0.550ms(16.03percent). Admission-plus-prepare11.68/12.39percent lower. Generic recorded1/4part3.85/5.19percent slower; retained as real tradeoff.',
        'Ordinary120inputs each: adjacentcontrolP9596.0599ms,candidates75.8755/81.3070ms,actualproduction89.4176ms(max111.6589ms). All satisfy frozen100ms/adjacentcontrol+5ms retention. Large cross-window differences cannot be attributed to roughly0.1ms local work savings.',
        'Production4200callback window:3600warmmeasured samples,native~59.998Hz,CPUcallbackP956.6ms,cadenceP9533.2ms/max50ms. Pause stable,audio closed,13PIDs retired. These are callback metrics, not complete rendered-frame qualification.',
        'Original196511bitwise numeric fields,2048invalid-pose cases and27wire failures remain; maintained new assertion checks3072ownedmatrices and6156forgeries over6frames. Additional16post-pack wire corruptions exercise copying and transferred receivers before fullinverse rejection,16recovery frames and6signed-zero cases pass.'],
    limitations=[
        'N08A1/A2/A3 remainNOT_RUN. No claim of60Hz complete frames or stable20ms input improvement. Prior599callback/Tick756overload failure is preserved in previous evidence.',
        'Existing2production lint findings and4maintained-test explicit-any findings remain; no new changed-line findings. Relocated original snapshots emit51additional context/type diagnostics, distinct from real-project typecheckPASS.',
        'Initial ordinary build adapter rejected an old certificate hash before anycapture; exact helper and generated failed adapter archived, corrected to already-adopted certificate. This was not a timing retry.',
        'Noflicker canvas flags,RAF-only/mainbarrier,0/4msmax2preptasks unchanged. AutomatedGame/Scene pixels/device/idle/picking pass; no new human visualacceptance.',
        'Hearing andprivilegedheap deferrals and131Rustignores unchanged. Weakproof memory is not new long-term heap qualification; no install or publication.'],
    next='Do not retry rejected exact-value inverse/product caches or claim the remaining41ms resolved. Use current production in the next low-disturbance main-thread/native-call attribution; focus remaining synchronous WebGL query/driver/browser-task waits. Keep full inverse/admission, fixed workload, noflicker presentation, and pending fullframe/repeated/preset/Player/DPI qualification.',
    hashes=hashes)
out=Path(tempfile.mkdtemp(prefix='palette-owned-admission-progress-',dir=base))/'result.json'
out.write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
planpath=root/'docs/development/ENGINE-PLAN.json';plan=read(planpath)
task=next(t for m in plan['milestones']for t in m['tasks']if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING'and all(a['status']=='NOT_RUN'for a in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append(
    '冻结矩阵分段证明重复finite扫描是可减少的准备成本：512矩阵可变/冻结扫描中位0.055/0.180ms，复制均0.010ms、拷贝后逆检查0.070ms；各阶段为独立批测，不可相加作CPU归因。已合入接收端私有WeakSet有限值证明，只有从已完整准入且独立持有wire生成的冻结矩阵可注册；保留复制及完整可逆/病态/溢出验证，raw/canonical路径不变。21交替轮首次物化+完整准备1/4part降17.42/16.03%，含准入降11.68/12.39%；通用记录输入退化3.85/5.19%保留。3200字节差分、18非法/14自定义、16传输后坏wire及恢复、6负零、Game/Scene像素拾取设备闲置回收、实际TS工程和4架构断言通过；长期维护原196511数字位、2048非法姿态+27wire断言均保留，并新增3072私有矩阵及6156伪造拒绝。普通120输入对照P9596.0599ms、候选75.8755/81.3070ms，生产89.4176ms/max111.6589ms，符合100ms及对照+5ms非退化，不宣称20ms稳定收益。生产4200回调/3600测量、12负控通过，CPU回调P956.6ms、间隔33.2ms；4输入窗+长窗65PID身份正常退出，暂停/音频关闭正常。2生产lint及4测试旧any保留，无安装发布；防闪烁设置不变，N08资格NOT_RUN。')
task['implementation']['remaining'][0]=(
    '已消除私有冻结矩阵的重复finite扫描，停止再次尝试被否决的精确数值逆验证/投影乘积缓存。本轮生产输入P9589.4176ms，较同轮对照满足非退化，但跨窗差异大，不能把约0.1ms局部节省说成20ms端到端提升。下一步以新生产源码低扰动细分剩余主线程原生调用/浏览器任务及同步WebGL查询等待，不能宣称原41ms已解释完或GC/反序列化已有新当前源码占比。完整帧仍未证明60Hz，回调间隔P9533.2ms；保留此前599回调/Tick756欠账FAIL。固定Tick、完整负载/数值及逆验证、主帧屏障、RAF-only、preserveDrawingBuffer=true、desynchronized=false、0/4ms最多两任务不变。N08A1/A2/A3、Player/DPI/完整帧/重复/长时资格及听音/堆特权/131Rust忽略仍待完成。')
planpath.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(path=str(out),bindings=len(hashes),status=report['status'])))
