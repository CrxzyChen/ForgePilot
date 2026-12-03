"""Recompute diagnostics, preserve rejected methods and keep qualification open."""
import copy,hashlib,json,math,sys,tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2];BASE=ROOT/'artifacts/engine-functional';WORK=BASE/'r17-player-upload-observer-pair';CACHE={}
def read(p):return json.loads(Path(p).read_text(encoding='utf8'))
def sha(p):
 p=Path(p).resolve();s=p.stat();key=(str(p),s.st_size,s.st_mtime_ns)
 if key not in CACHE:
  with p.open('rb') as f:CACHE[key]=hashlib.file_digest(f,'sha256').hexdigest()
 return CACHE[key]
def ref(p):
 p=Path(p).resolve();return {'path':p.relative_to(ROOT).as_posix(),'sha256':sha(p)}
def write(p,v):Path(p).write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
def stats(v):
 s=sorted(v);return {'n':len(s),'p50':s[math.ceil(len(s)*.5)-1],'p95':s[math.ceil(len(s)*.95)-1],'max':s[-1]}
bindings={}
def verify(d,fields):
 for field in fields:
  for p,h in d.get(field,{}).items():assert sha(p)==h,p;bindings[str(Path(p).resolve())]=h
matrix_path=WORK/'matrix-uzz7cwom/result.json';matrix=read(matrix_path);assert matrix['status']=='PASS' and not matrix['changedInputs'];verify(matrix,['hashes','artifacts'])
profile_path=ROOT/'docs/testing/R17-PLAYER-UPLOAD-OBSERVER-PAIR-v2.json';profile=read(profile_path)
rows=[];groups=[]
for repetition,order in enumerate(profile['orders'],1):
 for mode in order:
  path=matrix_path.parent/f'{repetition}-{mode}'/'result.json';row=read(path)
  assert row['status']=='PASS' and not row.get('error') and row['exitCode']==0 and not row['readerErrors'] and not row['forcedCleanup']
  assert len(row['slots'])==108 and [s['slot'] for s in row['slots']]==list(range(108))
  assert row['physicalDimensions']==[1280,720] and '--profile-frames' not in row['args']
  assert '--observe-player-resource-decode' in row['args'] and '--native-window-input-trace' in row['args']
  assert row['close']['reply']['status']=='CLOSED' and row['close']['reply']['data']['teardownComplete']
  assert row['endpointGpu']['reply']['status']=='GPU_OBSERVED'
  assert row['completeFrameTiming']==row['completeGpuFrameTiming']=='NOT_RUN'
  for slot in row['slots']:
   assert slot['phase']==('warm' if slot['slot']<8 else 'measured') and slot['playerCpuMs']>=0
   if mode=='off':assert slot['request'] is None
   else:
    r=slot['request'];assert r['request']['operation']['op']==profile['operations'][slot['slot']%5]
    assert r['receivedNs']>=r['startedNs'] and r['replyBytes']<=540672
    data=r['reply']['data'];assert len(data['events'])<=256 and len(json.dumps(data).encode())<=524288
    assert data['complete']==(data['droppedEvents']==0)
  measured=row['slots'][8:];assert len(measured)==100
  assert stats([s['playerCpuMs'] for s in measured])==row['summary']['slotCpuMs']
  assert stats([s['intervalMs'] for s in measured])==row['summary']['slotElapsedMs']
  assert stats([s['latenessMs'] for s in measured])==row['summary']['latenessMs']
  assert sum(s['playerCpuMs'] for s in measured)==row['summary']['measuredCpuMs']
  assert sum(s['intervalMs'] for s in measured)==row['summary']['measuredElapsedMs']
  if mode=='uploads':
   for op in profile['operations']:
    values=[s['request']['latencyMs'] for s in measured if s['request']['request']['operation']['op']==op]
    assert len(values)==20 and stats(values)==row['summary']['requestLatency'][op]
  traces=read(path.parent/'trace.json');assert not any(t['stage']=='trace-truncated' for t in traces)
  wire=read(path.parent/'wire.json');uploads=[r for r in wire if r['value'].get('status','').endswith('UPLOADS_OBSERVED')]
  assert len(uploads)==(108 if mode=='uploads' else 0)
  groups.append({'repetition':repetition,'mode':mode,'summary':row['summary'],'measuredSlotsLaterThan1ms':[{'slot':s['slot'],'latenessMs':s['latenessMs']} for s in measured if s['latenessMs']>1],'closeMs':row['close']['latencyMs'],'observerProcessCpuMs':row['observerCpuMs']})
  rows.append(row)
assert len(rows)==6
comparisons=[]
for rep in range(1,4):
 pair={r['mode']:r['summary'] for r in rows if r['repetition']==rep};off=pair['off'];on=pair['uploads']
 comparisons.append({'repetition':rep,'playerCpuDifferenceMs':on['measuredCpuMs']-off['measuredCpuMs'],'cpuPerElapsedRatioDifference':on['measuredCpuMs']/on['measuredElapsedMs']-off['measuredCpuMs']/off['measuredElapsedMs'],'meaning':'INDEPENDENT_PROCESS_DIFFERENCE_NOT_PURE_UPLOAD_CAUSAL_COST'})
assert comparisons==matrix['comparisons']
failure_refs=[]
for name in ['matrix-1fnbykyl','matrix-5j0r3sm4']:
 p=WORK/name/'result.json';failed=read(p);assert failed['status']=='FAIL' and len(failed['cells'])==1
 row=read(p.parent/'1-off/result.json');assert row['exitCode']==1 and not row['slots'] and not row['forcedCleanup']
 assert (p.parent/'1-off/stderr.jsonl').read_text(encoding='utf8').strip()=='[player] PLAYER_CONTROL_SELECTION'
 source=p.parent/'failed-actor.py';key=str(ROOT/'scripts/engine/measure-r17-player-upload-observer-pair.py');assert sha(source)==failed['hashes'][key]
 for q,h in failed['artifacts'].items():assert sha(q)==h
 failure_refs.append({'report':ref(p),'source':ref(source)})
parent_path=BASE/'r17-animation-static-delivery/delivery-audit-zrg9as0r/audit.json';parent=read(parent_path)
assert sha(parent_path)=='19646da84947621c90bc224b0ad2c725b1e0d47dd4d08dda8a7c5d67360ce994';verify(parent,['hashes','protected'])
# Source review establishes routing scope, not dynamic coverage or case acceptance.
anchors={
 'studio/compiler/native-project-loader.ts':['&& !rendering)','NATIVE_RENDER_SELECTION_INVALID'],
 'studio/compiler/native-player-package.ts':["r16(definition) ? 'native-player/15'", "definition.rendering ? 'native-player/11'"],
 'crates/player/src/native_point_lights.rs':['"native-player/11"|"native-player/13"|"native-player/15"'],
 'crates/player/src/native_animation_projection.rs':['if self.selected_residency {"1.9.0"} else {"1.8.0"}'],
 'crates/player/src/animation_draw.rs':['if selected {','encode_selected_observed'],
 'crates/player/src/native_controller_gpu.rs':['pub(crate) fn probe('],
 'crates/player/src/player_control_stdio.rs':['gpu_selected(arguments) && arguments.iter().any(|a| a == "--profile-frames")']}
for p,needles in anchors.items():
 s=(ROOT/p).read_text(encoding='utf8');assert all(n in s for n in needles),p;bindings[str(ROOT/p)]=sha(ROOT/p)
docs=[ROOT/'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json',ROOT/'docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json',ROOT/'docs/ENGINE-FRAMEWORK-WORKFLOW.md'];status,assembly=map(read,docs[:2]);before_status,before_assembly=copy.deepcopy(status),copy.deepcopy(assembly)
assert 'currentPlayerUploadObserverPair' not in status and len(assembly['cases'])==24 and all(c['mappingStatus']=='STATIC_MAPPING_NOT_RUN' for c in assembly['cases'])
out=Path(tempfile.mkdtemp(prefix='analysis-',dir=WORK))
for p in docs:(out/('before-'+p.name)).write_bytes(p.read_bytes())
limits=[
 'Diagnostic baseline only:6 independent ordinary SDK10 full-animation windows on the same debug Player,3 fixed off/uploads pairs,8warm+100measured100ms slots per process.600measured slots and300measured upload requests;20 requests per category per repetition, never pooled as100sample latency qualification. All raw samples retained,6normal closes and6endpoint GPU observations; no unsolicited upload replies in off mode.',
 'The default comparator disables upload reads but keeps required resource-decode observation and ordinary window trace. It is not an uninstrumented release Player. v1 proposed common complete-frame profiler conflicts with existing control admission and produced2zero-sample startup failures; original actors retained. v2 uses the supported endpoint, does not relax admission, and keeps complete CPU/GPU frame timing NOT_RUN. One post-measurement GPU sample per cell cannot close that gap.',
 'GetProcessTimes combines simulation, rendering, driver and other Player threads and has visible15.625ms quantization in this run. Independent-process CPU differences are671.875/156.25/390.625ms; normalized CPU/elapsed ratio differences0.10290/0.02900/0.05242, not isolated causal upload costs or total-machine CPU percentages. No numerical equivalence/performance tolerance was invented.',
 'Measured startup carry-over remains: uploads cells retain4/1/1 late measured slots above1ms, maximum267.8208/55.4718/58.4801ms. Fixed warmup started at ATTACHED before resource/render readiness; off/on measured spans differ. This epoch is not steady-state hot qualification. Next freeze readiness-based cold/hot separation, retain this failed method assumption and all raw results; do not extend warmup retrospectively or cherry-pick samples.',
 'Physical presentation extent1280x720 and preactor CPU/GPU driver/OS/power/Node versions recorded. Logical size/DPI and Python interpreter binary identity were not frozen in the preactor metadata; Python identity recorded at analysis only. These omissions further limit performance-profile qualification. No child-tree memory, physical input latency, all-frame GPU coverage or per-resource causal allocation result is claimed.',
 'CurrentSDK10 rendering selection routes ordinary skeletal animation to1.9; remaining historical node1.5-1.7/nonselected1.8 paths and standalone controller probes are not automatically currentSDK gaps merely because they exist. This is source routing review STATIC_MAPPING_NOT_RUN, not exhaustive dynamic upload coverage. Constructor/default uploads and GPU-generated allocation/copy/readback remain outside manual upload event scope.',
 'Remaining2d/mixed/controller/texture-heavy profiles, ordinary human/MCP/GUI observation costs, full performance/capacity, R16 memory/P65-02 and R18 closure remain. Second physical audio DEFERRED_NOT_RUN; formal33/48,48tasks192cases and R17 dependency unchanged.'
]
audit={'identity':'r17-player-upload-observer-pair-analysis/2','status':'SCOPED_DIAGNOSTIC_BASELINE_COLLECTED_HOT_METHOD_REVIEW_REQUIRED','functionalCollection':'PASS','workloadCapacity':'NOT_QUALIFIED','performanceQualification':'NOT_RUN','diagnostic':'MEASURED_WITH_STARTUP_AND_METADATA_LIMITATIONS','parent':ref(parent_path),'profile':ref(profile_path),'matrix':ref(matrix_path),'priorFailures':failure_refs,'groups':groups,'comparisons':comparisons,'sourceRoutingReview':{'status':'STATIC_MAPPING_NOT_RUN','anchors':anchors},'pythonIdentityAtAnalysisOnly':{'version':sys.version,'executable':sys.executable,'sha256':sha(sys.executable)},'counts':{'cells':6,'measuredSlots':600,'warmSlots':48,'measuredRequests':300,'normalCloses':6,'endpointGpuObservations':6,'requestCategories':5,'samplesPerCategoryPerRepetition':20},'hashes':bindings,'protected':parent['protected'],'recorder':ref(Path(__file__)),'limitations':limits,'qualification':'NOT_RUN','formalAdmission':False}
write(out/'audit.json',audit);entry={'status':audit['status'],'audit':ref(out/'audit.json'),'remaining':limits,'qualification':'NOT_RUN','formalAdmission':False}
status['currentPlayerUploadObserverPair']=entry;assembly['references']['playerUploadObserverPair']=entry
note='上传观察开销完成首个受限诊断基线：同一SDK10完整动画负载3组开关配对、6进程，保留600测量时段、300次五类请求和6次正常关闭。记录CPU差值与请求分布，但8时段热身从ATTACHED起算导致启动积压进入测量，逻辑尺寸/DPI及Python前置身份未冻结，不能当热路径或整帧性能资格；两个分析器/控制通道组合准入失败保留，完整CPU/GPU帧计时仍NOT_RUN。下一步冻结就绪条件并分离冷/热阶段，正式33/48不变。'
assembly['remainingWork']['system-resource-cost-attribution']+=' '+note
for c in assembly['cases']:
 if c['id'] in ['P88-02-C1','P88-02-C3','P88-02-C4']:c['reconciliation']+=' '+note
status['next']='依据上传观察配对原始样本冻结明确的资源/呈现就绪条件，分离启动与固定热测量，补齐DPI与测量工具身份，再扩展其他预设及宿主/MCP/GUI开销和完整资格；保留R16依赖、第二真实音频暂缓、48任务192案例和正式33/48。'
write(docs[1],assembly);status['currentOriginalCaseAssembly']['sha256']=sha(docs[1]);write(docs[0],status)
heading,newline,rest=docs[2].read_text(encoding='utf8').partition('\n');docs[2].write_text(heading+newline+'\n2026-10-14 R17上传观察开销基线：'+note+' 见[诊断分析](../'+(out/'audit.json').relative_to(ROOT).as_posix()+')。\n'+rest,encoding='utf8')
actual,mapped=map(read,docs[:2]);actual.pop('currentPlayerUploadObserverPair')
for k in ['next','currentOriginalCaseAssembly']:actual[k]=before_status[k]
assert actual==before_status
mapped['references'].pop('playerUploadObserverPair');mapped['remainingWork']=before_assembly['remainingWork']
for c,old in zip(mapped['cases'],before_assembly['cases'],strict=True):
 if c['id'] in ['P88-02-C1','P88-02-C3','P88-02-C4']:assert c['reconciliation']==old['reconciliation']+' '+note;c['reconciliation']=old['reconciliation']
assert mapped==before_assembly
for p,h in parent['protected'].items():assert sha(p)==h
write(out/'registration.json',{'audit':entry['audit'],'docs':{str(p):sha(p) for p in docs},'protected':parent['protected'],'formalAdmission':False})
print(json.dumps({'audit':entry['audit'],'counts':audit['counts'],'comparisons':comparisons}))
