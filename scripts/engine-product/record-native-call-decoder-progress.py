"""Record current native wall attribution, failures and the unchanged production."""
from pathlib import Path
import shutil
exec(compile(Path('scripts/engine-product/record-screenshot-observer-control.py').read_text(encoding='utf-8').split('previous=base/')[0], 'record-screenshot-observer-control.py', 'exec'))
aliases={};original_bind=bind
def alias(path,snapshot,digest):
    original_bind(snapshot,digest);aliases[(str(Path(path).resolve()),digest)]=str(Path(snapshot).resolve())
archive=Path(tempfile.mkdtemp(prefix='native-call-decoder-plan-before-',dir=base))
for prefix in ['docs/development','public/engine-product/docs/development']:
    for name in ['ENGINE-DEVELOPMENT.md','ENGINE-CHECKLIST.md','ENGINE-BASELINE.md','ENGINE-BASELINE.json','ENGINE-PLAN.json','RESET-RECORD.md']:
        p=root/prefix/name;s=archive/prefix/name;s.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(p,s)
        alias(p,s,hashlib.sha256(s.read_bytes()).hexdigest())
failure=read(base/'native-call-analysis-hash-failure.json')
alias(failure['source'],failure['snapshot'],failure['sha256'])
def bind(path,expected=None):return original_bind(aliases.get((str(Path(path).resolve()),expected),path),expected)
previouspath=base/'palette-owned-admission-final-verification.json';previous=bound(previouspath)
assert previous['status']=='PRIVATE_FINITE_PROOF_ADOPTED_ORDINARY_INPUT_AND_LONG_WINDOW_VERIFIED'
contracts=[]
for name in ['N08-NATIVE-CALL-TASK-ATTRIBUTION','N08-NATIVE-CALL-TASK-128','N08-NATIVE-CALL-DECODER-128']:
    p=root/'docs/development/contracts'/(name+'.json');bound(p);contracts.append(str(p))
contract=read(contracts[-1])
production={p:h for p,h in contract['sourceHashes'].items()if '\\studio\\'in p}
for p,h in production.items():original_bind(p,h)
folder=base/'studio-engine-profile-prepared-5gWvUZ/capture-nuucts'
calls=bound(folder/'native-call-task-attribution-analysis.json')
cache=bound(folder/'native-cache-task-scopes-analysis.json')
callbacks=bound(folder/'native-call-callback-residual.json');mapping=bound(folder/'native-call-callback-map.json')
assert len(calls['negativeControls'])==12 and calls['syntheticNestedUnion']=='PASS'
assert len(cache['negativeControls'])==4 and cache['associatedFences']==cache['completeFences']==138
assert cache['nativeTasks']==182 and cache['boundaryClamps']==3 and len(cache['excludedFences'])==2
assert not cache['unassociatedNativeTasks'] and len(callbacks['checks'])==4
assert abs(sum(r['ms']for r in mapping['scopes']['cacheWait'])-cache['cacheWaitUnion']['exclusiveMs']['script-enclosure-not-self'])<1e-6
windows=[]
for capture,name,run in [('capture-2KNVth','native-call-task128','run-EsgeW6'),('capture-nuucts','native-call-decoder128','run-VGjvZF')]:
    gp=root/'artifacts/engine-functional/N08'/name/run/'result.json';gate(gp)
    rp=folder.parent/capture/'result.json';raw=bound(rp);seal=bound(rp.parent/'cadence-browser-result.json')
    identities={(p['pid'],p['birth'])for p in raw['runningProcesses']['processes']}
    assert raw['retirement']==dict(checked=len(identities),alive=[])and len(identities)==len(raw['runningProcesses']['processes'])
    assert raw['status']=='PASS'and raw['exit']==dict(code=0,signal=None)and not raw.get('forcedCleanup')
    assert raw['measurement']['drawCallbacks']==4200 and len(raw['negativeControls'])==12
    assert raw['measurement']['drawWindow']['samples']==3600 and raw['measurement']['commitWindow']['intervals']==3600
    assert raw['rendererHardware']['attributes']['preserveDrawingBuffer']and not raw['rendererHardware']['attributes']['desynchronized']
    assert raw['pause']['afterHold']==dict(tick=raw['pause']['tick'],status='paused')
    assert raw['audioClosed']['liveCursors']==0 and raw['audioClosed']['starts']==raw['audioClosed']['stops']
    assert seal['status']=='SEALED'and not seal['dataLossOccurred']and seal['bytes']<=33554432
    assert seal['scalar']['frames']==128 and seal['scalar']['overflow']==0
    for p in rp.parent.iterdir():
        if p.is_file():bind(p)
    windows.append(dict(gate=str(gp),raw=str(rp),retirements=len(identities),traceBytes=seal['bytes'],measurement=raw['measurement']))
bound(folder.parent/'prepared.json')
failedfolder=base/'studio-engine-profile-prepared-xVkoB1/capture-6Fy2q6'
fg=bound(root/'artifacts/engine-functional/N08/native-call-task-attribution/run-AXIs9j/result.json')
fr=bound(failedfolder/'result.json');assert fg['status']=='FAIL'and fr['status']=='FAIL'and '33554432'in fr['error']
assert fr['cleanupExit']==dict(code=0,signal=None)
for p in failedfolder.iterdir():
    if p.is_file():bind(p)
absence=read(failedfolder/'scoped-cleanup-recheck.json')
assert not absence['normalBirthCheckedRetirement']and not absence['aliveObservedPids']and not absence['aliveScopedCommandPaths']
for name in ['native-call-task128-missing-decoder.json','native-call-decoder128-preflight-count.json','native-call-analysis-hash-failure.json','native-call-analysis-hash-correction.json','native-call-task128-observer-derivation.json']:
    bound(base/name)
bind(failure['snapshot']);bind(failure['failureLog']);bound(failure['failedDerivation'])
for pattern in ['*native-call*.py','*native-call*.mjs','analyze-native-cache-task-scopes.py']:
    for p in(root/'scripts/engine-product').glob(pattern):bind(p)
for p in base.glob('native-call-*.log'):
    if not any(v in p.name for v in ['record','sync','planning','verification']):bind(p)
for pattern in ['native-call-*-analysis-*','native-call-*-driver-*','native-call-*-adapter-*','native-call-task128-analysis-*']:
    for directory in base.glob(pattern):
        if directory.is_dir():
            for p in directory.iterdir():
                if p.is_file():bind(p)
assert not(base/'native-call-helper-lint.log').read_text(encoding='utf-8-sig').strip()
summary=(
    '当前生产128RAF/2289.5ms有界跟踪已区分GC75.410ms、显式消息解码14.933ms、同步GPU客户端等待285.464ms；'
    '这些为去重墙钟占用，非原生CPU或单次输入延迟。证书活动查询28次19.6ms中18.642ms为同步等待；'
    '完成后getError139次127.4ms中122.028ms为同步等待。'
    '182个Chromium缓存许可任务唯一时序匹配138个完整fence，保留2边界排除和3次110us内量化夹取；'
    '缓存等待并集266.312ms中布局绘制76.457ms、回调剩余111.332ms、GC2.478ms、解码3.848ms，同步等待仅0.339ms，'
    '上述活动/错误查询重叠均0，不能当作该等待的主因。'
    '实际bundle/source-map把缓存等待回调剩余定位为React根回调38.951ms、无位置30.986ms、RAF20.542ms、端口接收16.003ms，'
    '仍为包围区间，不宣称React或原生内置函数独占CPU。'
    '两次4200回调/3600测量窗、24原负控和28PID身份正常退出通过；12调用/4缓存负控及回调区间守恒通过。'
    '首次256帧跟踪32MiB超限FAIL、五类别缺解码分析失败、13/14进程预检假设失败、离线sha128误替换失败均保留；'
    '修正只重分析相同六类别原始跟踪。超限窗仅后续进程缺席检查，无正常身份回收证明。'
    '生产未改，保留已采用有限值证明和防闪烁路径；普通输入仍沿用此前P9589.4176ms/max111.6589ms，未声称新收益。')
nextwork=(
    '当前证据优先指向缓存许可等待中的浏览器布局/绘制及React回调剩余，而非GC、消息解码或已测getError。'
    '继续对实际布局/提交与未归因回调内置工作做有界调用级归因；回调入口映射不是具体原生函数因果证明。'
    '先检查已有布局归属、React提交和隐藏详情/诊断回调/错误检查合并失败证据，不重复这些被拒候选或改变RAF优先级。'
    '只在新原因对应可减少重复工作且正确性/生命周期和普通输入对照证明收益后合入。'
    '此次无新生产优化或输入测量；N08A1/A2/A3、完整帧/重复/Player/DPI资格仍NOT_RUN。'
    '保留preserveDrawingBuffer=true、desynchronized=false、RAF-only、主帧屏障和0/4ms最多两准备任务；听音/管理员堆特权/131Rust忽略不变。')
report=dict(identity='n08-native-call-decoder-progress/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    status='CURRENT_NATIVE_CALL_AND_CACHE_TASK_WALL_ATTRIBUTED_PRODUCTION_UNCHANGED',productionChanged=False,qualification='NOT_RUN',
    previousVerification=str(previouspath),historicalSourceBindings=[dict(path=p,expectedSha256=h,snapshot=s)for(p,h),s in aliases.items()],
    contracts=contracts,productionSources=production,windows=windows,
    failedCapture=dict(gate=str(root/'artifacts/engine-functional/N08/native-call-task-attribution/run-AXIs9j/result.json'),raw=str(failedfolder/'result.json'),normalRetirement=False,absence=str(failedfolder/'scoped-cleanup-recheck.json')),
    diagnostic=dict(folder=str(folder),windowMs=calls['windowMs'],wholeWindow=calls['wholeWindow'],calls=calls['calls'],
        cacheWait=cache['cacheWaitUnion'],callOverlap=cache['nativeCallOverlapWithCacheWaitMs'],byRole=cache['byRole'],callbackSources=mapping['scopes']),
    validation=dict(fullWindows=2,callbacks=8400,measured=7200,windowNegativeControls=24,normalProcessRetirements=sum(w['retirements']for w in windows),
        callNegativeControls=12,cacheNegativeControls=4,completeFences=138,nativeCacheTasks=182,excludedFences=2,boundaryClamps=3,callbackChecks=4),
    findings=summary,next=nextwork,
    limitations=['128RAF early diagnostic lies inside the full-window600warmup; no steady-state or ordinary input extrapolation.',
        'Wall categories are disjoint but callback residual includes uninstrumented native work. Missing X spans are not measured zero or idle.',
        'Scalar precision is approximately100us. Tiny call spans and110us fence associations cannot establish subquantum call attribution.',
        'Cache permission is not GPU hardware completion. No unique nativeCPU/driver/GPU cause or complete explanation of historical41ms.',
        'No new human flicker acceptance, installation,publication or active-client replacement. Previous rejected optimizations and qualification failures remain.'],
    hashes=hashes)
out=Path(tempfile.mkdtemp(prefix='native-call-decoder-progress-',dir=base))/'result.json'
with out.open('x',encoding='utf-8')as f:json.dump(report,f,ensure_ascii=False,indent=2);f.write('\n')
planpath=root/'docs/development/ENGINE-PLAN.json';plan=read(planpath)
task=next(t for m in plan['milestones']for t in m['tasks']if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING'and all(a['status']=='NOT_RUN'for a in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append(summary);task['implementation']['remaining'][0]=nextwork
planpath.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(path=str(out),bindings=len(hashes),status=report['status'])))
