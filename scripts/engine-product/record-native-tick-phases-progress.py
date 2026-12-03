"""Seal native phase attribution and the isolated retarget reuse experiment."""
from pathlib import Path
import shutil
exec(compile(Path('scripts/engine-product/record-screenshot-observer-control.py').read_text(encoding='utf-8').split('previous=base/')[0], 'record-screenshot-observer-control.py', 'exec'))
archive=Path(tempfile.mkdtemp(prefix='native-tick-phases-plan-before-',dir=base));aliases={}
for prefix in ['docs/development','public/engine-product/docs/development']:
    for name in ['ENGINE-DEVELOPMENT.md','ENGINE-CHECKLIST.md','ENGINE-BASELINE.md','ENGINE-BASELINE.json','ENGINE-PLAN.json','RESET-RECORD.md']:
        source=(root/prefix/name).resolve();target=archive/prefix/name;target.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(source,target);aliases[str(source)]=str(target)
ordinary_bind=bind
def bind(path,expected=None):return ordinary_bind(aliases.get(str(Path(path).resolve()),path),expected)
regressionpath=root/'artifacts/r10-architecture/rust-regression/run-ChijMc/result.json';regression=bound(regressionpath)
assert regression['status']=='PASS' and not regression['changedInputs'] and len(regression['ignored'])==131
assert sum(s['passed'] for r in regression['runs'] for s in r['summaries'])==1069
for run in regression['runs']:assert run['exit']==0;bind(run['log'])
rebuilt={str((root/p).resolve()):h for p,h in regression['binaries'].items()}
previous=read(bind(base/'native-roundtrip-final-verification.json'));generatedInvalidations=[]
for p,h in previous['hashes'].items():
    if p in rebuilt:
        bind(p,rebuilt[p]);generatedInvalidations.append(dict(path=p,historicalSha256=h,currentSha256=rebuilt[p],reason='Required pre-change Rust regression rebuilt debug binary; old binary receipt is historical, not current executable acceptance'))
    else:bind(p,h)
contracts=[]
for name in ['N08-NATIVE-TICK-PHASES.json','N08-NATIVE-TICK-PHASES-VALIDATION.json']:
    p=root/'docs/development/contracts'/name;c=bound(p)
    for row in c['sources']:bind(row['path'],row['sha256'])
    contracts.append(str(p))
build=base/'native-tick-phases-build-hlqqqcqw';built=bound(build/'result.json')
assert built['status']=='PASS' and len(built['runs'])==3 and all(r['status']=='PASS' for r in built['runs'])
assert len(built['runs'][1]['cases'])==23 and all(x[1]=='ok' for x in built['runs'][1]['cases'])
for r in built['runs']:bind(r['log'],r['logHash'])
for name in ['failure.json','failure-checked.json','fixture-supplement.json','fixture-timing-correction.json','resume-fixture-method.json','resume-method.json']:
    bind(build/name)
for name in ['cargo-0.log','cargo-checked-0.log','cargo-checked-1.log']:bind(build/name)
paritypath=root/'artifacts/engine-functional/N08/native-tick-phases-parity/run-RS5fAJ/result.json';parity=gate(paritypath)
assert parity['cases'][0]['details']['ticks']==666 and parity['cases'][0]['details']['completePresentationAndPhysicsEqual']
gp=root/'artifacts/engine-functional/N08/native-tick-phases/run-4q1gpT/result.json';g=gate(gp)
folder=base/'input-capture-page-prepared-nC1cHE/capture-Y0Crdc';raw=bound(folder/'result.json')
assert raw['status']=='PASS' and len(raw['inputs'])==120 and raw['retirement']==dict(checked=13,alive=[]) and raw['exit']==dict(code=0,signal=None) and not raw.get('forcedCleanup')
assert raw['inputSummary']['budget']=='PASS' and raw['webglContext']['preserveDrawingBuffer'] and not raw['webglContext']['desynchronized']
reports={}
for name,count in [('native-tick-phases-analysis',5),('host-input-analysis',7),('input-latency-analysis',5),('input-publication-gate-analysis',8)]:
    p=folder/(name+'.json');r=bound(p);assert len(r['negativeControls'])==count;reports[name]=str(p)
phases=read(reports['native-tick-phases-analysis']);assert phases['nativeDetailedTicks']==32 and phases['nativeCompoundTicks']==64 and phases['matchedDetailedInputs']==2
probe=base/'native-retarget-probe-brvbvz3t';micro=bound(probe/'result.json');analysis=bound(probe/'analysis.json');contract=read(bind(probe/'contract.json'))
for p,h in contract['sources'].items():bind(p,h)
assert micro['data']['comparisons']==7680 and len(analysis['negativeControls'])==5 and analysis['summary']['decision']=='JUSTIFIES_ORDINARY_PATH_CANDIDATE'
for pattern in ['*native-tick-phases*.py','*native-tick-phases*.mjs','*native-retarget-probe*']:
    for p in (root/'scripts/engine-product').glob(pattern):bind(p)
for pattern in ['native-tick-phases-*.log','native-retarget-probe*.log']:
    for p in base.glob(pattern):
        if not any(x in p.name for x in ['record','sync','planning','verification']):bind(p)
bind(__file__)
record=dict(identity='n08-native-tick-phases-progress/1',status='ANIMATION_POSE_AND_TICK_COST_LOCALIZED_RETARGET_CANDIDATE_MEASURED',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),productionChanged=False,qualification='NOT_RUN',previousVerification=str(base/'native-roundtrip-final-verification.json'),historicalDocumentBindings=aliases,contracts=contracts,
    build=str(build/'result.json'),parity=str(paritypath),rustBefore=str(regressionpath),generatedInvalidations=generatedInvalidations,capture=dict(gate=str(gp),raw=str(folder/'result.json'),input=raw['inputSummary'],reports=reports),phases={k:phases[k] for k in ['tickPhasesMs','controllerPhasesMs','unmarkedStepMs','unmarkedControllerMs','matchedDetailedInputs','stderrBytes']},
    retargetProbe=dict(result=str(probe/'result.json'),analysis=str(probe/'analysis.json'),summary=analysis['summary']),validation=dict(nativeSessionCases=23,fullStateComparedTicks=666,realInputs=120,retiredProcesses=13,negativeControls=30,microprobeComparisons=7680),
    failures=[dict(stage='offline full metadata',path=str(build/'failure.json'),reason='Uncached unrelated anstyle1.0.14, no download; retry metadata --no-deps'),dict(stage='first native-session test compile',path=str(build/'failure-checked.json'),reason='Missing original immutable R10 native-components fixture in isolated clone; copied with source hash, retained original failure and explicit timing correction, unchanged23tests passed')],
    findings=['Actual32Ticks601..632: animation1.70624375ms,worldCommit0.908265625ms,guest0.622009375ms,physics0.344753125ms; pose2.058415625ms,preflight0.059240625ms,selection0.05205625ms. Only2actualinputTicks match detailed32, do not substitute cohort means.',
      'Step unmarked0.2780875ms/controller unmarked0.138321875ms retain observer formatting/stderr/clock and unmarked framework work; not assigned to game or pureCPU.',
      'Isolated neutral-profile microprobe120x32 synthetic actors: sourcevalidation0.0321525ms,retarget0.40505917ms,IK0.21821667ms. Exact-key last-entry candidate retarget0.0489125ms,total0.65542833→0.29544083ms,saving0.3599875ms54.924%; alternatingorderhalves bothpositive.7680originalresultcomparisons,3720hits120misses. Candidate only,not ordinary path gain.' ],
    limitations=['Diagnostic full120 P95=90.7458ms,max105.2827ms; no production performance improvement claimed.','Native wall timing, not CPU threadtime.32detailed/64native/120input cohorts distinct.','No production source, ordinary Release executable or no-flicker settings changed; required regression rebuilt debug executables with explicit old/current hashes. No new human visual acceptance.','N08-02 A1/A2/A3 and full16.7msframe/60Hz/60minute/multidevice remainNOT_RUN. Prior failures and listening/adminheap deferrals preserved.'],hashes=hashes)
out=Path(tempfile.mkdtemp(prefix='native-tick-phases-progress-',dir=base))/'result.json'
with out.open('x',encoding='utf-8') as f:json.dump(record,f,ensure_ascii=False,indent=2);f.write('\n')
planpath=root/'docs/development/ENGINE-PLAN.json';plan=read(planpath);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02');assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('完成隔离原生Tick/姿态分段：23原生会话测试、666Tick完整32角色/音频/UI/存档状态等价；120实际PNG及13进程正常退出，诊断P95=90.7458ms、max=105.2827ms保留。32个Tick601–632动画推进均值1.706244ms、世界提交0.908266ms、guest0.622009ms、物理0.344753ms；姿态2.058416ms、前置校验0.059241ms、选择0.052056ms，仅2个输入匹配该32Tick窗口，保留采样差异及观察余量。进一步以同中立骨骼资源120x32合成角色做交替顺序微基准：源校验0.032153ms、重定向0.405059ms、IK0.218217ms；单项精确键重定向复用候选将总计0.655428降至0.295441ms，7680结果比特对照一致，3720命中/120未命中；这是候选证据，不是普通入口加速。合计30负控检查。保留离线metadata缺anstyle失败、隔离目录漏拷原始夹具导致的编译失败及修正时序；生产代码与防闪烁设置未变。')
task['implementation']['remaining'][0]='将已测重定向复用候选实现为按ConstraintProgram独立归属的有界单项精确键缓存，保留每次源骨架校验和独立IK，补签名零/缺失骨骼/非法值/源及profile替换/容量/返回值隔离验证；先刷新Rust失败基线，再做666Tick完整状态和普通入口对照，微基准0.36ms收益不冒充输入改善。继续细分动画推进1.706ms及世界提交0.908ms。32详细Tick只匹配2输入；主线程调度等待约9.58ms仍独立。保持RAF-only、preserveDrawingBuffer=true、desynchronized=false及一次替换；N08-02 A1/A2/A3和全性能资格仍NOT_RUN。'
planpath.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(path=str(out),bindings=len(hashes),status=record['status'])))
