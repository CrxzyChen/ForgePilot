"""Register independently audited resource presets without changing original case status."""
import copy,hashlib,json,tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2];BASE=ROOT/'artifacts/engine-functional/r17-upload-2d-texture-pair';CACHE={};bindings={}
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
parent_path=ROOT/'artifacts/engine-functional/r17-player-upload-observer-pair/ready-analysis-jd_mx494/audit.json';parent=read(parent_path)
assert sha(parent_path)=='63972ca7daa8dbed384f840697f3b7f756dca0bba14399828a8b3861ad2b86d1';verify(parent,['hashes','protected'])
checks_path=BASE/'checks-7lwktrmw/checks.json';checks=read(checks_path);assert checks['status']=='PASS'
before,after=[Path(checks[k]['path']) for k in ['generatorBefore','generatorAfter']]
assert sha(before)==checks['generatorBefore']['sha256'] and sha(after)==checks['generatorAfter']['sha256']
assert before.read_bytes().count(b'readFileSync')==1 and before.read_bytes().replace(b'mkdtempSync,readFileSync,writeFileSync',b'mkdtempSync,writeFileSync')==after.read_bytes()
for c in checks['checks']:
 if 'log' in c:assert sha(c['log'])==c['sha256'] and c['exitCode']==c['expectedExitCode']
 else:assert c['syntax']=='PASS' and sha(ROOT/'scripts/engine'/c['name'])==c['sha256']
assert sha(checks['script']['path'])==checks['script']['sha256']
manifest_path=BASE/'fixtures-DFTgJz/fixtures.json';manifest=read(manifest_path)
assert sha(manifest['contract']['path'])==manifest['contract']['sha256']
contract=read(manifest['contract']['path']);assert contract['identity']=='r17-upload-2d-texture-pair/1'
presets=[]
for index,name in enumerate(['verified-oltrfsak','verified-q6uma7fg']):
 path=BASE/name/'verification.json';v=read(path);assert v['status']=='PASS';verify(v,['hashes'])
 assert sha(ROOT/v['verifier']['path'])==v['verifier']['sha256']
 spec=manifest['presets'][index];assert v['preset']['id']==spec['id']
 assert sha(spec['fixture'])==spec['fixtureSha256'] and sha(spec['profile'])==spec['profileSha256']
 fixture=read(spec['fixture']);profile=read(spec['profile']);assert v['preset']==contract['presets'][index]==fixture['preset']==profile['preset']
 root=Path(fixture['root']);runtime=read(root/'scripts/runtime.json');package=read(fixture['package']);scene=read(root/runtime['scene'])
 assert runtime['version']=='game-project/10' and runtime['ui']['version']=='native-ui-catalog/5' and package['sdkVersion']=='game-sdk/2'
 source=package['runtime']['native']['source_index']['entries'][0];assert source['sourceSha256']==sha(root/source['path']) and source['sceneId']==scene['id']
 sprites=[o for o in scene['objects'] if any(c['type']=='render:sprite2d' for c in o['components'])];assert len(sprites)==64
 images=read(root/runtime['resource_catalog'])['resources'];assert len(images)==v['preset']['textures'] and len({r['sourceHash'] for r in images})==v['preset']['textures']
 assert all(r['kind']=='image' and sha(root/r['projectPath'])==r['sourceHash'] for r in images)
 assert {next(c for c in o['components'] if c['type']=='render:sprite2d')['data']['texture'] for o in sprites}=={r['id'] for r in images}
 assert sha(ROOT/v['matrix']['path'])==v['matrix']['sha256'] and sha(ROOT/v['profile']['path'])==v['profile']['sha256']
 raw=ROOT/v['matrix']['path'];resources=[]
 for group in v['groups']:
  row=read(raw.parent/f"{group['repetition']}-{group['mode']}"/'result.json');last=row['readiness'][-1]['reply']['data']
  expected=32768 if spec['id']=='sprite-atlas' else 16777216
  assert last['complete'] and last['unattributedRecords']==0 and last['staticAssetPayloadBytes']==expected
  assert sum(r['payloadBytes'] for r in last['records'])==expected and len(last['records'])==(2 if spec['id']=='sprite-atlas' else 64)
  assert last['dynamicPayloadBytes']['spriteInstances']==5120
  assert all(c['droppedEvents']==c['incompleteReplies']==0 for c in group['categories'].values())
  resources.append({'repetition':group['repetition'],'mode':group['mode'],'staticAllocationRecords':len(last['records']),'staticAssetPayloadBytes':expected,'spriteInstancePayloadBytes':5120,'textureWork':last['textureWork']})
 presets.append({'id':spec['id'],'verification':ref(path),'fixture':ref(spec['fixture']),'profile':ref(spec['profile']),'declaredWorkload':v['preset'],'counts':v['counts'],'groups':v['groups'],'comparisons':v['comparisons'],'observedResources':resources})
docs=[ROOT/'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json',ROOT/'docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json',ROOT/'docs/ENGINE-FRAMEWORK-WORKFLOW.md']
status,assembly=map(read,docs[:2]);old_status,old_assembly=copy.deepcopy(status),copy.deepcopy(assembly)
assert 'currentPlayerUpload2dTexturePair' not in status and len(assembly['cases'])==24 and all(c['mappingStatus']=='STATIC_MAPPING_NOT_RUN' for c in assembly['cases'])
out=Path(tempfile.mkdtemp(prefix='audit-',dir=BASE))
for p in docs:(out/('before-'+p.name)).write_bytes(p.read_bytes())
limits=[
 'Twelve ordinary control14 windows, six per declared current game-project/10 (game-sdk/2) preset, with unchanged native debug binary.24 semantic readiness requests precede96warm and1200measured slots;600measured upload requests across five categories,20per category/repetition/preset. Twelve normal closes, no forced cleanup, all bounds and zero dropped events verified. Collection PASS is not original-case or performance qualification.',
 'Fresh private sprite fixtures explicitly migrated from historical helper game-project/9 to game-project/10 and UI catalog5; historical helper/evidence untouched. Both have64sprites and identical two ordinary SDK tint/rotation writes per Tick. Sprite-atlas uses one64x64 source image; texture-64 uses64unique256x256 images. This is declared workload coverage, not maximum capacity, a substitute for original large presets, or measured state parity.',
 'Readiness verifies exact admitted image hashes and actual post-submission allocations plus positive sprite instance bytes across advancing source Tick/frame, with independently checked control owner and stable source identity. All cells observed5120sprite instance bytes. Shared atlas has two actual filter-specific allocations totaling32768bytes versus16384source-image logical bytes;64unique textures total16777216bytes. Neither number is physical VRAM. Other excluded renderer/driver categories remain excluded.',
 'Paired CPU differences change sign: atlas -125/+437.5/-156.25ms;64textures +468.75/-31.25/+343.75ms. GetProcessTimes quantization, process scheduling and independent-run variability prevent pure upload causal attribution or numerical overhead acceptance. Both modes retain common decode/window observation; not uninstrumented release performance. Per-category20latencies remain descriptive and are not pooled into100sample qualification.',
 'All1200measured slots retained, including atlas3 and texture1 slots later than1ms; no favorable repeat or numeric cutoff. Physical/logical1280x720 and96DPI checked24times; tools/hardware/input hashes prebound. Both raw matrices verified unchanged inputs during actors. Fixture generator later removed only one unused import; exact measured generator preserved and used by audit binding. The initial lint failure and passing syntax/lint checks remain recorded.',
 'Other mixed/controller profiles, human/MCP/GUI observation costs, full CPU/GPU frame timing, physical memory, authoritative state parity and comprehensive performance/capacity remain pending. One endpoint GPU observation per cell does not fill all-frame timing. R16 memory/P65-02/R18 and second physical audio DEFERRED_NOT_RUN remain; original48tasks192cases, R17 dependency and formal33/48 unchanged.'
]
audit={'identity':'r17-upload-2d-texture-pair-audit/1','status':'SCOPED_TWO_PRESET_DIAGNOSTIC_COLLECTED','functionalCollection':'PASS','workloadCapacity':'DECLARED_WORKLOAD_OBSERVED_NOT_QUALIFIED','performanceQualification':'NOT_RUN','diagnostic':'MEASURED','parent':ref(parent_path),'contract':ref(manifest['contract']['path']),'fixtureManifest':ref(manifest_path),'checks':ref(checks_path),'generatorBefore':ref(before),'generatorAfter':ref(after),'presets':presets,'counts':{'presets':2,'cells':12,'readinessRequests':24,'warmSlots':96,'measuredSlots':1200,'measuredUploadRequests':600,'normalCloses':12,'windowGeometryReadings':24,'droppedUploadEvents':0},'hashes':bindings,'protected':parent['protected'],'recorder':ref(__file__),'limitations':limits,'qualification':'NOT_RUN','formalAdmission':False}
write(out/'audit.json',audit);entry={'status':audit['status'],'audit':ref(out/'audit.json'),'remaining':limits,'qualification':'NOT_RUN','formalAdmission':False}
status['currentPlayerUpload2dTexturePair']=entry;assembly['references']['playerUpload2dTexturePair']=entry
note='上传观察补齐两个当前SDK清单10的2D预设：64精灵共享图集与64张独立256×256纹理，12进程、1200测量时段、600请求、12正常关闭，无丢弃上传事件。就绪快照核对路径/哈希与源Tick推进；共享图集两种过滤分配实际32KiB，独立纹理实际16MiB，区别于源图理论字节及物理显存。CPU差值正负均有，仅作独立进程诊断；4个迟到时段保留。原案例不提升，混合/控制器及人类/MCP/GUI成本、完整帧/容量/性能资格仍待完成，正式33/48不变。'
assembly['remainingWork']['system-resource-cost-attribution']+=' '+note
for c in assembly['cases']:
 if c['id'] in ['P88-02-C1','P88-02-C3','P88-02-C4']:c['reconciliation']+=' '+note
status['next']='继续普通混合/控制器负载及人类/MCP/GUI观察开销，沿用冻结就绪与固定采样边界；核对当前SDK准入、真实工作量和各层资源统计，完成完整帧/状态等价/容量/性能资格所需缺口；保留R16依赖、第二真实音频暂缓、48任务192案例和正式33/48。'
write(docs[1],assembly);status['currentOriginalCaseAssembly']['sha256']=sha(docs[1]);write(docs[0],status)
heading,newline,rest=docs[2].read_text(encoding='utf8').partition('\n');docs[2].write_text(heading+newline+'\n2026-10-14 R17两类2D上传观察：'+note+' 见[两类预设诊断](../'+(out/'audit.json').relative_to(ROOT).as_posix()+')。\n'+rest,encoding='utf8')
actual,mapped=map(read,docs[:2]);actual.pop('currentPlayerUpload2dTexturePair')
for k in ['next','currentOriginalCaseAssembly']:actual[k]=old_status[k]
assert actual==old_status
mapped['references'].pop('playerUpload2dTexturePair');mapped['remainingWork']=old_assembly['remainingWork']
for c,old in zip(mapped['cases'],old_assembly['cases'],strict=True):
 if c['id'] in ['P88-02-C1','P88-02-C3','P88-02-C4']:assert c['reconciliation']==old['reconciliation']+' '+note;c['reconciliation']=old['reconciliation']
assert mapped==old_assembly
for p,h in parent['protected'].items():assert sha(p)==h
write(out/'registration.json',{'audit':entry['audit'],'docs':{str(p):sha(p) for p in docs},'protected':parent['protected'],'formalAdmission':False})
print(json.dumps({'audit':entry['audit'],'counts':audit['counts']}))
