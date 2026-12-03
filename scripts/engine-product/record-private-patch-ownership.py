"""Record the measured duplicate traversal counterfactual and exact restoration."""
import datetime,hashlib,json,pathlib,re,shutil,tempfile
root=pathlib.Path.cwd();base=root/'artifacts/engine-product/N08'
read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
def sha(p):
    with open(p,'rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
hashes={};archives={};substitutions=[]
def bind(p):
    p=pathlib.Path(p).resolve();hashes[str(p)]=sha(p);return p
def verify(mapping):
    for p,h in mapping.items():
        if pathlib.Path(p).is_file() and sha(p)==h:bind(p)
        else:
            assert h in archives,(p,h)
            row=dict(source=p,sha256=h,snapshot=str(archives[h]))
            if row not in substitutions:substitutions.append(row)
contract=bind(root/'docs/development/contracts/N08-PRIVATE-PATCH-OWNERSHIP.json');spec=read(contract)
candidate=read(bind(base/'private-patch-candidate-iz18b6ug/sources.json'))
for row in spec['sources']+candidate:
    p=bind(row['snapshot']);assert sha(p)==row['sha256'];archives[row['sha256']]=p
first_checker=bind(base/'private-patch-before-3b_p2_qh/check-before-empty-first-delta-fix.mjs');archives[sha(first_checker)]=first_checker
for row in spec['sources']:assert sha(bind(row['path']))==row['sha256']
assert not (root/'scripts/engine-product/check-private-patch-ownership.mjs').exists()
before=pathlib.Path(spec['sources'][0]['snapshot']).read_text(encoding='utf8');after=pathlib.Path(candidate[0]['snapshot']).read_text(encoding='utf8')
consume=lambda text:'\n'.join(line.strip() for line in re.findall(r'const consume = <T>[\s\S]*?\n\s+};',text)[0].splitlines())
assert consume(before)==consume(after)
previous=bind(base/'browser-task-receiver-progress-h30a3gzq/result.json');verify(read(previous)['hashes'])
gates=[]
for name,folder,count in [
    ('before-differential','N08/private-patch-baseline/run-YJQlsC',4),
    ('candidate-differential','N08/private-patch-candidate/run-DdoKL0',4),
    ('generic','N08/private-own-generic-current-baseline/run-TN7Tp4',2),
    ('original-delta','R15/studio-render-publication-delta/run-hjMGne',1),
    ('real-port','N08/render-port-fields/run-DmsRSv',5),
    ('phase-candidate','N08/input-tail-trace/run-5H5Qd6',1),
    ('ordinary-candidate','N08/input-tail-trace/run-zwl1NP',1),
    ('ordinary-control','N08/input-tail-trace/run-ciuDpg',1),
    ('phase-control','N08/input-tail-trace/run-jdvh45',1)]:
    p=bind(root/'artifacts/engine-functional'/folder/'result.json');g=read(p)
    assert g['status']=='PASS' and not g['skips'] and not g['failures'] and not g['changedInputs'] and len(g['cases'])==count and all(c['status']=='PASS' for c in g['cases'])
    verify(g['hashes']);verify(g['artifactHashes']);gates.append(dict(name=name,path=str(p),scope=g['scope'],cases=g['cases']))
p=bind(root/'artifacts/r10-architecture/P68-01/run-KnYavq/result.json');g=read(p)
assert g['status']=='PASS' and len(g['cases'])==4 and not g['skips'] and not g['failures'] and not g['changedInputs'];verify(g['hashes'])
gates.append(dict(name='architecture',path=str(p),scope=g['scope'],cases=g['cases']))
failed=read(bind(root/'artifacts/engine-functional/N08/private-patch-baseline/run-rHIR9B/result.json'))
assert failed['status']=='FAIL' and len(failed['failures'])==1 and sum(c['status']=='PASS' for c in failed['cases'])==3
assert 'Cannot set properties of undefined' in failed['failures'][0]['error'];verify(failed['hashes']);verify(failed['artifactHashes'])
work=gates[1]['cases'][0]['details']
assert work['before']==dict(freezes=78851,repeatedFreezes=39795,enumerations=55951,repeatedEnumerations=22649)
assert work['after']==dict(freezes=56202,repeatedFreezes=17146,enumerations=33302,repeatedEnumerations=0)
assert work['ticks']==136 and work['snapshots']==137 and work['completeValuesEqual']
assert gates[1]['cases'][1]['details']['rejected']==12 and gates[4]['cases'][-1]['details']['completeStatesEqual']==451
windows=[]
for label,folder,p95,budget,created,measured,unpaired,pending,phases in [
    ('phase-candidate','input-capture-page-prepared-TIh9Kg/capture-7TCZXq',106.5488,'FAIL',173,172,[],[173],True),
    ('ordinary-candidate','input-capture-page-prepared-09Aecb/capture-pMJwi4',106.5667,'FAIL',163,163,[163],[],False),
    ('ordinary-control','input-capture-page-prepared-lv5tJF/capture-ZT9RBU',104.6741,'FAIL',170,170,[170],[],False),
    ('phase-control','input-capture-page-prepared-lTLtZ9/capture-grD9TC',96.0492,'PASS',155,155,[],[],True)]:
    p=bind(base/folder/'result.json');raw=read(p);analyses={}
    assert raw['status']=='PASS' and raw['retirement']==dict(checked=13,alive=[]) and raw['exit']==dict(code=0,signal=None)
    assert raw['webglContext']['desynchronized'] is False and raw['webglContext']['preserveDrawingBuffer'] is True
    assert raw['finalRuntime']['status']=='paused' and 'hostScheduleOverload' not in raw['finalRuntime']
    for name in ['input-latency-analysis','input-tail-stage-analysis','input-gpu-timing-analysis']+(['publication-receiver-analysis'] if phases else []):
        a=read(bind(p.parent/(name+'.json')));verify(a['hashes']);analyses[name]={k:v for k,v in a.items() if k!='hashes'}
    latency=analyses['input-latency-analysis'];assert latency['budget']==budget and abs(latency['upperBoundMs']['p95']-p95)<.001 and len(latency['negativeControls'])==5
    assert len(analyses['input-tail-stage-analysis']['negativeControls'])==3 and len(analyses['input-gpu-timing-analysis']['negativeControls'])==10
    a=analyses['input-gpu-timing-analysis']['animation'];assert a['queries']['created']==a['queries']['deleted']==created and a['queries']['live']==0 and a['measured']==measured
    assert a['measuredWithoutCompletedFence']==unpaired and [r['ordinal'] for r in a['pending']]==pending
    boundary=None
    if unpaired or pending:
        trace=raw['presentationInputTrace'];last=trace['gpu']['rows'][-1];assert last['ordinal']==created and last['fenceId']==trace['candidates']
        events=[r for r in trace['rows'] if r[0] in [1,2,3,4] and r[2]==last['fenceId']]
        assert events[0][0]==1 and all(r[0]==2 and r[3]==37147 for r in events[1:])
        boundary=dict(query=last,events=events,status='TERMINAL_PENDING_QUERY' if pending else 'TERMINAL_MEASURED_QUERY_HOST_FENCE_INCOMPLETE')
    if phases:
        phases_result=analyses['publication-receiver-analysis'];assert len(phases_result['pairedInputs'])==120 and len(phases_result['negativeControls'])==10
    windows.append(dict(label=label,raw=str(p),input=latency['upperBoundMs'],budget=budget,retirement=raw['retirement'],commits=latency['commits'],terminalBoundary=boundary,analyses=analyses))
for p in base.glob('private-patch*.log'):
    if not p.name.endswith('-record.log'):bind(p)
bind(root/'scripts/engine-product/record-private-patch-ownership.py')
for name in ['studio/electron/renderer/viewport-frame-source.ts','studio/electron/renderer/EngineViewport.tsx','studio/electron/renderer/workbench-runtime-store.ts']:bind(root/name)
out=pathlib.Path(tempfile.mkdtemp(prefix='private-patch-progress-',dir=base))
report=dict(identity='n08-private-patch-progress/1',status='DUPLICATE_TRAVERSAL_REMOVED_IN_CANDIDATE_NO_USEFUL_LATENCY_GAIN_REJECTED_EXACT_BASELINE_RESTORED',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),previous=str(previous),contract=str(contract),production=spec['sources'],rejectedCandidate=candidate,gates=gates,initialFixtureFailure=failed,work=work,windows=windows,archivedSourceSubstitutions=substitutions,
    findings=[
        'Before implementation, actual136Worker ticks/137snapshots confirmed22,649duplicate object enumerations and39,795duplicate freeze calls across combined apply+own. Baseline corrected4casesPASS. The initial3/4run failed because firstdelta legitimately had zero changed drawables; exact checker and failure preserved. Malformed tests now insert a valid existing semantic-ID entry before corruption.',
        'Candidate installed unchanged private deep owner at patch entry construction using an explicit pure ownership callback; presentation never imported control. Generic apply/copy unchanged. Exact consume-body equality verified. Counted repeated enumerations22,649→0,freeze calls78,851→56,202,remaining duplicatefreezes17,146. Full runtime/render/audio values andstaticidentity preserved;12negative candidates reject and recover without changing baseline. Privatecycle now explicitcycleerror instead of stackoverflow; generic behavior unchanged.',
        'Candidate4differentialcases,originalgeneric2,delta1,actualMessagePort5including450ticks/451states,architecture4,types/lint allpass. Paired uninstrumented Node CPU median.3384→.35315ms;P951.6501→1.5565ms. Work-count reduction alone does not establish useful latency gain.',
        'Browser phase candidate1151rows/910changedTicks: receiver changedTickmedian.9/P951.4ms; baseline earlier1020rows/779changedTicks median1.0/P951.4 and adjacent1051rows/810changedTicks median1.0/P951.3. Candidateownmedian~.1ms replaces baseline.5 but applymedian~.8 replaces baseline.4. Much of the cost moved between phases; the total did not show a meaningful tail improvement.',
        'Original120input candidate106.5667msFAIL versus adjacent exactcontrol104.6741msFAIL. Phase diagnostic candidate106.5488msFAIL,restored96.0492msPASS; different instrumentation is not ordinary qualification. No stable gain justifies the additional entry-owner path. Candidate twofiles/checker archived, production twofiles byte-restored, candidate-only checker removed. Normalcomposition/READ/2prechecks unchanged.',
        'All4captures retain originalpixel/input/ledger/audio/13processretirement. Phasecandidate173queriesdeleted with172measured and final173/fence817pending; ordinarycandidate163measured/deleted with finalfence757uncompleted;control170measured/deleted with finalfence801uncompleted;phasecontrol155fullymeasured/paired/deleted. No missing boundary reported as completed.'],
    next='Investigate React/content invalidation using exact ordinary publications. Current viewport-frame-source compares entire payload identity; controller tick updates create new payloads even when content dependencies may be unchanged. First measure actual controller/catalog/drawable/resource identities and React/effect work. Then, if safe, reuse a content version across pose-only frames while every authoritative frame still reaches draw/preparation/picking. Prove content/visibility/resource/material/camera/identity changes invalidate correctly; do not retain stale draw snapshots or skip admission. Keep normal composition and all budgets.',
    limitations=['N08-02 remainsIMPLEMENTING/all3acceptanceNOT_RUN;ordinary100ms/fullframe16.7ms qualification incomplete.','N06listening andN08-01privilegedheap deferrals and historical failures retained.'],hashes=hashes)
result=out/'result.json';result.write_bytes((json.dumps(report,ensure_ascii=False,indent=2)+'\n').encode())
planpath=root/'docs/development/ENGINE-PLAN.json';plan=read(planpath);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance']) and not any('private-patch-progress-' in e for e in task['evidence'])
shutil.copyfile(planpath,out/'ENGINE-PLAN.before.json');task['evidence'].append(result.relative_to(root).as_posix())
task['implementation']['completed'].append('完成私有patch所有权复用反事实并撤回：136真实Worker Tick/137快照确认原接收22,649重复枚举、39,795重复冻结；候选移除重复枚举，冻结78,851→56,202，完整值/静态身份/12失败恢复一致。首版夹具误以为首delta有changed项的3/4失败保留，修正后基线及候选4/4；通用2、原delta1、真实端口5含450Tick/451状态、架构4及类型/lint通过。但Node中位0.3384→0.35315ms，浏览器变化Tick接收仅约1.0→0.9ms且尾部1.4ms无改善，相邻原版P95为1.3ms，主要把own的0.5ms转移到apply。普通输入候选106.5667ms与恢复104.6741ms均FAIL；分段诊断106.5488ms FAIL/恢复96.0492ms PASS，不当普通验收。四轮原120输入/像素/账本/音频/13进程退出完整；173查询末项未测、163/170末fence未完成及155全配对边界保留。无有用延迟收益，候选两源及专用检查归档并精确恢复生产，不增加当前所有权API。下一步量化controller姿态更新造成的React内容版本失效。')
task['implementation']['remaining'][0]='继续解决普通输入稳定超100ms；私有patch所有权候选虽消除22,649重复枚举，却主要搬移own/apply耗时，接收尾部及普通输入106.5667ms未优于相邻原版104.6741ms，已撤回。下一步以真实普通发布测量viewport-frame-source整payload身份失效：控制器pose-only Tick是否在资源/结构依赖未变时驱动React和effect重建，再考虑稳定content版本、保留每Tick frame投递和最新绘制/拾取。必须覆盖资源/材质/可见性/摄像机/身份切换失效，不能跳校验或用旧快照；先证据后改动，保持正常合成/READ/2预检查/全部负载质量预算。N08-02三验收仍NOT_RUN，N06/N08-01暂缓不变。'
planpath.write_bytes((json.dumps(plan,ensure_ascii=False,indent=2)+'\n').encode());print(json.dumps(dict(result=str(result),files=len(hashes),gates=len(gates))))
