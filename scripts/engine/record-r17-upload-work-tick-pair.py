"""Register fixed-work measurements, retaining wall-paced perturbation evidence."""
import copy,hashlib,json,sys,tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2];BASE=ROOT/'artifacts/engine-functional/r17-upload-work-tick-pair';CACHE={};bindings={}
def read(p):return json.loads(Path(p).read_text(encoding='utf8'))
def sha(p):
 p=Path(p).resolve();s=p.stat();key=(str(p),s.st_size,s.st_mtime_ns)
 if key not in CACHE:
  with p.open('rb') as f:CACHE[key]=hashlib.file_digest(f,'sha256').hexdigest()
 return CACHE[key]
def ref(p):
 p=Path(p).resolve();return {'path':p.relative_to(ROOT).as_posix(),'sha256':sha(p)}
def write(p,v):Path(p).write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
def verify(d,fields):
 for field in fields:
  for p,h in d.get(field,{}).items():assert sha(p)==h,p;bindings[str(Path(p).resolve())]=h
parent_path=ROOT/'artifacts/engine-functional/r17-upload-controller-mixed-pair/audit-fmnezk6w/audit.json';parent=read(parent_path)
assert sha(parent_path)=='df6e0df2bc17007969c801677eadc162aedb208f79a1e2a7982a05bbc4375095';verify(parent,['hashes','protected'])
contract_path=ROOT/'docs/testing/R17-UPLOAD-WORK-TICK-PAIR-v1.json';contract=read(contract_path);assert contract['identity']=='r17-upload-work-tick-pair/1'
presets=[]
for index,argument in enumerate(sys.argv[1:]):
 path=Path(argument);v=read(path);assert v['identity']=='r17-upload-work-tick-pair-verification/1' and v['status']=='PASS';verify(v,['hashes'])
 prior=parent['presets'][index];assert v['preset']==prior['declaredWorkload']
 for key in ['profile','matrix','verifier']:assert sha(ROOT/v[key]['path'])==v[key]['sha256']
 assert v['profile']==prior['profile'] and (ROOT/v['profile']['path']).resolve()==(ROOT/contract['profiles'][index]).resolve()
 observations=[];raw=(ROOT/v['matrix']['path']).parent
 for group in v['groups']:
  directory=raw/f"{group['repetition']}-{group['mode']}";row=read(directory/'result.json');traces=read(directory/'trace.json');left,right=row['workBoundaries'][8],row['workBoundaries'][-1]
  commits=[t for t in traces if t['stage']=='inputs-committed' and 128<t['tick']<=728]
  assert [t['tick'] for t in commits]==list(range(129,729)) and all(not t['details']['sequences'] for t in commits)
  presentations=[t for t in traces if t['stage']=='present-submitted' and left['receivedNs']<t['receivedNs']<=right['receivedNs']];assert presentations
  work_delta={k:presentations[-1]['details']['controller']['work'][k]-presentations[0]['details']['controller']['work'][k] for k in ['paletteUpdates','weightUpdates','partDeformations','nativePacks','publications','holds']}
  previous=next(g for g in prior['observations'] if g['repetition']==group['repetition'] and g['mode']==group['mode'])['progression']
  observations.append({'repetition':group['repetition'],'mode':group['mode'],'fixedWork':{'tickRange':[128,728],'committedIntervals':600,'acceptedInputSequences':0,'presentations':len(presentations),'distinctPresentedTicks':len({t['tick'] for t in presentations}),'repeatedPresentations':len(presentations)-len({t['tick'] for t in presentations}),'observedControllerWorkDelta':work_delta,'controllerWorkDeltaScope':'Between first and last included presentation, not atomic at simulation boundaries.'},'earlierWallPaced':previous,'boundary128':left,'boundary728':right})
 presets.append({'id':v['preset']['id'],'verification':ref(path),'profile':v['profile'],'matrix':v['matrix'],'declaredWorkload':v['preset'],'groups':v['groups'],'comparisons':v['comparisons'],'observations':observations,'counts':v['counts']})
assert len(presets)==2
anchors={'crates/player/src/main.rs':['probe.emit("present-submitted", self.tick, details);','if let scheduling_probe::ProbeEvent::ControllerUploads(request) = event','window.request_redraw();','poll_native_window(interval)','Duration::from_micros(16_667)'],'crates/player/src/native_schedule.rs':['*frontier += interval;']}
for name,needles in anchors.items():assert all(n in (ROOT/name).read_text(encoding='utf8') for n in needles);bindings[str(ROOT/name)]=sha(ROOT/name)
docs=[ROOT/'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json',ROOT/'docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json',ROOT/'docs/ENGINE-FRAMEWORK-WORKFLOW.md'];status,assembly=map(read,docs[:2]);old_status,old_assembly=copy.deepcopy(status),copy.deepcopy(assembly)
assert 'currentPlayerUploadWorkTickPair' not in status and len(assembly['cases'])==24 and all(c['mappingStatus']=='STATIC_MAPPING_NOT_RUN' for c in assembly['cases'])
out=Path(tempfile.mkdtemp(prefix='audit-',dir=BASE))
for p in docs:(out/('before-'+p.name)).write_bytes(p.read_bytes())
limits=[
 'Twelve unchanged ordinary SDK10 controller/mixed windows measure the exact authoritative range128to728,600intervals per process,7200total. Common predeclared109CPU boundaries per process,8warm intervals80to128,100measured groups of6Ticks,600total measured upload requests. All600committedTick transitions per cell are contiguous with zero accepted input sequences. Source/seed/package equality plus Tick alignment does not establish full component/physics/solver state equivalence.',
 'Readiness completed before the fixed80Tick entry. No shifted start, adaptive warmup, dropped time debt, forced stepping, source change or favorable retry. Every measured upload reply completed before the fixed728CPU boundary. Original resource/controller/DPI/source/native checks remain. Collection PASS is not steady-state, performance or capacity qualification.',
 'CPU is externally read immediately after receipt of predeclared commit trace messages; before/after query times and receipt delays are preserved. It is not an atomic process CPU snapshot at native commit and cannot bound all concurrent worker/render/driver activity. GetProcessTimes quantization remains. Deltas compare separate processes and are not pure causal cost.',
 'Tick-paced requests change phase relative to rendering and wall frequency. They often coincide with existing native redraw work; original100ms wall-paced requests can produce repeated presentations of an already committed Tick. Both raw epochs and presentation/work deltas remain. This is a scoped phase comparison, not a product optimization, proof of exact causation, or permission to dismiss the observed wall-paced throughput loss.',
 'CPU and elapsed differences may change sign. Report all three pairs and20latencies per operation/repetition separately without an invented overhead tolerance or pooled100sample qualification. Matching committed Tick count does not force identical numbers of presentations, controller GPU submissions or external CPU boundary overlap.',
 'Common decode/window observers, debug binary,96DPI1280x720 and this machine remain the scope. Single controller pre-warm GPU and renderer endpoint GPU observations do not supply complete frame timing. Human/MCP/GUI behavior, full-state parity, physical memory and comprehensive performance/capacity remain pending. R16 memory/P65-02/R18 and second physical audio DEFERRED_NOT_RUN remain; formal33/48,48tasks192cases and dependencies unchanged.'
]
counts={k:sum(p['counts'][k] for p in presets) for k in presets[0]['counts']};counts['presets']=2
audit={'identity':'r17-upload-work-tick-pair-audit/1','status':'SCOPED_FIXED_WORK_DIAGNOSTIC_COLLECTED_PHASE_DEPENDENCE_RETAINED','functionalCollection':'PASS','workloadCapacity':'ALIGNED_COMMITTED_TICK_RANGE_NOT_STATE_EQUIVALENCE','performanceQualification':'NOT_RUN','diagnostic':'MEASURED','parent':ref(parent_path),'contract':ref(contract_path),'presets':presets,'counts':counts,'sourceSchedulingReview':{'status':'STATIC_MAPPING_NOT_RUN','anchors':anchors},'hashes':bindings,'protected':parent['protected'],'recorder':ref(__file__),'limitations':limits,'qualification':'NOT_RUN','formalAdmission':False}
write(out/'audit.json',audit);entry={'status':audit['status'],'audit':ref(out/'audit.json'),'remaining':limits,'qualification':'NOT_RUN','formalAdmission':False}
status['currentPlayerUploadWorkTickPair']=entry;assembly['references']['playerUploadWorkTickPair']=entry
note='新增固定权威工作区间诊断：控制器/混合12进程均测Tick128→728，合计7200连续提交区间和600测量请求，12正常关闭；Tick80前完成就绪，固定8个热身区间不动态延长。外部CPU边界查询时宽和收包延迟单列，不能当原子提交时刻CPU或完整状态等价。Tick同步请求改变了与重绘的相位，重复呈现减少；旧100ms轮询的吞吐影响仍保留，不能借新样本宣布产品优化或性能通过。正式33/48不变。'
assembly['remainingWork']['system-resource-cost-attribution']+=' '+note
for c in assembly['cases']:
 if c['id'] in ['P88-02-C1','P88-02-C3','P88-02-C4']:c['reconciliation']+=' '+note
status['next']='结合固定Tick与100ms轮询两种原始轨迹，核对真实宿主/MCP/GUI读取触发相位、重复呈现和成本，保留异步边界与状态等价限制；按实际产品交付路径推进观察开销、完整帧和性能容量资格，不能用Tick同步诊断替代周期读取行为；保留R16依赖、第二真实音频暂缓、48任务192案例和正式33/48。'
write(docs[1],assembly);status['currentOriginalCaseAssembly']['sha256']=sha(docs[1]);write(docs[0],status)
heading,newline,rest=docs[2].read_text(encoding='utf8').partition('\n');docs[2].write_text(heading+newline+'\n2026-10-14 R17固定Tick观察成本：'+note+' 见[固定工作区间诊断](../'+(out/'audit.json').relative_to(ROOT).as_posix()+')。\n'+rest,encoding='utf8')
actual,mapped=map(read,docs[:2]);actual.pop('currentPlayerUploadWorkTickPair')
for k in ['next','currentOriginalCaseAssembly']:actual[k]=old_status[k]
assert actual==old_status
mapped['references'].pop('playerUploadWorkTickPair');mapped['remainingWork']=old_assembly['remainingWork']
for c,old in zip(mapped['cases'],old_assembly['cases'],strict=True):
 if c['id'] in ['P88-02-C1','P88-02-C3','P88-02-C4']:assert c['reconciliation']==old['reconciliation']+' '+note;c['reconciliation']=old['reconciliation']
assert mapped==old_assembly
for p,h in parent['protected'].items():assert sha(p)==h
write(out/'registration.json',{'audit':entry['audit'],'docs':{str(p):sha(p) for p in docs},'protected':parent['protected'],'formalAdmission':False})
print(json.dumps({'audit':entry['audit'],'counts':counts}))
