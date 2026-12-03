"""Persist native subphase evidence without treating it as ordinary qualification."""
from pathlib import Path
import shutil,sys
exec(compile(Path('scripts/engine-product/record-screenshot-observer-control.py').read_text(encoding='utf-8').split('previous=base/')[0],
             'record-screenshot-observer-control.py','exec'))
previous=base/'input-critical-final-verification.json';prior=read(bind(previous))
oldpath=Path(prior['progress']);old=read(bind(oldpath,prior['hashes'][str(oldpath)]))
production=old['productionSources']
for p,h in production.items():bind(p,h)
buildpath=base/'world-commit-phases-build-10dllfjg/result.json';built=bound(buildpath)
assert built['status']=='PASS' and not built['productionChanged']
assert [len(r['cases'])for r in built['runs']]==[100,23,0]
assert all(r['status']=='PASS' and r['exit']==0 for r in built['runs'])
for run in built['runs']:bind(run['log'],run['sha256'])
bind(built['binary'],built['binarySha256'])
method=bound(buildpath.parent/'method.json')
for p,h in method['generatedHashes'].items():bind(p,h)
for name in ['fixture-supplement.json','runs.json','runs-resumed.json','cargo-0.log']:bind(buildpath.parent/name)
reuse=bound(base/'world-commit-prerequisite-reuse.json');assert reuse['status']=='RELEVANT_SOURCE_MECHANISMS_UNCHANGED'
contract=bound(root/'docs/development/contracts/N08-WORLD-COMMIT-PHASES.json')
gatepath=Path(sys.argv[1]).resolve();g=gate(gatepath)
analysispath=Path(sys.argv[2]).resolve();analysis=bound(analysispath)
assert analysis['status']=='ORIGINAL666_PARITY_AND16_NATIVE_SUBPHASES_VERIFIED' and len(analysis['negativeControls'])==8
assert analysis['validation']['ticks']==666 and analysis['validation']['completePresentationAndPhysicsEqual']
assert len(analysis['rows'])==16 and analysis['ticks']==[601,616]
candidatepath=Path(sys.argv[3]).resolve();candidate=bound(candidatepath)
assert candidate['status']=='LOCAL_EQUIVALENCE_VERIFIED' and candidate['decision']=='JUSTIFIES_RUNTIME_CANDIDATE'
assert candidate['tests']==66 and candidate['boundaryComparisons']==84 and candidate['data']['comparisons']==15360
assert not candidate['runtimeCandidateCompiled'] and candidate['conversionImprovementFraction']>=.25
candidate_method=read(bind(candidate['method']))
for p,h in candidate_method['generatedHashes'].items():
    if Path(p).name!='Cargo.lock':bind(p,h)
bound(root/'docs/development/contracts/N08-ANIMATION-CLOCK-CONVERSION.json')
for p in [root/'scripts/engine-product/probe-animation-clock-conversion.py',root/'scripts/engine-product/animation-clock-conversion-probe.rs',
          base/'animation-clock-conversion-probe.log',base/'animation-clock-conversion-finalize.log',
          base/'animation-clock-conversion-finalize-v2.log']:bind(p)
failure=bound(base/'world-commit-parity-before-qlezth24/failure.json')
for row in failure['sources']:bind(row['snapshot'],row['sha256'])
failure=bound(base/'animation-clock-parser-before-5_1411yy/failure.json')
for row in failure['sources']:bind(row['snapshot'],row['sha256'])
assert not (base/'world-commit-phases-lint.log').read_text(encoding='utf-8-sig').strip()
for p in base.glob('world-commit*.log'):
    if not any(s in p.name for s in ['-record.log','-sync.log','-planning.log','-verification.log']):bind(p)
for pattern in ['*world-commit*.py','*world-commit*.mjs']:
    for p in(root/'scripts/engine-product').glob(pattern):bind(p)
for directory in base.glob('world-commit-phases-parity-*'):
    if directory.is_dir():
        for p in directory.iterdir():
            if p.is_file():bind(p)
archive=Path(tempfile.mkdtemp(prefix='world-commit-plan-before-',dir=base));aliases=[]
for prefix in ['docs/development','public/engine-product/docs/development']:
    for name in ['ENGINE-DEVELOPMENT.md','ENGINE-CHECKLIST.md','ENGINE-BASELINE.md','ENGINE-BASELINE.json','ENGINE-PLAN.json','RESET-RECORD.md']:
        p=root/prefix/name;q=archive/prefix/name;q.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(p,q);bind(q)
        aliases.append(dict(path=str(p),snapshot=str(q),expectedSha256=hashes[str(q)]))
ranked={kind:sorted(((name,stats['mean'])for name,stats in analysis['summary'][kind].items()),key=lambda r:r[1],reverse=True)for kind in ['world','animation']}
description='；'.join(kind+': '+', '.join(f'{name} {ms:.6f}ms'for name,ms in values[:3])for kind,values in ranked.items())
summary=(
    '复核之前调度许可/原生往返诊断的全部相关源码哈希与当前一致，保留其机制证据，不把历史数值冒充本轮输入测量，停止重复固定Tick/JSON/管道普查。'
    '隔离原生副本新增worldcommit及animation细分，16Tick601–616，同一中立32角色夹具与普通Release作666Tick完整组件/渲染姿态/物理/音频/UI/存档等价，'
    '数值缓冲/有符号零及输出字节断言保留；世界100项和原生会话23项原测试通过，8归因负控通过。'
    '各子阶段均值前三项为'+description+'。'
    '阶段总和按同Tick包围测量约束，壁钟包括抢占及观察成本，不计普通输入、整帧或60Hz资格。'
    '保留首次世界测试编译因旧隔离副本漏原始tank-arena schema失败，以及对照适配器在启动前锚点匹配失败；更正工具后原断言通过。'
    f"隔离借用类型化动画时间字段候选通过64原动画测试及2新测试、84边界对照、15360结果比特对照；120交替批次冗余转换合计"
    f"{candidate['totalsMs'][0]:.6f}→{candidate['totalsMs'][1]:.6f}ms，局部改善{candidate['conversionImprovementFraction']*100:.3f}%。"
    f"绝对节省仅{(candidate['totalsMs'][0]-candidate['totalsMs'][1])/120:.6f}ms/128次调用，不能把98%局部比例称作帧改善。"
    '保留原Clock严格解码和完全相同时间/精度/溢出校验；减少中间JSON图而非缓存权威状态。'
    '该值仅类型化时间转换微基准，未代表实测每帧调用数；运行时调用补丁尚未编译/集成，未证明普通入口或输入改善。'
    '保留汇总器遗漏多行原测试和把预期test poison输出误判测试块边界两次工具失败，修正后读取同一日志，不重跑计时。'
    '生产源码、普通Release和防闪烁呈现设置不变。')
nextwork=(
    '借用类型化时间字段的隔离候选已通过动画原测试/边界/位级对照和预定局部收益门槛，不重复该微基准。'
    '下一步将animation-clock-conversion候选的runtimeCandidate与不含测试模块的animation_instance改动接入隔离原生构建，'
    '验证原生时钟/控制器/事件/动作/失败恢复及666Tick完整状态对照，再测普通窗口输入和对应原生阶段。'
    '局部绝对收益约0.104ms/128次，须先确认完整调用收益值得推进，不以98%相对数字夸大或把它当输入主因。'
    '先冻结普通对照/候选门槛，所有原校验、稳定Tick、生命周期与防闪烁路径保持；不能从微基准宣称端到端提速或直接合入生产。'
    '停止重新采集已解释的固定Tick和通用反序列化。'
    '世界提交已按变更对象处理，不假设全世界遍历；若对应主项更大应先分解该项。'
    '保留所有既有预算失败、131Rust忽略、用户暂缓听音和管理员堆特权条件，N08验收保持NOT_RUN。')
report=dict(identity='n08-world-commit-phases-progress/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    status='NATIVE_SUBPHASES_AND_TYPED_CLOCK_CANDIDATE_VERIFIED',productionChanged=False,qualification='NOT_RUN',
    previousVerification=str(previous),previousVerifiedBindings=prior['bindings'],productionSources=production,
    historicalSourceBindings=aliases,build=str(buildpath),gate=str(gatepath),analysis=str(analysispath),
    ranked=ranked,summary=analysis['summary'],candidate=str(candidatepath),candidateSummary={k:candidate[k]for k in ['tests','boundaryComparisons','totalsMs','conversionImprovementFraction','decision','runtimeCandidateCompiled']},
    validation=dict(worldTests=100,nativeSessionTests=23,completeStateTicks=666,actors=32,detailedTicks=16,negativeControls=8,animationTests=66,clockBoundaryComparisons=84,clockBitComparisons=15360),
    findings=summary,next=nextwork,limitations=analysis['limitations'],hashes=hashes)
out=Path(tempfile.mkdtemp(prefix='world-commit-progress-',dir=base))/'result.json'
with out.open('x',encoding='utf-8')as f:json.dump(report,f,ensure_ascii=False,indent=2);f.write('\n')
planpath=root/'docs/development/ENGINE-PLAN.json';plan=read(planpath)
task=next(t for m in plan['milestones']for t in m['tasks']if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN'for a in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix());task['implementation']['completed'].append(summary);task['implementation']['remaining'][0]=nextwork
planpath.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(path=str(out),bindings=len(hashes),status=report['status'])))
