"""Bind cache-wait CPU attribution and rejected cycle-bookkeeping experiment."""
import datetime,hashlib,json,pathlib,re,statistics,tempfile
root=pathlib.Path.cwd();base=root/'artifacts/engine-product/N08'
read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
sha=lambda p:hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
contracts=[root/'docs/development/contracts'/n for n in ['N08-CACHE-TASK-CPU.json','N08-PRIVATE-CYCLE-PATH.json']]
restoration_path=base/'private-cycle-path-rejected-o73jmitd/restoration.json';restoration=read(restoration_path)
snapshots=[dict(path=restoration['source'],snapshot=restoration['rejectedSnapshot'],sha256=restoration['rejectedSha256'])]
for c in contracts:snapshots.extend(read(c)['sources'])
snapshots+=read(base/'cache-task-analyzer-before-lint-d6norxw1/snapshots.json')
old=base/'cache-task-cpu-analyzer-before-timestamp-anomalies.mjs'
snapshots.append(dict(path=str(root/'scripts/engine-product/analyze-cache-task-cpu.mjs'),snapshot=str(old),sha256=sha(old)))
hashes={};substitutions=[]
def bind(p,expected=None):
 p=pathlib.Path(p).resolve();actual=sha(p)
 if expected and actual!=expected:
  row=next((r for r in snapshots if pathlib.Path(r['path']).resolve()==p and r['sha256']==expected and r.get('snapshot')),None)
  assert row,(str(p),expected,actual)
  substitutions.append(dict(source=str(p),snapshot=row['snapshot'],sha256=expected));p=pathlib.Path(row['snapshot']);actual=sha(p)
 assert expected is None or actual==expected
 hashes[str(p)]=actual;return p
seen=set();fixtureOnly=[]
def bound(p):
 p=bind(p);r=read(p)
 if p in seen:return r
 seen.add(p)
 for key in ['hashes','sourceHashes','artifactHashes','projectHashes']:
  for source,h in r.get(key,{}).items():
   actual=bind(source,h)
   if actual.name=='prepared.json':
    if actual.parent.name=='input-capture-page-prepared-dDLsW1':
     fixture=read(actual)
     for source,h in fixture['projectHashes'].items():bind(source,h)
     if str(actual) not in fixtureOnly:fixtureOnly.append(str(actual))
    else:bound(actual)
 return r
for p in contracts:
 c=bound(p)
 for row in c['sources']:bind(row['path'],row['sha256'])
bind(restoration_path);bind(restoration['rejectedSnapshot'],restoration['rejectedSha256']);assert sha(restoration['source'])==restoration['restoredSha256']
gates=[]
logs=['cache-task-cpu-capture.log','cache-task-ownership-census.log','private-cycle-path-check.log','private-cycle-path-delta-check.log','cache-task-restored-check.log']
for name in logs:
 for line in bind(base/name).read_text(encoding='utf8').splitlines():
  if not line.startswith('PASS '):continue
  m=re.match(r'PASS .*?: (\d+)/(\d+) .*?; (.*)$',line);assert m and m[1]==m[2]
  p=pathlib.Path(m[3])/'result.json';g=bound(p);assert g['status']=='PASS' and len(g['cases'])==int(m[1]) and all(c['status']=='PASS' for c in g['cases'])
  gates.append(dict(path=str(p),cases=[c['id'] for c in g['cases']]))
assert len(gates)==5 and sum(len(g['cases']) for g in gates)==24
folder=base/'input-capture-page-prepared-1ExaaM/capture-zA3lPe'
raw=read(bind(folder/'result.json'));assert raw['status']=='PASS' and len(raw['inputs'])==120 and raw['retirement']==dict(checked=13,alive=[])
assert raw['webglContext']['desynchronized'] is False and raw['webglContext']['preserveDrawingBuffer'] is True
native=bound(folder/'fence-callback-analysis.json');cpu=bound(folder/'cache-task-cpu-analysis.json');boundary=bound(folder/'input-publication-waits-analysis.json')
assert native['nativeTasks']==174 and len(native['excludedFences'])==5 and native['main']['totalMs']['samples']==95 and native['animation']['totalMs']['samples']==20
assert len(native['negativeControls'])==9 and len(cpu['negativeControls'])==4 and cpu['samples']==7509
assert len(boundary['negativeControls'])+len(boundary['originalNegativeControls'])==37
for p in boundary['hashes']:
 if p.endswith('analysis.json'):bound(p)
assert len(cpu['timestampAnomalies'])==82
runs=[]
for role,directory in [('replacement','private-collection-owner-check-dDKR4g'),('actual-delta','private-collection-owner-check-VAho3o')]:
 p=base/directory/'receiver-timing.json';r=read(bind(p));rows=r['rounds'][r['warmupRounds']:];original=statistics.median(x['originalMs'] for x in rows);candidate=statistics.median(x['candidateMs'] for x in rows)
 runs.append(dict(role=role,path=str(p),rounds=rows,originalMedianMs=original,candidateMedianMs=candidate,improvementPercent=100*(original-candidate)/original))
assert runs[1]['improvementPercent']<10
for sub in ['cache-task-analysis-f_16_e9b','cache-task-analysis-sc24bqyh','cache-task-analysis-1u9r4oyt','cache-task-analyzer-before-lint-d6norxw1']:
 for p in (base/sub).iterdir():
  if p.is_file():bind(p)
for p in snapshots:
 if p.get('snapshot'):bind(p['snapshot'],p['sha256'])
for name in ['capture-cache-task-cpu.mjs','analyze-cache-task-cpu.mjs','check-cache-task-ownership-census.mjs','check-private-cycle-path.mjs','check-private-cycle-path-delta.mjs']:bind(root/'scripts/engine-product'/name)
for pattern in ['cache-task-*.log','private-cycle-path*.log']:
 for p in base.glob(pattern):
  if 'record' not in p.name:bind(p)
bind(pathlib.Path(__file__))
record=dict(identity='n08-cache-task-cpu-progress/1',status='MAIN_THREAD_CALLS_ATTRIBUTED_CYCLE_PATH_TRIAL_REJECTED',qualification='NOT_RUN',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),previous='artifacts/engine-product/N08/fence-callback-progress-jkmj5hsa/result.json',gates=gates,
 diagnostic=dict(raw=str(folder/'result.json'),input=raw['inputSummary'],nativeAnalysis=str(folder/'fence-callback-analysis.json'),cpuAnalysis=str(folder/'cache-task-cpu-analysis.json'),boundaryAnalysis=str(folder/'input-publication-waits-analysis.json'),samples=cpu['samples'],nativeWindowMs=native['windowMs'],observedCacheWaitMs=cpu['observedCacheWaitMs'],sampledCacheWaitMs=cpu['sampledCacheWaitMs'],main=native['main'],animation=native['animation'],groupedSelf=cpu['groupedSelf'],excludedFences=native['excludedFences'],timestampAnomalyIntervals=len(cpu['timestampAnomalies']),unattributedProfileMs=cpu['unattributedProfileMs']),
 experiment=dict(retained=False,restoration=restoration,runs=runs,ordinaryCandidateCapture='NOT_RUN_PHASE_FILTER_FAILED',correctnessCases=13,restoredCases=5),
 findings=[
 'First16input native task/CPU capture preserves full120input/PNG/ledger/audio checks and13process retirement. DiagnosticP95108.9507ms FAIL100; profiler start overhead184.266ms and trace marks included, not ordinary performance qualification.',
 '95main fence intervals mean7.2126ms=cache-task wait4.7434+permission-to-poll1.5050+validation0.9642. Main cache wait overlaps observed renderer work4.6273ms. Temporal association excludes5ambiguous/boundary fences; no hardware completion IDs exposed.',
 'Cache-wait union558.188ms has548.573ms usable CPU sample weights. Source-mapped self totals: private consume69.324ms, port receive28.749ms, numeric admission19.712ms, membership9.121ms. Receive inclusive148.717ms and React root scheduling37.482ms overlap descendants and cannot be added to self totals.',
 '280.632ms program/native samples remain unresolved,26.804msGC,46.374msmark overhead. These are neither GPU duration nor identified structured-clone/driver duration.41negative timestamp deltas plus41overlap recovery intervals excluded whole;12.415ms whole-profile unattributed.',
 'Actual136Tick/137snapshot census identifies repeated16-number matrices,4-number colors,3-number vectors and transform/animation/material DTOs. Both sides retain complete value equality; censuscounts combine frozen baseline and current paths, not per-frame durations.',
 'Cycle bookkeeping trial preserves eager capture, all prototype/cycle/freeze/ownership checks and changes only transient WeakSet to active ancestor array. Replacement replay median1156.733to890.224ms was promising, but actual ordered delta stream79.3816to73.4491ms=7.47%, some rounds slower; fails predeclared10% screen. Production byte-restored; no ordinary candidate run or input improvement claimed.',
 'No production code retained from this turn. Synchronized preserved context,RAF-only drawing,two0/4mschecks,workloads and100ms/16.7msbudgets remain unchanged. No new human flicker acceptance claimed.',
 ],failedAttempts=[
 'Original native analyzer assumed8inputs; derivative explicitly changes to16. First native association failed atlastpoll boundary; second failed when multiplecachetasks preceded onepoll. Final explicitlyexcludes5fences withreasons, retains9negativecontrols; all earlier scripts/logs retained.',
 'First CPU analyzer rejected real negative timestampdeltas. Current excludes each negative/recovery interval instead of sorting/reassigning;4negativecontrols retained. Initial/finalsources and originaloutput retained.',
 'First recorder recursively treated the fixture-only old prepared descriptor as an active renderer build and correctly rejected its historical animation-math hash. Final verifies only its projectHashes, records that restricted reuse explicitly; current CPU prepared build still verifies all sources.',
 'Initial tool lint foundunused raw binding; final checks raw status/profilepath/samplecount and groups source selfweights. Final targetedlint passes; originalfailure retained.',
 'Exploratory Windows rg wildcard paths and Python defaultGBK reads failed; no resulting data accepted. Correct directory/glob filters andexplicitUTF8 used by finalrecord.',
 ],next=[
 'Input100ms andfullframe16.7ms remain open. Investigate program/native receive work with bound deserialization/GC/browser task evidence before another optimization; do not assign unknownCPU samples to hardware.',
 'Do not retry cycle-path, generic port-field reuse, collection-owner or poll-delay shortcuts without distinct cause and ordinary-entry benefit. Preserve current nonflicker path.',
 'N08-02IMPLEMENTING/allacceptanceNOT_RUN. Existing listening andprivilegedheap deferrals remain; no install/publication.',
 ],fixtureOnlyPrepared=fixtureOnly,fixtureScope='Old prepared descriptor used only to copy hash-checked fixture content in headless differential; its historical renderer hashes are not current-build evidence. Actual modules built and bound by each fresh gate.',sourceSubstitutions=substitutions,hashes=hashes)
out=pathlib.Path(tempfile.mkdtemp(prefix='cache-task-cpu-progress-',dir=base))/'result.json';out.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
p=root/'docs/development/ENGINE-PLAN.json';plan=read(p);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02');assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance']);task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('缓存任务受阻区间完成源码映射CPU采样：前16输入7509样本，完整120输入/13进程回收通过，诊断P95108.9507ms FAIL。95主画面fence平均7.2126ms，其中缓存等待4.7434ms、主线程任务重合4.6273ms。有效缓存等待样本548.573ms中，私有递归冻结自耗时69.324ms、端口接收28.749ms、数值准入19.712ms；原生program280.632ms仍未归因，不冒充驱动时间。41倒退样本及41恢复区间、5个歧义fence明确排除，50项分析负控通过。136真实Tick差分定位重复矩阵/变换等对象处理；环检测路径实验13项正确性检查通过，但真实增量137发布接收中位79.3816→73.4491ms仅7.47%，未达预设10%筛选，已逐字节撤回，恢复5项通过；不主张输入收益。保持无闪烁同步RAF设置，保留失败与完整证据。')
task['implementation']['remaining'][0]='继续解决输入100ms/完整帧16.7ms预算，保持当前无闪烁同步RAF路径。缓存任务阻塞已归因到发布接收/递归冻结/数值准入等具体JS调用；仍有280.632ms缓存等待采样仅标为program原生执行，下一步用浏览器反序列化/GC/原生任务证据区分，不能直接算作GPU或驱动耗时。环检测路径改动真实增量接收仅7.47%且部分轮次变慢，已撤回；不重复已否决的字段/数组归属/轮询快捷路径。诊断采样108.9507ms FAIL且含Profiler开销，不当作普通性能验收；持续负载/DPI/其他剖面及既有听音/管理员堆采样暂缓仍保留。'
p.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8');print(json.dumps(dict(result=str(out),gates=len(gates),cases=sum(len(g['cases']) for g in gates),bindings=len(hashes),improvementPercent=runs[1]['improvementPercent'])))
