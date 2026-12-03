"""Preserve current actual fence-stage observations and all diagnostic failures."""
import datetime
import hashlib
import json
import pathlib
import shutil
import tempfile

root=pathlib.Path.cwd();base=root/'artifacts/engine-product/N08';hashes={};cache={};aliases=[]
def read(p):return json.loads(pathlib.Path(p).read_text(encoding='utf-8-sig'))
def digest(p):
    p=pathlib.Path(p).resolve();s=p.stat();signature=(s.st_size,s.st_mtime_ns)
    if p not in cache or cache[p][0]!=signature:
        with p.open('rb') as f:h=hashlib.file_digest(f,'sha256').hexdigest()
        after=p.stat();assert signature==(after.st_size,after.st_mtime_ns);cache[p]=(signature,h)
    return cache[p][1]
snapshots=list(base.glob('fence-stages-v1-*'))
def bind(p,expected=None):
    p=pathlib.Path(p).resolve();h=digest(p)
    if expected is not None and h!=expected:
        matches=[f for f in snapshots if digest(f)==expected];assert len(matches)==1,(str(p),expected,h)
        preserved=matches[0];entry=dict(original=str(p),snapshot=str(preserved),sha256=expected)
        if entry not in aliases:aliases.append(entry)
        p=preserved;h=expected
    hashes[str(p)]=h;return p
def bound(p):
    d=read(bind(p))
    for key in ('hashes','sourceHashes','artifactHashes','projectHashes'):
        for f,h in d.get(key,{}).items():bind(f,h)
    return d
def gate(name,run,count):
    p=root/'artifacts/engine-functional/N08'/name/run/'result.json';d=bound(p)
    assert d['status']=='PASS' and len(d['cases'])==count and not d['failures'] and not d['skips'] and not d['changedInputs']
    assert all(c['status']=='PASS' for c in d['cases']);return dict(path=str(p),cases=d['cases'])

receipt_path=base/'retained-transform-presets-final-verification.json';receipt=read(bind(receipt_path));previous_path=pathlib.Path(receipt['record']);previous=read(bind(previous_path,receipt['hashes'][str(previous_path)]));production=previous['productionSources']
for p,h in production.items():bind(p,h)
contracts=[]
for name in ('N08-CURRENT-FENCE-STAGES.json','N08-CURRENT-FENCE-STAGES-v2.json'):
    p=root/'docs/development/contracts'/name;bound(p);contracts.append(str(p))
original=gate('fence-stages-original-idle','run-2BTwdc',4);observer=gate('current-fence-stages-observer','run-AjGyR7',3);capture=gate('current-fence-stages','run-7Fctga',1)
raw_path=pathlib.Path(capture['cases'][0]['details']['raw']);raw=bound(raw_path);prepared=bound(raw_path.parent.parent/'prepared.json')
assert raw['status']=='PASS' and len(raw['inputs'])==120 and raw['exit']==dict(code=0,signal=None)
assert raw['retirement']==dict(checked=13,alive=[]) and not raw.get('forcedCleanup')
assert raw['webglContext']['preserveDrawingBuffer'] and not raw['webglContext']['desynchronized']
input_analysis=bound(raw_path.parent/'input-latency-analysis.json');publication=bound(raw_path.parent/'input-publication-milestones-analysis.json');gap=bound(raw_path.parent/'input-candidate-gap-analysis.json');stages=bound(raw_path.parent/'current-fence-stages-analysis.json');cohorts=bound(raw_path.parent/'current-fence-cycle-cohorts.json')
assert len(input_analysis['negativeControls'])==5 and len(publication['controls'])==6 and len(gap['negativeControls'])==6
assert len(stages['negativeControls'])==6 and len(cohorts['negativeControls'])==4
assert stages['completeCandidates']==565 and stages['repeatedCandidateOccurrences']==41 and stages['leftCensoredRafCandidates']==[1]
assert not stages['openCandidates'] and stages['fenceCounts']==dict(total=716,animation=150,main=566,leftCensored=1,open=1,canceled=0)
assert len(raw['fenceStages']['scopes'])==1 and raw['fenceStages']['characters']==10716
assert cohorts['all']['count']==564 and cohorts['withAnimationFence']['count']==150 and cohorts['withoutAnimationFence']['count']==414
failed_gate_path=root/'artifacts/engine-functional/N08/current-fence-stages/run-mg19Bs/result.json';failed=bound(failed_gate_path);assert failed['status']=='FAIL' and len(failed['failures'])==1
failed_raw_path=base/'input-capture-page-prepared-cIx2o3/capture-en6C0P/result.json';failed_raw=bound(failed_raw_path);assert failed_raw['fenceStages']['overflow']==4498 and failed_raw['cleanupExit']==dict(code=0,signal=None)
retirement=bound(failed_raw_path.parent/'post-failure-retirement.json');assert len(retirement['checkedPids'])==13 and not retirement['alivePids']
for p in snapshots:bind(p)
for name in ('current-fence-stages-analyzer-before-candidate-occurrences.py','current-fence-stages-analyzer-before-left-raf.py'):bind(base/name)
for name in ('input-fence-stages.mjs','prepare-current-fence-stages.mjs','capture-current-fence-stages.mjs','check-current-fence-stages.mjs','analyze-current-fence-stages.py','analyze-fence-stage-cohorts.py'):bind(root/'scripts/engine-product'/name)
for p in base.glob('current-fence-stages-*.log'):
    if not p.name.startswith('current-fence-stages-record') and p.name not in ('current-fence-stages-sync.log','current-fence-stages-planning.log'):bind(p)
assert not (base/'current-fence-stages-lint-v2.log').read_text(encoding='utf-8-sig').strip()
bind(__file__)
record=dict(identity='n08-current-fence-stages-progress/1',status='CURRENT_ANIMATION_FENCE_AND_PUBLICATION_CYCLES_ATTRIBUTED',qualification='NOT_RUN',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),previous=str(previous_path),reusedHistoricalVerification=str(receipt_path),productionChanged=False,productionSources=production,contracts=contracts,checks=dict(original=original,observer=observer),capture=capture,raw=str(raw_path),input=dict(upperBoundMs=input_analysis['upperBoundMs'],budget=input_analysis['budget']),stageAnalysis=str(raw_path.parent/'current-fence-stages-analysis.json'),cohortAnalysis=str(raw_path.parent/'current-fence-cycle-cohorts.json'),stageSummary={k:v for k,v in stages.items() if k not in ('candidates','slowestSix','hashes')},cohortSummary={k:v for k,v in cohorts.items() if k not in ('cycles','slowestSix','hashes')},historicalSourceAliases=aliases,
    failures=[dict(gate=str(failed_gate_path),raw=str(failed_raw_path),reason='Repeated full resource-scope strings exceeded1MiB observation budget;4498overflow events, result rejected.',resolution='Version2 exact-string scope interning stores one10716character scope andscalarfenceidentities; originalsamecapacity retained. All13failedcapturePIDs absent afternormalcleanup.'),dict(log=str(base/'current-fence-stages-analysis.log'),reason='First analyzer assumed unique snapshotsequence/tick per candidate.',resolution='Actual41repeatedoccurrences retained; exactidentity plusnonoverlappingtemporaloccurrence joins fences.'),dict(log=str(base/'current-fence-stages-analysis-corrected.log'),reason='First completedcandidate RAFwasqueued beforeobservation began.',resolution='Candidate1 ready-to-RAF partition explicitlyleftcensored/null, retained inother validpartitions. Subsequent564RAFpartitions verified; nofilled-inzero.')],
    findings=[
        'Instrumentationexists onlyinisolatedbuild. OriginalclientWaitSync calledoncewithzero flags/timeout; noadditionalqueries orschedulechanges. Original4idle/deadlinecases,active5scenarioGLcall/result/errorparity,bounds/inactive/retirement and2000fenceexactscope-interning pass.',
        'Current120inputdiagnostic P9590.0216msPASS100; original5pixel/input,6milestone,6gap,6newfence and4cyclecontrols pass.13processbirthidentities retired. Thisisnotordinary-input causalcomparison orqualification.',
        '565completecandidates,41repeatedsnapshotoccurrences,716fences including150animation/566main;1leftcensoredmainfence and1openmainfenceatobservationend remainexplicit. Noopencandidates. Firstcandidate RAFqueuedbeforeobservation isleftcensored;564latercycles fullypartitioned.',
        'OriginalanimationquerycallP95.1ms andpostreadyvalidationP95.9ms. CandidatepreparationP9521.8ms,ready-to-RAFP956.2ms,RAFdrawafterreadyP954.5ms. CandidatephaseP95s cannotbeadded orcalledGPUselftime.',
        'Samecyclecohorts:150withnewanimationfence publicationintervalmedian31.7/P9546.8ms;414withoutnewanimationfence median17.8/P9527.1ms. No-fence isnotproof ofcachehit orzeroGPUwork. Cohortcomparison isobservational.',
        'Slowest6publicationcycles meanpartition:previouspublication-to-candidate14.3667ms,candidatepreparation28.6333ms,ready-to-RAF2.6167ms,draw4.3833ms,publication.0667ms. Withinthat samepreparationcohort:presubmit8.7833,confirmedpending9.6667,readinessunknown7.2667,ready-to-validation1.1167,validation.3333,aftervalidation1.4667ms.',
        'Mainremainingcost isnot thezero-timefencequerycall itself. Candidatepre-submit work andwait/resume conditions dominate tail. Do not labelunknownreadiness pureGPU/driver/GC, or repeat previouslyrejectedtimer/overlap/certificate64variants unchanged.',
        'Production/no-flickerconfiguration unchanged. FixednativeUI2,RAF-onlypublication,0/4msmax2preparationtasks,preserved synchronizedWebGL kept. FullN08three-repetition/host/DPI/fullframe/input/memoryqualification remains incomplete;listening/adminheap deferrals unchanged.'
    ],next='Measure the specific pre-submit calls oncurrentcandidate timeline (especially preparation thatcreatesnonewanimationfence), plusready-query-to-validation overhead, before anotherproductiontrial. Retain exactcandidateoccurrences andsamepublication-tailcohort. Use current150fresh-fence/414no-fencecycle evidence; noassumption thatquerycall,validation,GC orphysicalGPUalone dominates. Existingknownpending vsunknownreadiness boundaries andno-flickerpath remain. FullN08 qualification stillrequired.',hashes=hashes)
out=pathlib.Path(tempfile.mkdtemp(prefix='current-fence-stages-progress-',dir=base));path=out/'result.json';path.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02');assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance']);shutil.copyfile(plan_path,out/'ENGINE-PLAN.before.json');task['evidence'].append(path.relative_to(root).as_posix())
task['implementation']['completed'].append('当前候选栅栏分段完成：仅隔离构建观察原clientWaitSync/输出校验，无新增GL查询或调度改变。原4栅栏空闲/超时、5开启观察的GL行为对照及容量/退役/2000身份共享范围检查通过。首轮重复完整范围字符串4498溢出被拒绝、13进程退出；v2仅驻留一个10716字符范围并记录精确数字身份。120输入诊断P9590.0216ms，5原输入/6里程碑/6空档/6栅栏/4周期负控及13退出通过。565完整候选含41重复快照出现，716栅栏含150动画/566主绘制；1首端栅栏、1末端主栅栏和首候选未观测RAF边界明确保留。动画查询P950.1ms、查询成功后输出校验P950.9ms；候选准备P9521.8ms、就绪后RAF等待6.2ms、RAF内就绪后绘制4.5ms。564完整发布周期：带新动画栅栏150组间隔中位31.7/P9546.8ms，无新动画栅栏414组17.8/27.1ms，不冒充随机因果或缓存命中。最慢6同周期准备均值28.6333ms中提交前8.7833、确认未完成9.6667、就绪未知7.2667、查询成功至校验1.1167、校验0.3333、校验后1.4667ms；继续定位提交前调用，不把轮询间隔都算GPU。生产与防闪烁路径不变，N08验收仍NOT_RUN。')
task['implementation']['remaining'][0]=record['next'];plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8');print(json.dumps(dict(result=str(path),bindings=len(hashes),productionChanged=False,status=record['status'])))
