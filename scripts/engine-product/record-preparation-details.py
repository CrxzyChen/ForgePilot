"""Seal current preparation attribution and the rejected scratch-only trial."""
from pathlib import Path
import shutil
exec(compile(Path('scripts/engine-product/record-screenshot-observer-control.py').read_text(encoding='utf-8').split('previous=base/')[0],
             'record-screenshot-observer-control.py','exec'))
previous=base/'preparation-work-final-verification.json';prior=read(bind(previous))
old=read(bind(prior['progress'],prior['hashes'][prior['progress']]))
production=old['productionSources']
for p,h in production.items():bind(p,h)
assert read(bind(old['failedGate']))['status']=='FAIL'
folder=base/'studio-engine-profile-prepared-ciRLNj/capture-JUBMRq'
gpath=root/'artifacts/engine-functional/N08/preparation-work-details/run-75M3mD/result.json'
gate(gpath)
raw=bound(folder/'result.json');analysis=bound(folder/'preparation-details-analysis.json')
assert raw['status']=='PASS'and raw['exit']==dict(code=0,signal=None)and not raw.get('forcedCleanup')
assert raw['retirement']==dict(checked=13,alive=[])and len(raw['negativeControls'])==12
assert raw['measurement']['drawCallbacks']==4200 and raw['measurement']['commits']==5387
assert raw['measurement']['drawWindow']['samples']==3600
assert raw['pause']['afterHold']==dict(tick=5387,status='paused')
assert raw['audioClosed']['liveCursors']==0 and raw['audioClosed']['starts']==raw['audioClosed']['stops']
renderer=bind(root/'studio/electron/renderer/webgl3d-renderer.ts')
assert 'preserveDrawingBuffer:true,desynchronized:false' in renderer.read_text(encoding='utf-8')
# This capture records host inventory, not actual WebGL device/context attributes.
# Preserve the distinction instead of inventing a rendererHardware field.
bind(base/'record-preparation-details-before-schema.py')
bind(base/'preparation-details-record-schema-failure.log')
assert analysis['status']=='FRESH_OUTPUT_AND_DEMAND_PHASES_VERIFIED'
assert len(analysis['summary']['samples'])==51 and len(analysis['negativeControls'])==7
for p in folder.iterdir():
    if p.is_file():bind(p)
trialpath=root/'artifacts/engine-functional/N08/bounds-scratch/run-MYnuWb/result.json'
trial=gate(trialpath)['cases'][0]['details']
assert trial['decision']=='REJECT_LOCAL_BENEFIT_NOT_ESTABLISHED'and not trial['productionChanged']
assert trial['verify']['cases']==2474 and trial['verify']['rejected']==29
assert trial['verify']['allocations']==[32,1]and trial['verify']['reentry']
assert trial['verify']['fullFrames']==20 and trial['verify']['cacheCleared']
assert trial['timing'][0]['reduction']<.10
for item in trial['candidates']:bind(item['path'],item['sha256'])
contracts=[]
for name in ['N08-PREPARATION-WORK-DETAILS','N08-BOUNDS-SCRATCH']:
    p=root/'docs/development/contracts'/f'{name}.json';c=bound(p);contracts.append(str(p))
    for row in c.get('sources',[]):bind(row['path'],row['sha256']);bind(row['snapshot'],row['sha256'])
failures=[];aliases={}
for name in ['preparation-details-before-p_taw_8f','bounds-scratch-failure-zgrsax65']:
    p=base/name/'failure.json';f=read(bind(p));failures.append(str(p))
    for row in f['sources']:
        bind(row['snapshot'],row['sha256']);aliases[(row['path'],row['sha256'])]=row['snapshot']
failedpath=root/'artifacts/engine-functional/N08/bounds-scratch/run-VaMohN/result.json'
failed=read(bind(failedpath));assert failed['status']=='FAIL'and len(failed['failures'])==1
for group in ['hashes','artifactHashes']:
    for p,h in failed[group].items():bind(aliases.get((p,h),p),h)
for pattern in ['preparation-details-*.log','bounds-scratch-*.log']:
    for p in base.glob(pattern):
        if not any(v in p.name for v in ['-record','-sync','-planning','-verification']):bind(p)
assert not (base/'preparation-details-lint.log').read_text(encoding='utf-8-sig').strip()
for name in ['preparation-work-details.mjs','analyze-preparation-details.py','check-bounds-scratch.mjs','record-preparation-details.py']:
    bind(root/'scripts/engine-product'/name)
planpath=root/'docs/development/ENGINE-PLAN.json';plan=read(planpath)
task=next(t for m in plan['milestones']for t in m['tasks']if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING'and all(a['status']=='NOT_RUN'for a in task['acceptance'])
# Historical trace is mechanism evidence only, never current-window time attribution.
histpath=root/next(e for e in task['evidence']if '/browser-message-deserialization-progress-'in e)
hist=read(bind(histpath))
assert hist['status']=='DIRECT_BLINK_DESERIALIZATION_MEASURED_NOT_DOMINANT_IN_SEALED_COHORT'
archive=Path(tempfile.mkdtemp(prefix='preparation-details-plan-before-',dir=base));planaliases=[]
for prefix in ['docs/development','public/engine-product/docs/development']:
    for name in ['ENGINE-DEVELOPMENT.md','ENGINE-CHECKLIST.md','ENGINE-BASELINE.md','ENGINE-BASELINE.json','ENGINE-PLAN.json','RESET-RECORD.md']:
        p=root/prefix/name;q=archive/prefix/name;q.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(p,q);bind(q)
        planaliases.append(dict(path=str(p),snapshot=str(q),expectedSha256=hashes[str(q)]))
summary=(
    '继续以256RAF被动事件细分51次新证书输出，完整4200回调/5387原生提交、13出生身份进程正常退出，原12及新增7负控通过。'
    '需求阶段均值：准入0.07255、骨骼0.62353、包围盒0.51373、可见性0.73529ms；'
    '输出阶段准入0.50196、预算0.05686、变形提交0.91765、证书提交1.08039ms。均为阶段墙钟，不能当作纯CPU/GPU/GC。'
    '独立包围盒临时存储候选将32调用的256f64分配32降1，保留每次全部校验、原数学、重入隔离及现有8192字节批次计费；'
    '2474差分含29拒绝、20整帧、失败恢复/调用者修改/清理及重入通过。'
    '完整palette+128bounds的21交替轮中位1.080→1.010ms仅降6.4815%，未达事前10%门槛；全变化负载1.450→1.315ms。'
    '候选未合入、无普通候选窗口；原生产和防闪烁配置保持。初始CRLF构建失败与重入测试误用已污染夹具失败保留，后者在计时前修正。'
    '汇总器误读不存在的rendererHardware字段失败保留；此窗口只记录主机设备清单，不能声称本轮实测WebGL设备属性，防闪烁配置以相同生产源码为据。'
    '本次独立窗口PASS不覆盖前次Tick2056/190.910615ms宿主欠账FAIL；N08所有验收仍NOT_RUN。')
nextwork=(
    '当前耗时分散在需求约1.945ms、变形命令约0.918ms和证书约1.080ms。'
    '不重复已拒绝的临时矩阵复用、投影乘积、状态查询删除/前移或直接PBO试验。'
    '后续优先细分当前变形命令内实际上传、状态保存恢复及draw调用的主线程墙钟与驱动等待，先查已有同机制证据，再选择新的可消除重复工作。'
    '仍需普通输入配对、完整帧/多档位/DPI/Player/长时资格。历史GC/反序列化证据只约束假设，不外推成新51候选比例，未知区间继续保留；'
    '固定Tick、完整校验/负载、主屏障、RAF-only、preserveDrawingBuffer=true、desynchronized=false、0/4ms两任务不变。'
    '保留宿主欠账失败、131Rust忽略、听音及管理员堆权限暂缓。')
report=dict(identity='n08-preparation-details-progress/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    status='CURRENT_PREPARATION_DETAILS_MEASURED_SCRATCH_TRIAL_REJECTED',productionChanged=False,qualification='NOT_RUN',
    previousVerification=str(previous),previousVerifiedBindings=prior['bindings'],productionSources=production,
    historicalSourceBindings=planaliases,contracts=contracts,gate=str(gpath),analysis=str(folder/'preparation-details-analysis.json'),
    validation=dict(passiveRafs=256,freshSubmissions=51,drawCallbacks=4200,retiredProcesses=13,originalNegativeControls=12,
                    analysisNegativeControls=7,scratchDifferentials=2474,scratchRejections=29,scratchFrames=20,scratchReentry=True),
    phaseSummary={k:v for k,v in analysis['summary'].items()if k!='samples'},
    currentWindow=dict(measurement=raw['measurement'],pause=raw['pause'],retirement=raw['retirement']),
    scratch=dict(gate=str(trialpath),details=trial,failedGate=str(failedpath)),
    previousFailedWindow=dict(gate=old['failedGate'],status='FAIL_PRESERVED',overloadDebtNs=190910615,tick=2056),
    historicalBrowserEvidence=dict(report=str(histpath),status='HISTORICAL_ONLY_NOT_CURRENT_PHASE_SHARES',
                                   cycles=hist['cycles'],exclusiveMs=hist['exclusiveMs'],exclusivePercent=hist['exclusivePercent']),
    failures=failures,visual=dict(path=str(folder/'workbench.png'),observation='Intact Studio shell and neutral scene, no error overlay or blank viewport in paused still. Not temporal flicker acceptance.'),
    limitations=['No new browser trace or exact native instruction attribution; prior GC/deserialization proportions are historical only.',
                 'Actual WebGL hardware attributes were not separately captured this window; unchanged source specifies the no-flicker context flags.',
                 'No new ordinary input P95; stage timing and local candidate results do not establish end-to-end improvement.'],
    findings=summary,next=nextwork,hashes=hashes)
out=Path(tempfile.mkdtemp(prefix='preparation-details-progress-',dir=base))/'result.json'
out.write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append(summary)
task['implementation']['remaining'][0]=nextwork
planpath.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(path=str(out),status=report['status'],bindings=len(hashes))))
