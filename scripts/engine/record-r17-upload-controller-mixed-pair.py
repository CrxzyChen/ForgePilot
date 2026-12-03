"""Reconcile controller/mixed measurements with original scope and workload limits."""
import copy,hashlib,json,sys,tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2];BASE=ROOT/'artifacts/engine-functional/r17-upload-controller-mixed-pair';CACHE={};bindings={}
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
parent_path=ROOT/'artifacts/engine-functional/r17-upload-2d-texture-pair/audit-2oxy4x37/audit.json';parent=read(parent_path)
assert sha(parent_path)=='7a1a865244ff89ad2246cbc8391c0317faa8bc6e10037ec61d76bca8aa167ed7';verify(parent,['hashes','protected'])
manifest_path=BASE/'fixtures-KAdULC/fixtures.json';manifest=read(manifest_path);assert sha(manifest['contract']['path'])==manifest['contract']['sha256']
contract=read(manifest['contract']['path']);assert contract['identity']=='r17-upload-controller-mixed-pair/1'
original=read(ROOT/contract['controllerFixture']);original_root=Path(original['root']);original_runtime=read(original_root/'scripts/runtime.json');original_scene=read(original_root/original_runtime['scene'])
presets=[]
for index,argument in enumerate(sys.argv[1:]):
 path=Path(argument);v=read(path);assert v['status']=='PASS';verify(v,['hashes'])
 assert sha(ROOT/v['verifier']['path'])==v['verifier']['sha256']
 spec=manifest['presets'][index];assert v['preset']['id']==spec['id']
 assert sha(spec['fixture'])==spec['fixtureSha256'] and sha(spec['profile'])==spec['profileSha256']
 fixture=read(spec['fixture']);profile=read(spec['profile']);assert v['preset']==contract['presets'][index]==fixture['preset']==profile['preset']
 root=Path(fixture['root']);runtime=read(root/'scripts/runtime.json');package=read(fixture['package']);scene=read(root/runtime['scene'])
 assert runtime['version']=='game-project/10' and runtime['ui']['version']=='native-ui-catalog/5' and package['sdkVersion']=='game-sdk/2'
 assert scene['objects'][:len(original_scene['objects'])]==original_scene['objects']
 assert (root/'scripts/render-animation.ts').read_bytes()==(original_root/'scripts/render-animation.ts').read_bytes()
 assert scene['space']==('mixed' if spec['id']=='mixed-controller-sprites' else '3d')
 assert len([o for o in scene['objects'] if o['id'].startswith('static:mesh-')])==512
 actors=[o for o in scene['objects'] if any(c['type']=='animation:controller' for c in o['components'])];assert len(actors)==32
 sprites=[o for o in scene['objects'] if any(c['type']=='render:sprite2d' for c in o['components'])];assert len(sprites)==v['preset']['sprites']
 native=package['runtime']['native'];catalog=native['controller']['catalog'];assert len(catalog['parts'])==4
 expected=fixture['expectedController'];assert len(expected['instances'])==len(set(expected['instances']))==32
 assert expected['sceneId']==scene['id'] and len(expected['resources']['parts'])==4
 for label in ['controller','base']:
  r=expected['resources'][label];assert sha(root/r['path'])==r['sha256']
 resources=read(root/runtime['resource_catalog'])['resources']
 for part in expected['resources']['parts']:
  r=next(r for r in resources if r['id']==part['resource']);assert sha(root/r['projectPath'])==part['sourceHash'] and sha(root/part['animationPath'])==part['animationHash']
 source=native['source_index']['entries'][0];assert source['sourceSha256']==sha(root/source['path']) and source['sceneId']==scene['id']
 assert sha(ROOT/v['matrix']['path'])==v['matrix']['sha256'] and sha(ROOT/v['profile']['path'])==v['profile']['sha256']
 observations=[]
 for group in v['groups']:
  d=group['readyResourceData'];assert d['complete'] and d['unattributedRecords']==0 and d['dynamicPayloadBytes']['controller']>0
  controller_parts=[r for r in d['records'] if r['kind']=='mesh-static-payload' and any(s['path'].endswith('.glb') for s in r['sources'])]
  assert len(controller_parts)==4 and all(r['payloadBytes']==0 for r in controller_parts)
  assert d['dynamicPayloadBytes']['spriteInstances']==(5120 if v['preset']['sprites'] else 0)
  assert d['staticAssetPayloadBytes']==(34944 if v['preset']['sprites'] else 2176)
  directory=(ROOT/v['matrix']['path']).parent/f"{group['repetition']}-{group['mode']}";row=read(directory/'result.json');traces=read(directory/'trace.json')
  all_commits=[t for t in traces if t['stage']=='inputs-committed'];assert all_commits and [t['tick'] for t in all_commits]==list(range(1,all_commits[-1]['tick']+1))
  start,end=row['slots'][7]['endedNs'],row['slots'][-1]['endedNs']
  commits=[t for t in all_commits if start<t['receivedNs']<=end];presented=[t for t in traces if t['stage']=='present-submitted' and start<t['receivedNs']<=end]
  assert len(commits)>1 and presented
  native_elapsed=(commits[-1]['atMicros']-commits[0]['atMicros'])/1000
  fixed_elapsed=(commits[-1]['tick']-commits[0]['tick'])*16.667
  progression={'status':'ACTUAL_COMMITTED_TICK_TRACE','measurementStartNs':start,'measurementEndNs':end,'commitCount':len(commits),'commitTickRange':[commits[0]['tick'],commits[-1]['tick']],'commitsContiguous':True,'presentations':len(presented),'distinctPresentedTicks':len({t['tick'] for t in presented}),'nativeCommitElapsedMs':native_elapsed,'fixedTickElapsedMs':fixed_elapsed,'nativeElapsedMinusFixedTickElapsedMs':native_elapsed-fixed_elapsed,'meaning':'Change in elapsed-minus-fixed-tick offset between first/last measured commit. Negative means catch-up; positive means falling behind. This is not absolute scheduler debt or a calibrated runtime clock origin.'}
  observations.append({'repetition':group['repetition'],'mode':group['mode'],'resourceData':d,'controllerReady':group['controllerReady']['reply']['data'],'observedTickAdvance':group['summary']['presentedTickRange'][1]-group['summary']['presentedTickRange'][0],'measurementElapsedMs':group['summary']['measuredElapsedMs'],'progression':progression})
 presets.append({'id':spec['id'],'verification':ref(path),'fixture':ref(spec['fixture']),'profile':ref(spec['profile']),'declaredWorkload':v['preset'],'counts':v['counts'],'groups':v['groups'],'comparisons':v['comparisons'],'observations':observations})
assert len(presets)==2
docs=[ROOT/'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json',ROOT/'docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json',ROOT/'docs/ENGINE-FRAMEWORK-WORKFLOW.md'];status,assembly=map(read,docs[:2]);old_status,old_assembly=copy.deepcopy(status),copy.deepcopy(assembly)
assert 'currentPlayerUploadControllerMixedPair' not in status and len(assembly['cases'])==24 and all(c['mappingStatus']=='STATIC_MAPPING_NOT_RUN' for c in assembly['cases'])
out=Path(tempfile.mkdtemp(prefix='audit-',dir=BASE))
for p in docs:(out/('before-'+p.name)).write_bytes(p.read_bytes())
limits=[
 'Twelve ordinary control14 windows on unchanged native debug Player: current game-project/10 (game-sdk/2) full controller512static/32actors/4parts/128skins and mixed with64sprites added.24 resource readiness snapshots and12 actual controller compute observations precede96warm/1200measured slots,600upload requests and12normal closes. Existing controller objects and script preserved byte-for-byte in private copies; mixed sources use disjoint semantic IDs. This does not establish maximum capacity or original case acceptance.',
 'Readiness requires complete resource path/hash records, advancing sourceTick/frame, stable simulation identity, positive controller aggregate and mixed sprite payload. A common pre-warm controller GPU request confirms actual admitted controller/base/four-part hashes and updated subset of known32instances, with two timestamped compute passes. It does not establish all128outputs warm, all actors updated, full frame timing or physical GPU-to-display completion.',
 'Controller part static records intentionally carry0bytes; resident buffers are counted in the controller ownership aggregate. Static asset payload2176bytes for controller and34944bytes with mixed atlas, plus5120sprite instance bytes in mixed. These logical renderer accounting groups exclude physical VRAM and driver allocations. No per-part ownership inference from zero static payload.',
 'Preserve every raw slot and late sample. Native inputs-committed traces independently establish contiguous authoritative commitments, distinct from presentation counts. Fixed wall windows contain different committed work; off can still catch up initial scheduling debt after resource readiness. Native elapsed minus fixed16.667ms Tick elapsed is a relative progression delta, not absolute debt. Resource readiness is not scheduling steady state. Negative CPU differences do not prove cheaper observation; independent-process CPU/elapsed differences cannot isolate causal upload cost. GetProcessTimes quantization and common observers remain;20samples per category/repetition are descriptive.',
 '96DPI, physical/logical1280x720, owned PID/creation and title checked before/after all cells; source/compiler/interpreter/native/hardware identities bound. Bounded upload truncation is recorded per category; empty windows are valid, dropped events are not complete coverage. One post-sampling renderer GPU reply per cell and one pre-warm controller compute reply do not supply all-frame CPU/GPU timing.',
 'The five declared ordinary native presets now have scoped measurements across separate epochs: animation, shared-atlas2D,64textures, controller and mixed. Human/MCP/GUI observation costs, full-frame timing, authoritative state parity, physical memory and comprehensive performance/capacity remain incomplete. R16 memory/P65-02/R18 closure and second physical audio DEFERRED_NOT_RUN remain; original48tasks192cases, R17 dependency and formal33/48 unchanged.'
]
counts={k:sum(p['counts'][k] for p in presets) for k in presets[0]['counts']};counts['presets']=2
audit={'identity':'r17-upload-controller-mixed-pair-audit/1','status':'SCOPED_CONTROLLER_MIXED_DIAGNOSTIC_COLLECTED','functionalCollection':'PASS','workloadCapacity':'DECLARED_WORKLOAD_OBSERVED_NOT_QUALIFIED','performanceQualification':'NOT_RUN','diagnostic':'MEASURED','parent':ref(parent_path),'contract':ref(manifest['contract']['path']),'fixtureManifest':ref(manifest_path),'presets':presets,'counts':counts,'hashes':bindings,'protected':parent['protected'],'recorder':ref(__file__),'limitations':limits,'qualification':'NOT_RUN','formalAdmission':False}
write(out/'audit.json',audit);entry={'status':audit['status'],'audit':ref(out/'audit.json'),'remaining':limits,'qualification':'NOT_RUN','formalAdmission':False}
status['currentPlayerUploadControllerMixedPair']=entry;assembly['references']['playerUploadControllerMixedPair']=entry
note='上传观察新增完整控制器及混合精灵两预设：保留512静态对象/32角色/4部件/128皮肤，混合另含64精灵；12进程、1200测量时段、600上传请求、12正常关闭。24资源就绪快照与12真实控制器计算提交核对来源、哈希及两段GPU时间戳，静态零字节部件与控制器统一载荷明确区分。CPU差值须连同Tick推进解释，不构成纯开销或状态等价证明；至此五类原生预设已有受限诊断，宿主/MCP/GUI、完整帧和性能容量资格仍未完成，正式33/48不变。'
assembly['remainingWork']['system-resource-cost-attribution']+=' '+note
for c in assembly['cases']:
 if c['id'] in ['P88-02-C1','P88-02-C3','P88-02-C4']:c['reconciliation']+=' '+note
status['next']='先处理固定墙钟配对中权威提交工作量不等的测量缺口：控制器/混合原始inputs-committed轨迹可核对连续提交与启动债务追赶，资源就绪不能代替调度稳态；冻结按权威工作量分组的成本/节奏方案，再推进普通人类命令/MCP/GUI及完整帧/状态等价/性能容量资格；保留R16依赖、第二真实音频暂缓、48任务192案例和正式33/48。'
write(docs[1],assembly);status['currentOriginalCaseAssembly']['sha256']=sha(docs[1]);write(docs[0],status)
heading,newline,rest=docs[2].read_text(encoding='utf8').partition('\n');docs[2].write_text(heading+newline+'\n2026-10-14 R17控制器与混合上传观察：'+note+' 见[两预设诊断](../'+(out/'audit.json').relative_to(ROOT).as_posix()+')。\n'+rest,encoding='utf8')
actual,mapped=map(read,docs[:2]);actual.pop('currentPlayerUploadControllerMixedPair')
for k in ['next','currentOriginalCaseAssembly']:actual[k]=old_status[k]
assert actual==old_status
mapped['references'].pop('playerUploadControllerMixedPair');mapped['remainingWork']=old_assembly['remainingWork']
for c,old in zip(mapped['cases'],old_assembly['cases'],strict=True):
 if c['id'] in ['P88-02-C1','P88-02-C3','P88-02-C4']:assert c['reconciliation']==old['reconciliation']+' '+note;c['reconciliation']=old['reconciliation']
assert mapped==old_assembly
for p,h in parent['protected'].items():assert sha(p)==h
write(out/'registration.json',{'audit':entry['audit'],'docs':{str(p):sha(p) for p in docs},'protected':parent['protected'],'formalAdmission':False})
print(json.dumps({'audit':entry['audit'],'counts':counts}))
