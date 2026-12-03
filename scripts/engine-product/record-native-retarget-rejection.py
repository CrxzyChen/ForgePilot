"""Keep measured native gain and whole-input regression; do not promote."""
from pathlib import Path
import re,shutil
exec(compile(Path('scripts/engine-product/record-screenshot-observer-control.py').read_text(encoding='utf-8').split('previous=base/')[0], 'record-screenshot-observer-control.py', 'exec'))
archive=Path(tempfile.mkdtemp(prefix='native-retarget-plan-before-',dir=base));aliases={}
for prefix in ['docs/development','public/engine-product/docs/development']:
    for name in ['ENGINE-DEVELOPMENT.md','ENGINE-CHECKLIST.md','ENGINE-BASELINE.md','ENGINE-BASELINE.json','ENGINE-PLAN.json','RESET-RECORD.md']:
        source=(root/prefix/name).resolve();target=archive/prefix/name;target.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(source,target);aliases[str(source)]=str(target)
ordinary_bind=bind
def bind(path,expected=None):return ordinary_bind(aliases.get(str(Path(path).resolve()),path),expected)
previous=bound(base/'native-tick-phases-final-verification.json')
contractpath=root/'docs/development/contracts/N08-NATIVE-RETARGET-CANDIDATE.json';contract=bound(contractpath)
for row in contract['sources']:bind(row['path'],row['sha256'])
preparedpath=base/'native-retarget-candidate-14_y0xop/prepared.json';prepared=read(bind(preparedpath))
for p,h in prepared['sources'].items():bind(p,h)
for relative in ['src/controller_constraints.rs','src/controller_constraints/tests.rs','src/controller_constraints/retarget_cache.rs','src/controller_constraints/retarget_cache_tests.rs']:
    p=preparedpath.parent/'workspace/animation'/relative;bind(p,prepared['candidateHashes'][str(p)])
assert not (root/'crates/animation/src/controller_constraints/retarget_cache.rs').exists()
tests=base/'native-retarget-candidate-tests.log';text=bind(tests).read_text(encoding='utf-8-sig');cases=re.findall(r'^test (\S+) \.\.\. (\S+)$',text,re.M)
assert len(cases)==68 and all(s=='ok' for _,s in cases) and '68 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out;' in text
runtime=base/'native-retarget-runtime-build-5q5ne28b/result.json';built=bound(runtime)
assert built['status']=='PASS' and len(built['runs'])==3 and all(r['status']=='PASS' for r in built['runs']) and len(built['runs'][1]['cases'])==23
for run in built['runs']:bind(run['log'],run['logHash'])
paritypath=root/'artifacts/engine-functional/N08/native-tick-phases-parity/run-46Iv6y/result.json';parity=gate(paritypath)
assert parity['cases'][0]['details']['ticks']==666 and parity['cases'][0]['details']['completePresentationAndPhysicsEqual']
folder=base/'native-retarget-windows-53gq892e';comparison=bound(folder/'result.json');shift=bound(folder/'wait-shift-analysis.json')
assert comparison['decision']=='DO_NOT_PROMOTE' and comparison['status']=='PASS_MEASURED_COMPARISON' and comparison['productionChanged'] is False
assert comparison['comparison']['savedPoseFraction']>=0.1 and comparison['comparison']['candidateInputP95Ms']>comparison['comparison']['baselineMeanInputP95Ms']+5
assert len(shift['negativeControls'])==5 and shift['status']=='PASS_ASSOCIATION_ONLY'
captures=[]
for c in comparison['captures']:
    gp=Path(c['gate'])/'result.json';g=gate(gp);raw=bound(c['raw']);reports={}
    assert raw['status']=='PASS' and len(raw['inputs'])==120 and raw['retirement']==dict(checked=13,alive=[]) and raw['exit']==dict(code=0,signal=None) and not raw.get('forcedCleanup')
    assert raw['inputSummary']['budget']=='PASS' and raw['webglContext']['preserveDrawingBuffer'] and not raw['webglContext']['desynchronized']
    for name,count in [('native-tick-phases-analysis',5),('host-input-analysis',7),('input-latency-analysis',5),('input-publication-gate-analysis',8)]:
        p=Path(c['reports'][name]);a=bound(p);assert len(a['negativeControls'])==count;reports[name]=str(p)
    captures.append(dict(c,gate=str(gp)))
for r in comparison['runs']:assert r['exit']==0;bind(r['log'],r['sha256'])
recovery=read(bind(folder/'summary-recovery.json'));assert len(recovery['stages'])==15 and all(r['exit']==0 for r in recovery['stages'])
bind(recovery['failureLog'],recovery['failureHash']);bind(recovery['source'],recovery['sourceHash'])
method=read(bind(base/'native-retarget-window-method.json'));bind(method['runner'],method['sha256'])
for pattern in ['*native-retarget*.py','*native-retarget*.rs']:
    for p in (root/'scripts/engine-product').glob(pattern):bind(p)
for p in base.glob('native-retarget-*.log'):
    if not any(x in p.name for x in ['record','sync','planning','verification']):bind(p)
bind(__file__)
record=dict(identity='n08-native-retarget-rejection/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),status='NATIVE_POSE_FASTER_BUT_INPUT_REGRESSION_CANDIDATE_NOT_PROMOTED',productionChanged=False,qualification='NOT_RUN',previousVerification=str(base/'native-tick-phases-final-verification.json'),historicalDocumentBindings=aliases,
    contract=str(contractpath),candidate=str(preparedpath),runtime=str(runtime),parity=str(paritypath),comparison=str(folder/'result.json'),waitShift=str(folder/'wait-shift-analysis.json'),captures=captures,
    measured=comparison['comparison'],waitShiftSummary=shift['summary'],validation=dict(originalAnimationCases=64,newRegressionCases=4,nativeSessionCases=23,fullStateComparedTicks=666,realInputs=360,normalRetirements=39,negativeControls=80),
    retainedBaseline=dict(rustPasses=1069,rustFailures=0,rustIgnored=131,source='artifacts/r10-architecture/rust-regression/run-ChijMc/result.json'),
    failureOrRejection=[dict(type='CANDIDATE_PERFORMANCE_REJECTION',reason='Native32Tick pose improved23.434%, but full120input candidateP9597.3254ms exceeds two surrounding baselineP95average89.0403ms by8.2851ms, more than frozen5ms tolerance.'),dict(type='SUMMARY_TOOL_ENCODING_FAILURE',evidence=str(folder/'summary-recovery.json'),reason='All3captures/12analyzers completed exit0; final summary defaultGBK failed onUTF8Chinese. Preserved failure and reconstructed same frozen arithmetic from completed artifacts; no rerun or altered acceptance.')],
    findings=['Three rawP95s89.5942/97.3254/88.4864ms; maxima102.0048/108.1273/112.7136ms retained. Nativepose means1.827984375/1.313965625/1.604275ms; detailed32Tick matchedinputcounts1/2/2 explicit.',
      'Full120input host queue-return→advance wait means7.2635667/9.08965/4.9288375ms. Candidate vs surroundingcontrolaverage +2.9934479ms; totalhost +2.7425842ms. Worker/native/transport +0.0882983ms; maindecode unchanged~0.0015ms; mainGCoverlap +0.0130062ms.',
      'Full120input mean input→publicationmetadata +3.2882221ms, firstcapture -0.16009125ms, totalcomposedupperbound +3.1287296ms. Do not sum mean differences to explain P95difference; schedulerassociation does not prove cachecausation.',
      'Cache remains isolated only. Runtimeproduction/renderer source and ordinaryRelease executables unchanged. Next measurement: distinguish authoritativeTick eligibility wait from late host wake/main browser task dispatch. No early Tick, droppedinput or flicker workaround.' ],
    limitations=['No production speedup or causal cache-regression claim. Candidate did not satisfy predeclared ordinary-entry adoption guard.','Native32Tick/120input cohorts differ; only1/2/2 matched detailedinputs, no native mean subtraction from host means.','Existing no-flicker settings retained; no newhuman visualacceptance.','N08-02 A1/A2/A3 and full16.7msframe/60Hz/60minute/multidevice remainNOT_RUN; previous failures,131Rustignores and listening/adminheap deferrals retained.'],hashes=hashes)
out=Path(tempfile.mkdtemp(prefix='native-retarget-rejection-',dir=base))/'result.json'
with out.open('x',encoding='utf-8') as f:json.dump(record,f,ensure_ascii=False,indent=2);f.write('\n')
planpath=root/'docs/development/ENGINE-PLAN.json';plan=read(planpath);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02');assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('完成有界单项精确键重定向复用候选并按预冻结实窗门槛拒绝推广：隔离68动画测试含4新增回归、23原生会话测试、666Tick完整状态等价通过。基线/候选/基线各120输入及13进程退出，P95=89.5942/97.3254/88.4864ms，max=102.0048/108.1273/112.7136ms；32Tick姿态均值1.827984/1.313966/1.604275ms，候选较两基线均值快23.434%约0.402164ms，但输入P95回退8.2851ms超过预定5ms容忍值，未改生产。详细32Tick仅匹配1/2/2输入，不混算均值。360输入全量归因：候选入队后至advance等待较两基线均值+2.993448ms，host总计+2.742584ms，Worker/native/transport仅+0.088298ms，主线程GC重叠仅+0.013006ms；metadata等待+3.288222ms，首截图-0.160091ms。80负控通过；保留UTF8数据被GBK汇总读取失败，按原公式仅恢复汇总，不重采样。Rust修改前1069通过/0失败/131忽略保留。')
task['implementation']['remaining'][0]='保持重定向缓存候选仅在隔离副本，不能因微基准/原生姿态快就推广；固定三窗输入P95回退已保留。下一步细分输入入队返回→advance开始等待（基线均值6.0962ms、候选9.08965ms）为权威Tick到期前的正常等待、到期后宿主唤醒/浏览器任务迟到；按同输入身份与单调时钟关联，先测再优化，不提前消费固定Tick、不丢输入。保留动画推进1.706ms/世界提交0.908ms待细分。保持RAF-only、preserveDrawingBuffer=true、desynchronized=false及一次替换防闪烁；N08-02 A1/A2/A3及完整性能资格仍NOT_RUN，既有失败/131Rust忽略及试听/管理员堆采样边界不变。'
planpath.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(path=str(out),bindings=len(hashes),status=record['status'])))
