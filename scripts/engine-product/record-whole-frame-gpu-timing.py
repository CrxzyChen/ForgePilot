"""Bind opt-in complete submission timing separately from product qualification."""
import datetime,hashlib,json,math,pathlib,shutil,statistics,tempfile
root=pathlib.Path.cwd();base=root/'artifacts/engine-product/N08'
read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
def sha(p):
 with open(p,'rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
hashes={}
def bind(p):
 p=pathlib.Path(p).resolve();hashes[str(p)]=sha(p);return p
def verify(mapping):
 for p,h in mapping.items():assert sha(bind(p))==h,p
def stats(v):
 a=sorted(v);return dict(samples=len(a),p50=statistics.median(a),p95=a[math.ceil(len(a)*.95)-1],maximum=a[-1]) if a else dict(samples=0)
contract=bind(root/'docs/development/contracts/N08-WHOLE-FRAME-GPU-TIMING.json');spec=read(contract)
for row in spec['sources']:assert sha(bind(row['path']))==sha(bind(row['snapshot']))==row['sha256']
gates=[]
for name,folder in [('observer','R15/studio-gpu-pass-observer/run-PD415N'),('ordinary-input-diagnostic','N08/input-tail-trace/run-D4f2kY')]:
 p=bind(root/'artifacts/engine-functional'/folder/'result.json');g=read(p)
 assert g['status']=='PASS' and not g['skips'] and not g['changedInputs'] and not g['failures'] and len(g['cases'])==1 and g['cases'][0]['status']=='PASS'
 verify(g['hashes']);verify(g['artifactHashes']);gates.append(dict(name=name,path=str(p),scope=g['scope'],cases=g['cases']))
observer=gates[0]['cases'][0]['details'];assert len(observer['cases'])==14 and observer['ownedAfterTeardown']==0
p=bind(base/'input-capture-page-prepared-BwZsen/capture-4F5gry/result.json');raw=read(p)
assert raw['status']=='PASS' and raw['retirement']==dict(checked=13,alive=[]) and raw['exit']==dict(code=0,signal=None)
assert raw['webglContext']['desynchronized'] is False and raw['webglContext']['preserveDrawingBuffer'] is True
assert raw['finalRuntime']['status']=='paused' and 'hostScheduleOverload' not in raw['finalRuntime']
parts=[]
for name in ['input-latency-analysis','input-tail-stage-analysis','input-gpu-timing-analysis','whole-frame-gpu-analysis']:
 a=read(bind(p.parent/(name+'.json')));verify(a['hashes']);parts.append(a)
latency,stages,animation,whole=parts
assert latency['status']=='COLLECTION_VALIDATED' and latency['budget']=='FAIL' and len(latency['negativeControls'])==5
assert abs(latency['upperBoundMs']['p95']-121.3233)<.001
assert stages['status']=='ALL120_STAGES_VALIDATED' and len(stages['negativeControls'])==3 and len(animation['negativeControls'])==10
a=animation['animation'];assert a['queries']['created']==a['queries']['deleted']==a['measured']==162 and a['queries']['live']==0 and not a['pending'] and not a['measuredWithoutCompletedFence']
assert whole['status']=='FULL_SUBMISSION_GPU_AND_MAIN_FENCE_PAIRED_NOT_QUALIFIED' and len(whole['negativeControls'])==12
assert whole['measured']==647 and whole['holds']==38 and len(whole['pairedFrames'])==608 and len(whole['measuredWithoutCompletedFence'])==1 and whole['pendingQueries']==0
assert whole['measuredWithoutCompletedFence'][0]['frame']==647 and whole['measuredWithoutCompletedFence'][0]['fence']==772
# An already-created transaction may have captured the disabled observer at trace start.
initial_unobserved=[];in_draw=False;query_present=False
for event in raw['presentationInputTrace']['rows']:
 if event[0]==5:in_draw=True;query_present=False
 elif event[0]==22:
  assert in_draw;query_present=True
 elif event[0]==6:
  assert in_draw
  if event[4]==0 and not query_present:initial_unobserved.append(event)
  in_draw=False
first_query=next(e for e in raw['presentationInputTrace']['rows'] if e[0]==20)
assert len(initial_unobserved)==1 and initial_unobserved[0][1]<first_query[1] and initial_unobserved[0][3]==614

groups=[]
for name,rows in [('observed-through16.7ms',[r for r in whole['pairedFrames'] if r['firstObservedReadyMs']<=16.7]),('observed-over16.7ms',[r for r in whole['pairedFrames'] if r['firstObservedReadyMs']>16.7])]:
 groups.append(dict(name=name,frames=len(rows),summary={k:stats([r[k] for r in rows if r[k] is not None]) for k in ['gpuMs','driverBracketWallMs','firstObservedReadyMs','lastPendingToReadyGapMs']}))
assert groups[1]['frames']==4 and groups[1]['summary']['gpuMs']['maximum']<3.28
previous=bind(base/'raf-visibility-progress-q9ter9yz/result.json');verify(read(previous)['hashes'])
for folder in base.glob('whole-frame-gpu-build-adapter-*'):
 for file in folder.iterdir():
  if file.is_file():bind(file)
for file in base.glob('whole-frame-gpu*.log'):
 if file.name!='whole-frame-gpu-record.log':bind(file)
for name in ['prepare-whole-frame-gpu-timing.mjs','analyze-whole-frame-gpu-timing.py','record-whole-frame-gpu-timing.py']:bind(root/'scripts/engine-product'/name)
out=pathlib.Path(tempfile.mkdtemp(prefix='whole-frame-gpu-progress-',dir=base))
record=dict(identity='n08-whole-frame-gpu-progress/1',status='FULL_SUBMISSION_GPU_INTERVAL_PAIRED_PRODUCTION_UNCHANGED_INPUT_FAIL',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),previous=str(previous),contract=str(contract),production=spec['sources'],gates=gates,raw=str(p),input=latency['upperBoundMs'],stages=stages['stages'],whole=whole,initialUnobservedDraws=initial_unobserved,observedReadinessGroups=groups,animation={k:v for k,v in a.items() if k!='pairs'},
 findings=['Only generated diagnostic builds relocate optional main query to after draw-ready before default clear and after selected2d/linear composite. Full shadow/main/overlay/composite submission is included, deformation and browser compositor/scanout excluded. Ordinary production files remain SHA-identical; no polling/budget/quality/validation changes.',
 'Existing real GPU observer gate exercises14 assertion groups including ownership,failed commit,actual16pending and4096sample capacity,invalid/disjoint/device-failure injections and full query retirement. This is not actual device recovery qualification.',
 'All120 input/pixel/ledger/audio and13processretirement pass;13413scalar events have zerooverflow under original16384capacity. Diagnostic inputP95121.3233msFAIL.162animation queries measured/paired/deleted.647full-pass queries measured/deleted:608complete main-fence pairs,38zero-submission holds,one measured terminalframe647/fence772 still uncompleted in host trace. One initial successful Tick614 draw has no query present, preceding the first timer event; it is explicitly unmeasured. No missing boundary fabricated.',
 '608paired full submission GPU median2.91072/P955.506048ms; host driver-bracket median3.7/P954.5ms; main fence first observed readiness median7.3/P9512.0ms. Different clocks and intervals cannot be subtracted. Query includes stream gaps, so no claim pure shader time or queue wait.',
 'Only4paired frames first observed ready after16.7ms, with GPU maximum3.272704ms. One first poll occurs23.5ms after fence creation; others last-pending-to-ready14.4/15.6/17.4ms. These tiny conditional groups motivate request/enqueue/callback attribution, not inference hardware was ready earlier. Earlier22.8msP95 was not reproduced in this query-instrumented window.',
 '12new corruption controls reject wrong scope/lifetime/identity/metadata or missing begin/end/present. Main fence association requires the same successful draw callback after query present, and excludes actual animation-fence IDs. Holds remain separate.',
 'Initial adapter failure came from CRLF source versus LF anchor before build. Exact failed wrapper,generated source and log preserved; corrected anchor only, no test assertion relaxed.'],
 next='Measure when ordinary main-frame work is actually requested/enqueued/fired, alongside existing frame-content and fence events. First separate no-new-content idle from delayed preparation/RAF callbacks during an input-dependent frame. Use bounded opt-in task records without adding callbacks or GPU polls. Do not infer that more polls or reduced graphics quality will improve input.',
 limitations=['AllthreeN08-02acceptanceNOT_RUN; sustained60Hz/fullframe16.7ms/ordinaryinput100ms qualification incomplete.','Normal no-flicker composition and all prior failures/terminal boundaries preserved;N06listening/N08-01privilegedheap deferrals unchanged.'],hashes=hashes)
result=out/'result.json';result.write_bytes((json.dumps(record,ensure_ascii=False,indent=2)+'\n').encode())
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance']) and not any('whole-frame-gpu-progress-' in e for e in task['evidence'])
shutil.copyfile(plan_path,out/'ENGINE-PLAN.before.json');task['evidence'].append(result.relative_to(root).as_posix())
task['implementation']['completed'].append('完成普通输入完整提交GPU区间诊断：仅独立构建将可选主查询覆盖屏障后的清屏/阴影/主3D/2D叠加/线性合成，生产4源SHA不变，无新增轮询。原真实查询14组所有权/失败/16pending/4096容量/回收通过；13413条标量零溢出，12新身份/范围/生命周期负控通过。647查询全测量回收，608主栅栏配对、38空提交、末frame647/fence772未完成单列；162动画查询全测量配对回收，120输入/像素/账本/音频/13进程退休通过。完整GPU中位2.91072/P95 5.506048ms，宿主提交P95 4.5ms，首次观察ready P95 12ms，诊断输入121.3233msFAIL，不能跨区间相减或当作普通资格。仅4帧观察超过16.7ms且GPU≤3.272704ms，其中一次首次轮询在23.5ms；后续应区分新帧需求空闲与回调排队延迟。首CRLF适配失败及修正完整保留，不推进验收。')
task['implementation']['remaining'][0]='继续解决普通输入超100ms，生产保持lv5tJF阴影准备版本。完整提交GPU诊断608配对帧P95 5.506048ms、主栅栏首次观察ready12ms，仍未解释同版本此前22.8ms波动；额外查询不作为资格。下一步绑定普通frame需求/RAF与prepare排队和实际回调时间，结合既有内容事件和主fence，先区分没有新内容的空闲与输入相关的调度延迟。只加有界可选观察，不新增回调或轮询；保留正常合成/READ/完整校验/2预检查、所有失败/末栅栏边界及N06/N08-01暂缓。'
plan_path.write_bytes((json.dumps(plan,ensure_ascii=False,indent=2)+'\n').encode());print(json.dumps(dict(result=str(result),files=len(hashes),gates=len(gates))))
