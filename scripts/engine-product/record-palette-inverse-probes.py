"""Retain both rejected inverse probes without claiming production speedup."""
from pathlib import Path
import shutil
exec(compile(Path('scripts/engine-product/record-screenshot-observer-control.py').read_text(encoding='utf-8').split('previous=base/')[0], 'record-screenshot-observer-control.py', 'exec'))
aliases={};original_bind=bind
archive=Path(tempfile.mkdtemp(prefix='palette-inverse-probes-plan-before-',dir=base))
for prefix in ['docs/development','public/engine-product/docs/development']:
    for name in ['ENGINE-DEVELOPMENT.md','ENGINE-CHECKLIST.md','ENGINE-BASELINE.md','ENGINE-BASELINE.json','ENGINE-PLAN.json','RESET-RECORD.md']:
        p=root/prefix/name;s=archive/prefix/name;s.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(p,s)
        digest=hashlib.sha256(s.read_bytes()).hexdigest();original_bind(s,digest)
        aliases[(str(p.resolve()),digest)]=str(s.resolve())
def bind(path,expected=None):return original_bind(aliases.get((str(Path(path).resolve()),expected),path),expected)
previouspath=base/'demand-matrix-reuse-final-verification.json';previous=bound(previouspath)
assert previous['status']=='FAILED_WINDOW_PREFIX_MEASURED_ADJACENT_PRODUCT_CANDIDATE_REJECTED'
contracts=[];probes=[]
for task,run,custom in [('palette-inverse-reuse','run-lsPwtR',12),('palette-inverse-joint-proof','run-TcMXxx',14)]:
    contractpath=root/'docs/development/contracts'/('N08-'+task.upper()+'.json')
    spec=bound(contractpath);contracts.append(str(contractpath))
    original_bind(spec['source'],spec['sourceSha256']);bind(spec['snapshot'],spec['sourceSha256'])
    bind(spec['candidate'],spec['candidateSha256']);bound(base/(task+'-candidate.json'))
    gatepath=root/'artifacts/engine-functional/N08'/task/run/'result.json';g=gate(gatepath);d=g['cases'][0]['details'];v=d['verify']
    assert d['decision']=='REJECT_LOCAL_BENEFIT_NOT_ESTABLISHED'and d['productionChanged']is False
    assert v['palettePairs']==3200 and v['invalidPoses']==16 and v['getterCases']==2 and v['customCases']==custom
    assert v['heldFrame']and v['detachedOutput']and v['failedCallCacheDiscarded']
    assert len(v['work'])==40 and len(d['timing'])==4
    assert all((w['baseline'],w['candidate'])==((512,109)if w['mode']=='recorded'else(512,512))for w in v['work'])
    assert all(0<r['reduction']<.10 for r in d['timing']if r['mode']=='recorded')
    if custom==14:assert v['splitGroupFrames']==3
    bind(d['candidate'],d['candidateSha256'])
    # The functional gate binds the generated browser scripts, all four bundles,
    # exact fixture and raw process result; PASS is correctness, not promotion.
    assert g['hashes']
    for pattern in [f'*{task}*.mjs',f'*{task}*.py']:
        for p in(root/'scripts/engine-product').glob(pattern):bind(p)
    for suffix in ['prepare','check']:bind(base/f'{task}-{suffix}.log')
    probes.append(dict(task=task,gate=str(gatepath),decision=d['decision'],timing=d['timing'],verification=v,
                       candidate=d['candidate'],candidateSha256=d['candidateSha256']))
sourcepath=base/'demand-matrix-reuse-source-check.json';sources=bound(sourcepath)['sources']
assert len(sources)==10
for p,h in sources.items():original_bind(p,h)
for p in ['studio/resource-validation/native-controller-number-admission.ts','studio/resource-validation/native-controller-render.ts']:
    bind(root/p)
lintpath=base/'palette-inverse-probes-lint.log';bind(lintpath)
assert not lintpath.read_text(encoding='utf-8-sig').strip()
bind(__file__)
report=dict(identity='n08-palette-inverse-probes-progress/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    status='INVERSE_ASSERTION_REUSE_MEASURED_BOTH_CANDIDATES_REJECTED',
    productionChanged=False,qualification='NOT_RUN',previousVerification=str(previouspath),
    historicalSourceBindings=[dict(path=p,expectedSha256=h,snapshot=s)for(p,h),s in aliases.items()],
    contracts=contracts,probes=probes,productionSources=sources,
    validation=dict(candidates=2,paletteByteComparisons=6400,invalidPoseComparisons=32,getterComparisons=4,
                    customBehaviorComparisons=26,splitGroupFrames=3,workFrames=80,
                    alternatingRoundsPerArm=21,ordinaryCandidateTrials=0,newInputCaptures=0,newLongWindowPasses=0),
    findings=[
        'Both candidates reduce actual inverse assertions from512to109 per recorded32actor frame; all-changing remains512. The first adds an exact comparison; the second shares that comparison with existing group-zero product reuse.',
        'Separate uninstrumented complete-prepare timings: first recorded1part0.360to0.350ms and4part0.355to0.350ms(2.78/1.41percent); shared proof0.350to0.335ms and0.355to0.330ms(4.29/7.04percent). Neither reaches frozen10percent gate.',
        'All-changing first1part slows3.61percent; both4part slow1.12percent. Actual timings and regressions retained. Inverse per-call diagnostic walltime includes nested timer overhead and cannot be subtracted to infer pure inverse CPU.',
        'Recorded local fixture arrays are mutable JSON, while ordinary admitted presentation matrices are frozen; these local medians are not an estimate of ordinary0.7255ms palette cost and not end-to-end latency.',
        'Code inspection: number admission checks finite lanes and affine structure, but does not establish inverse determinant/conditioning/cofactor-overflow validity. Do not remove inverse checks based on packet ownership.',
        'The exported number materializer alone does not establish ownership; admission returns numeric storage to its caller. Any future no-copy proof must be minted only by the private packet owner, never from caller-frozen arrays or externally reachable wire storage.'],
    limitations=[
        'No production code or noflicker settings changed; no new human visual acceptance, inputP95, ordinary trial or completed long-window acceptance.',
        'Previous599callback/Tick756 HOST_SCHEDULE_OVERLOAD_DEBT failure remains a failure. Prefix evidence is not a completed4200callback window.',
        'Latest current-source ordinary inputP9585.7888ms is prior independent evidence, not a result of these probes. N08A1/A2/A3 NOT_RUN; hearing/privilegedheap/131Rustignores retained.'],
    next='Stop exact-value inverse-proof variants; complete-work benefit is below threshold. Measure the remaining copy/admission cost on actual immutable owned presentation matrices before adding any ownership shortcut. Preserve full inverse validation and generic getter/iterator/error behavior; then require ordinary input/lifecycle evidence before promotion.',
    hashes=hashes)
out=Path(tempfile.mkdtemp(prefix='palette-inverse-probes-progress-',dir=base))/'result.json'
out.write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
planpath=root/'docs/development/ENGINE-PLAN.json';plan=read(planpath)
task=next(t for m in plan['milestones']for t in m['tasks']if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING'and all(a['status']=='NOT_RUN'for a in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append(
    '骨骼矩阵可逆性复用两版仅产物候选均被否决：32actor记录帧实际逆检查512→109，全变化仍512；第二版共享已有group0乘积比较，保留其他组及自定义非16拷贝行为。两版各3200字节差分、16非法姿态、2getter/负零、40工作帧及旧帧/输出隔离/失败回收通过，新增12/14自定义some/iterator/变值getter/重入/超长拷贝差分，第二版另3帧四独立组。独立无计时注入模块各21交替轮：第一版完整准备1/4part中位0.360→0.350和0.355→0.350ms，第二版0.350→0.335和0.355→0.330ms，仅2.78/1.41%及4.29/7.04%，均未达事前10%。保留全变化退化，未普通采样、未合入。局部JSON矩阵可变，与普通入口冻结矩阵不同，不据此替换原0.7255ms归因或输入P95。数值接收只证明有限/仿射，不证明可逆；外部materializer/可达wire不可自行授予私有所有权。生产十文件hash不变，原欠账失败及N08资格NOT_RUN保留。')
task['implementation']['remaining'][0]=(
    '停止收益不足的精确数值逆验证/投影乘积复用变体。下一步先在实际只读且由接收端私有持有的矩阵上测量重复复制/接收检查成本；不能用可变JSON局部微测推断普通入口耗时，不能凭freeze或公开materializer跳过完整逆检查。任何所有权快捷路径必须证明不能由外部注册，保持generic getter/iterator/错误顺序，并在普通输入/生命周期验证后才采用。生产防闪烁RAF-only、preserveDrawingBuffer=true、desynchronized=false、主帧屏障、0/4ms最多两任务不变。最近普通P9585.7888ms为此前同源码独立证据；599回调/Tick756欠账FAIL不得用前缀或清理退出替代。N08A1/A2/A3、Player/DPI/完整帧/重复/长时验收仍待完成；听音/堆特权/131Rust忽略不变。')
planpath.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(path=str(out),bindings=len(hashes),status=report['status'])))
