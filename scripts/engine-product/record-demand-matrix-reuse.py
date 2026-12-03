"""Retain the failed window, bounded prefix attribution and rejected numeric candidate."""
from pathlib import Path
import shutil
exec(compile(Path('scripts/engine-product/record-screenshot-observer-control.py').read_text(encoding='utf-8').split('previous=base/')[0], 'record-screenshot-observer-control.py', 'exec'))
aliases={};original_bind=bind
def alias(path,snapshot,digest):
    original_bind(snapshot,digest);aliases[(str(Path(path).resolve()),digest)]=str(Path(snapshot).resolve())
archive=Path(tempfile.mkdtemp(prefix='demand-matrix-reuse-plan-before-',dir=base))
for prefix in ['docs/development','public/engine-product/docs/development']:
    for name in ['ENGINE-DEVELOPMENT.md','ENGINE-CHECKLIST.md','ENGINE-BASELINE.md','ENGINE-BASELINE.json','ENGINE-PLAN.json','RESET-RECORD.md']:
        p=root/prefix/name;s=archive/prefix/name;s.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(p,s)
        alias(p,s,hashlib.sha256(s.read_bytes()).hexdigest())
correctionpath=base/'demand-matrix-reuse-pre-capture-correction.json'
for row in read(correctionpath)['sources']:alias(row['path'],row['snapshot'],row['sha256'])
def bind(path,expected=None):return original_bind(aliases.get((str(Path(path).resolve()),expected),path),expected)
previouspath=base/'certificate-submit-stages-final-verification.json';previous=bound(previouspath)
assert previous['status']=='NATIVE_ACTIVITY_QUERY_MEASURED_PREFLIGHT_NOT_PROMOTED'
contracts=[]
for name in ['N08-DEMAND-MATRIX-REUSE','N08-ADJACENT-FRUSTUM-PRODUCTS']:
    p=root/'docs/development/contracts'/(name+'.json');bound(p);contracts.append(str(p))
bound(correctionpath)
folder=base/'studio-engine-profile-prepared-A8C4DQ/capture-L2uneC'
failedpath=root/'artifacts/engine-functional/N08/demand-matrix-reuse/run-Kw7GK5/result.json';failed=bound(failedpath)
assert failed['status']=='FAIL'and len(failed['cases'])==1 and failed['cases'][0]['status']=='FAIL'
assert not failed['skips']and not failed['changedInputs']
raw=bound(folder/'result.json');seal=bound(folder/'cadence-passive-result.json')
assert raw['status']=='FAIL'and raw['progress']==dict(status='COLLECTING',frames=599,nativeTick=756,runtimeStatus='paused')
assert raw['cleanupExit']==dict(code=0,signal=None)and len(raw['partialDraws']['frames'])==599
assert any(r['code']=='HOST_SCHEDULE_OVERLOAD_DEBT'and r['tick']==756 for r in raw['failedRuntime']['diagnostics'])
retirement=bound(folder/'failed-capture-retirement.json');bind(folder/'result.json',retirement['rawSha256'])
assert retirement['checked']==13 and not retirement['alive']
assert seal['scalar']['status']=='CAPTURED'and seal['scalar']['frames']==256 and seal['scalar']['overflow']==0
assert seal['browserTrace']==seal['gpuQueries']=='NOT_ENABLED'
assert seal['scalar']['marks'][-1]['at']<raw['partialDraws']['frames'][-1]['drawStartMs']
analysispath=folder/'demand-matrix-reuse-partial-analysis.json';analysis=bound(analysispath)
assert analysis['status']=='SEALED_PREFIX_ATTRIBUTION_FULL_WINDOW_FAILED'and analysis['fullWindowStatus']=='FAIL'
assert analysis['normalRetirements']is None and analysis['cleanupRetirements']==13
assert len(analysis['samples'])==51 and len(analysis['negativeControls'])==10
assert analysis['totals']=={
    'demand-frustum-work':[6656,6400],'demand-product-reuse':[6656,4992],
    'demand-product-distinct':[4992,4992],'demand-bounds-work':[6272,256],'demand-corner-work':[6528,42728]}
assert analysis['potentialReuseFraction']==.75
localpath=root/'artifacts/engine-functional/N08/adjacent-frustum-products/run-Wgu4Xa/result.json'
local=gate(localpath)['cases'][0]['details']
assert local['decision']=='REJECT_LOCAL_BENEFIT_NOT_ESTABLISHED'and local['reduction']<.10
assert local['verify']==dict(comparisons=13,defaultCallbacks=2,frameIsolation=True,capacityVisits=7096,retired=True,staticDrawables=1024,animatedDrawables=128)
assert local['adjacent']==dict(comparisons=23,distinctTokens=True,copiedProduct=True,twoSlots=True,frameCancellation=True,signedZeroLanes=16)
bind(local['candidate'],local['candidateSha256'])
manifestpath=base/'adjacent-frustum-products-candidate.json';manifest=bound(manifestpath)
original_bind(manifest['source'],manifest['sourceSha256']);bind(manifest['snapshot'],manifest['sourceSha256'])
production=bound(base/'demand-matrix-reuse-source-check.json')
assert production['status']=='PRODUCTION_UNCHANGED'and len(production['sources'])==10
for p,h in production['sources'].items():original_bind(p,h)
for pattern in ['*demand-matrix-reuse*.mjs','*demand-matrix-reuse*.py','*adjacent-frustum-products*.mjs','*adjacent-frustum-products*.py']:
    for p in(root/'scripts/engine-product').glob(pattern):bind(p)
for pattern in ['demand-matrix-reuse-*.log','adjacent-frustum-products-*.log']:
    for p in base.glob(pattern):
        if not any(v in p.name for v in ['record','sync','planning','verification']):bind(p)
assert not (base/'demand-matrix-reuse-lint.log').read_text(encoding='utf-8-sig').strip()
report=dict(identity='n08-demand-matrix-reuse-progress/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    status='FAILED_WINDOW_PREFIX_MEASURED_ADJACENT_PRODUCT_CANDIDATE_REJECTED',productionChanged=False,qualification='NOT_RUN',
    previousVerification=str(previouspath),historicalSourceBindings=[dict(path=p,expectedSha256=h,snapshot=s)for(p,h),s in aliases.items()],
    contracts=contracts,failedWindow=dict(gate=str(failedpath),raw=str(folder/'result.json'),callbacks=599,tick=756,code='HOST_SCHEDULE_OVERLOAD_DEBT',
        cleanupRetirement=str(folder/'failed-capture-retirement.json')),
    prefix=dict(analysis=str(analysispath),metrics=analysis['metrics'],total=analysis['total'],work=analysis['totals']),
    local=dict(gate=str(localpath),details=local),productionSources=production['sources'],
    validation=dict(sealedRAFs=256,partitionedSubmissions=51,prefixNegativeControls=10,
        failedWindowCallbacks=599,failedCleanupRetirements=13,completeWindowPasses=0,
        originalDifferentials=13,additionalComparisons=23,signedZeroLanes=16,capacityVisits=7096,
        exactVisibilityFrames=24,warmVisibilityFrames=96,alternatingLocalRounds=21),
    findings=[
        'Current demand prefixmean2.1902ms:palette0.7255,bounds0.5333,visibility0.6451,keys0.1412,packet0.0902,cadence0.0549. Includes diagnostic counters; independent window,notbefore/aftercomparison.',
        '51newanimation submissions have6656realfrustum misses and6400existinghits.4992misses(75percent) follow anexact sixteen-lane equal model under the sameprojection but a distinctprivate matrix identity. This differs from rejected same-token-pair map.',
        'Two-slot pure-multiply candidate charges512Bperslot insideoriginal4MiB,keepsallper-miss clipping/errorsandgenericcallbacksemantics,clearsbegin/finish/cancel/clear. Original13differentials plus23additionalcomparisons,7096capacityvisits pass.',
        'Complete1024static/128animated visibilityworkmedian0.966667to0.920833ms isonly4.7414percentlower,belowfrozen10percent. Candidate rejected; noordinarytrial or productioninstallation.',
        'Capturefailed at599callbacks/Tick756100msdebt. Prefixsealed at11350.8ms beforelastsuccessfuldraw19773.1ms; originalgate remainsFAIL,onlyprefix attributed. No retries or fabricated4200/successfulretirement fields.'],
    limitations=['This turn has zero complete long-window passes and no new ordinary inputP95. Previous successful current-source production input/window remains independently bound, but does not erase this failure.',
        '13PID/birth identities were absent after failed-capture cleanup; this is separate from normal completed-window retirement acceptance.',
        'No causal attribution of overload to diagnostic instrumentation or hardware. All recorded failures and budgets retained.',
        'Production andnoflicker flags/mainbarrier/RAF-only/0and4msmax2tasks unchanged. N08A1/A2/A3NOT_RUN; hearing,privilegedheap,131Rustignores retained.'],
    next='Do not retry token-based or adjacent exact-value frustum product caches. Current palette/bounds togethermean1.259ms still dominate demand despite earlier multiply/corner reuse: partition validation, copies and merging on current real workload beforefurtherchange. Preserve failedwindow baseline andrequire actualordinaryperformance/lifecycle proof forpromotion.',hashes=hashes)
out=Path(tempfile.mkdtemp(prefix='demand-matrix-reuse-progress-',dir=base))/'result.json'
out.write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
planpath=root/'docs/development/ENGINE-PLAN.json';plan=read(planpath)
task=next(t for m in plan['milestones']for t in m['tasks']if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING'and all(a['status']=='NOT_RUN'for a in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append(
    '当前需求准备新增精确数值乘积计数，但本轮长窗在599回调/Tick756触发原100ms欠账保护暂停，门禁FAIL保留，未重跑；13PID/出生身份在失败清理后已退出，不能冒充正常完整窗口回收。此前封存256RAF、10125行零溢出，51新动画提交可作有限归因：需求均值2.1902ms，其中骨骼0.7255、包围盒0.5333、可见性0.6451ms，包含诊断开销；10负控拒绝假PASS/跨失败边界等错误。6656次实际视锥缓存未命中中，4992次为不同矩阵身份但16个数值完全相同，占75%，区别于已否决的同token对缓存。仅产物双槽候选每槽512B计入原4MiB预算，逐次裁剪/错误及默认回调不变，开始/结束/取消/清理均释放；原13差分、另23对照含16负零位、7096容量访问通过。完整1024静态/128动画可见性24帧等值、96热身、21交替轮中位0.966667→0.920833ms仅降4.7414%，未达事前10%门槛，拒绝且无普通候选采样。生产/防闪烁设置不变，本轮无新输入P95或完整长窗通过；N08资格NOT_RUN。')
task['implementation']['remaining'][0]=(
    '同token对和不同身份同数值的投影乘积缓存均已因完整工作收益不足被否决，不重复。当前封存失败窗口前缀中骨骼/包围盒合计均值1.259ms，下一步按实际调用拆分验证、复制和结果合并，避免继续仅按乘法次数推断收益。本轮599回调/Tick756的100ms欠账失败必须保留，不使用256RAF前缀或13失败清理退出冒充4200长窗通过；无新输入延迟，最近普通P9585.7888ms仍为前轮同源码独立证据。保持固定Tick、完整负载/数值校验、主帧屏障、RAF-only、preserveDrawingBuffer=true、desynchronized=false、0/4ms最多两任务。N08A1/A2/A3、Player/DPI/完整帧/重复/长时验收仍待完成，听音/堆特权/131Rust忽略不变。')
planpath.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(path=str(out),bindings=len(hashes),status=report['status'])))
