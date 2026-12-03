"""Record current animation-source host delivery; Workbench opening remains separate."""
import copy,hashlib,json,re,tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2];BASE=ROOT/'artifacts/engine-functional';WORK=BASE/'r17-animation-upload-source'
CACHE={}
def read(p):return json.loads(Path(p).read_text(encoding='utf8'))
def sha(p):
 p=Path(p).resolve();s=p.stat();key=(str(p),s.st_size,s.st_mtime_ns)
 if key not in CACHE:
  with p.open('rb') as f:CACHE[key]=hashlib.file_digest(f,'sha256').hexdigest()
 return CACHE[key]
def ref(p):
 p=Path(p).resolve();return dict(path=p.relative_to(ROOT).as_posix(),sha256=sha(p))
def write(p,v):Path(p).write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
specs=[('host','animation-source-host','vivTkX',9),('owner','animation-source-owner','MOWQvw',1),('commands','animation-source-command','B5fZBS',2),('privateMcp','animation-source-command','2kKIdV',1),('discovery','animation-source-discovery','TenuIG',2),('inheritedImage','animation-frame-image-source-command','9WHGZD',2),('afterBaseline','animation-source-baseline','Lvnql2',1)]
paths={name:BASE/f'R17/{task}/run-{run}/result.json' for name,task,run,_ in specs};paths['checks']=WORK/'checks-p8oyn6hq/result.json'
records={};bindings={}
def verify(name,path,count):
 d=read(path);assert d['status']=='PASS' and not d.get('failures') and not d.get('skips') and not d.get('changedInputs'),name
 assert len(d['cases'])==count and all(c['status']=='PASS' for c in d['cases']),name
 for field in ['hashes','artifactHashes']:
  for p,h in d.get(field,{}).items():assert sha(p)==h,(name,p);bindings[p]=h
 for c in d['cases']:
  if 'log' in c:assert sha(c['log'])==c['sha256'];bindings[c['log']]=c['sha256']
 records[name]=d;bindings[str(path)]=sha(path);print(json.dumps(dict(verified=name)),flush=True)
for name,_,_,count in specs:verify(name,paths[name],count)
verify('checks',paths['checks'],3)
guard_log=next(c['log'] for c in records['checks']['cases'] if c['id']=='actual-dependency-guard');guard_path=Path(re.search(r'PASS P68-01: 4/4 actual cases; (.+)',Path(guard_log).read_text(encoding='utf8')).group(1).strip())/'result.json';verify('actualDependencyGuard',guard_path,4)
prepared_path=WORK/'prepared-8vOLuX/prepared.json';prepared=read(prepared_path);assert not prepared['installed'] and not prepared['activeClientReplaced']
for field in ['sources','copied','hashes']:
 for p,h in prepared[field].items():assert sha(p)==h,p;bindings[p]=h
host=records['host']['cases'];assert host[0]['details']['repeatedBindings']==32 and host[1]['details']['malformedTargets']==26
assert host[5]['details']['boundedJsonFiles']==4 and host[5]['details']['oneByteOverRejected'] and host[6]['details']['exactMeshBytes']==67108864
assert host[8]['details']==dict(receipt=32768,wire=106496,oneByteOverRejected=True)
owner=records['owner']['cases'][0]['details'];assert owner==dict(normalCloses=2,sourceFamilies=6,crossBusyRejections=11,closedHistory=True,replacedOwnerDuringIo=True,disposedDuringIo=True,sourceUnchanged=True)
def raw(name):return read(next(p for p in records[name]['artifactHashes'] if p.endswith('observations.json')))
def closed(v):assert v['state']=='CLOSED' and v['graceful'] and not v['forced'] and v['exitCode']==0 and v['closeWitness']['teardownComplete']
counts=dict(hostCases=9,malformedTargets=26,sourceFamilies=6,crossBusyRejections=11,animationJourneys=0,frameReads=0,actualDerivedCalls=0,verifiedAnimationMeshReceipts=0,sourceChangeRejections=0,animationNormalCloses=0,ownerNormalCloses=2,inheritedImageJourneys=0,inheritedImageNormalCloses=0,toolDiscoverySurfaces=2,actualDependencyGuardCases=4)
for name in ['commands','privateMcp']:
 for j in raw(name):
  assert j['status']=='PASS';start=j['start']['value'];assert start['version']=='native-player-diagnostic-session/15' and start['state']=='RUNNING'
  root=Path(j['root']);manifest=read(root/'scripts/runtime.json');assert manifest['version']=='game-project/10'
  skins=read(root/manifest['animation']['skins']);catalog=read(root/manifest['resource_catalog'])
  assert len(j['events'])==12 and len(j['receipts'])==8 and len(j['closedReceipts'])==8 and j['closedReceipts']==j['receipts']
  assert len({e['resource']['skinId'] for e in j['events']})==4
  assert {e['category'] for e in j['events']}=={'animation-skin-vertices','animation-skin-palette','animation-original-attributes'}
  for receipt in j['receipts']:
   t=receipt['target'];r=t['resource'];assert receipt['sessionId']==start['sessionId'] and receipt['format']=='native-player-animation-upload-source-verification/1'
   assert receipt['scope']=='CURRENT_SKIN_SOURCE_MESH_MAPPING_AND_BYTES_NOT_EVENT_AUTHENTICATION'
   assert any(all(e['resource'][k]==v for k,v in r.items()) for e in j['events'])
   paths_found={b['sourcePath'] for b in skins['bindings'] if b['skinId']==r['skinId'] and b['sourceHash']==r['sourceSha256']};assert len(paths_found)==1
   source_path=next(iter(paths_found));source=read(root/source_path);assert source['animationId']==r['animationId']
   skin=[s for s in source['skins'] if s['id']==r['skinId']];assert len(skin)==1 and skin[0]['meshResourceId']==r['meshId']
   mesh=[m for m in catalog['resources'] if m['id']==r['meshId']];assert len(mesh)==1 and mesh[0]['kind']=='mesh' and mesh[0]['sourceHash']==r['meshSha256']
   for key,path,h in [('animation',source_path,r['sourceSha256']),('mesh',mesh[0]['projectPath'],r['meshSha256'])]:assert receipt['inputs'][key]==dict(path=path,sha256=h,bytes=(root/path).stat().st_size) and sha(root/path)==h
   selected=receipt['inputs'][t['role']];assert receipt['resolved']==dict(path=selected['path'],contentSha256=selected['sha256']) and receipt['bytes']==selected['bytes']
   assert receipt['mapping']==dict(manifestSha256=sha(root/'scripts/runtime.json'),skins=dict(path=manifest['animation']['skins'],sha256=sha(root/manifest['animation']['skins'])),catalog=dict(path=manifest['resource_catalog'],sha256=sha(root/manifest['resource_catalog'])))
  assert len(j['rejections'])==7
  for reject in j['rejections']:assert reject['error']['code']==('PLAYER_ANIMATION_UPLOAD_SOURCE_STALE' if reject['field'] in ['animation','mesh'] else 'PLAYER_ANIMATION_UPLOAD_SOURCE_MEMBERSHIP')
  assert j['closedChangedMesh']['error']['code']=='PLAYER_ANIMATION_UPLOAD_SOURCE_STALE'
  for field,code in [('stale','PLAYER_DIAGNOSTIC_SESSION_STALE'),('extra','PLAYER_DIAGNOSTIC_ARGUMENT'),('oldVersion','PLAYER_DIAGNOSTIC_VERSION'),('oldOwner','PLAYER_DIAGNOSTIC_SESSION_STALE')]:assert j[field]['error']['code']==code
  assert j['restart']['value']['version']=='native-player-diagnostic-session/14'
  for field in ['stop','finalStop']:closed(j[field]['value']);counts['animationNormalCloses']+=1
  counts['animationJourneys']+=1;counts['frameReads']+=len(j['samples']);counts['actualDerivedCalls']+=len(j['events']);counts['verifiedAnimationMeshReceipts']+=len(j['receipts'])+len(j['closedReceipts']);counts['sourceChangeRejections']+=8
for j in raw('inheritedImage'):
 assert j['status']=='PASS' and j['source']['value']==j['closedSource']['value'] and j['start']['value']['version']=='native-player-diagnostic-session/15'
 for field in ['stop','finalStop']:closed(j[field]['value']);counts['inheritedImageNormalCloses']+=1
 for field,code in [('changedImage','PLAYER_FRAME_IMAGE_SOURCE_STALE'),('closedChangedImage','PLAYER_FRAME_IMAGE_SOURCE_STALE'),('changedCatalog','PLAYER_FRAME_IMAGE_SOURCE_MEMBERSHIP'),('changedManifest','PLAYER_FRAME_IMAGE_SOURCE_MEMBERSHIP')]:assert j[field]['error']['code']==code
 counts['inheritedImageJourneys']+=1
assert counts['animationJourneys']==3 and counts['verifiedAnimationMeshReceipts']==48 and counts['sourceChangeRejections']==24
baseline_path=BASE/'R17/animation-source-baseline/run-IGo6ht/result.json';baseline=read(baseline_path);assert baseline['status']=='FAIL' and len(baseline['cases'])==1 and 'PlayerDiagnosticService.execute' in baseline['cases'][0]['error']
for p,snapshot in baseline['sourceSnapshots'].items():assert sha(baseline_path.parent/snapshot)==baseline['hashes'][p]
prior_path=BASE/'r17-animation-upload-workbench/workbench-audit-w781ywoz/audit.json';prior=read(prior_path);assert sha(prior_path)=='9ecd41f761ef78c35008467be6cbc6a5de9c18380801e756d063fc40866cab91'
for p,h in prior['reusedNativeHashes'].items():assert sha(p)==h,p
for p,h in prior['protected'].items():assert sha(p)==h,p
docs=[ROOT/'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json',ROOT/'docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json',ROOT/'docs/ENGINE-FRAMEWORK-WORKFLOW.md'];status,assembly=map(read,docs[:2]);old_status,old_assembly=copy.deepcopy(status),copy.deepcopy(assembly)
assert 'currentAnimationUploadSourceHost' not in status and len(assembly['cases'])==24 and all(c['mappingStatus']=='STATIC_MAPPING_NOT_RUN' for c in assembly['cases'])
out=Path(tempfile.mkdtemp(prefix='source-host-audit-',dir=WORK))
for p in docs:(out/('before-'+p.name)).write_bytes(p.read_bytes())
limits=[
 'Session15 animation-source is verified through human registry, source MCP and isolated application MCP. It resolves either animation JSON or mesh from explicit current SDK10 skins and catalog mappings, rechecking both raw files. Workbench file-opening integration is pending; host completion does not satisfy the frozen GUI requirement.',
 'Current skin/source/mesh raw membership is not full compiler or decoder admission, captured mapping authentication, uploaded-buffer hashing, unique scene referrer or causal edit proof. Repeated same-path instance bindings are accepted; distinct paths for the selected skin/hash are rejected as ambiguous. No project directory scan or inferred path.',
 'Bounds:16KiB command,1MiB manifest,4MiB JSON,64MiB mesh,64KiB chunks,32KiB receipt and106496-byte complete MCP wire; six source families share one slot. Raw boundary fixtures do not qualify decoded mesh capacity or performance. Native Rust and binaries remain unchanged.',
 'Next implement owner-bound byte-open and Workbench navigation with late-result and unsaved-buffer checks. Animation static prototypes, other uploads, observer overhead, full workload/capacity/performance qualification, R16 dependency and R18 closure remain; preserve second physical audio DEFERRED_NOT_RUN and formal33/48.'
]
audit=dict(identity='r17-animation-upload-source-host-audit/1',status='SCOPED_CURRENT_ANIMATION_SOURCE_HOST_VERIFIED',prior=ref(prior_path),contract=ref(ROOT/'docs/design/R17-ANIMATION-UPLOAD-SOURCE-v1.json'),prepared=ref(prepared_path),evidence={k:ref(p) for k,p in paths.items()},actualDependencyGuard=ref(guard_path),baseline=ref(baseline_path),baselineInterpretation='The original service rejected the unknown animation-source command before any production edit; bound source snapshots retain the rejection. The same baseline case passes after implementation.',counts=counts,hashes=bindings,reusedNativeHashes=prior['reusedNativeHashes'],protected=prior['protected'],recorder=ref(Path(__file__)),limitations=limits,qualification='NOT_RUN',formalAdmission=False)
write(out/'audit.json',audit);entry=dict(status=audit['status'],contract=audit['contract'],audit=ref(out/'audit.json'),remaining=limits,qualification='NOT_RUN',formalAdmission=False)
status['currentAnimationUploadSourceHost']=entry;assembly['references']['animationUploadSourceHost']=entry
note='动画上传当前源核验已接入session15人工命令、源码和隔离应用MCP：3条真实旅程、36次实际派生调用，4个蒙皮的双角色文件在运行/关闭状态共48份核验回执、24次文件/映射变更拒绝；9项宿主边界检查及6类源读取互斥/换主/销毁检查通过，原图片源流程回归通过。类型、lint、实际依赖守卫通过。Workbench文件打开入口仍待交付；其他上传与完整资格未完成，正式33/48不变。'
assembly['remainingWork']['system-resource-cost-attribution']+=' '+note
for c in assembly['cases']:
 if c['id'] in ['P88-02-C1','P88-02-C3','P88-02-C4']:c['reconciliation']+=' '+note
status['next']='继续动画上传源文件的owner-bound字节读取和Workbench核验导航，保留未保存内容和迟到结果保护；随后补齐动画静态原型和其他上传、观察器开销与完整工作量/容量/性能资格。R16依赖、第二真实音频暂缓、48任务192案例与正式33/48不变。'
write(docs[1],assembly);status['currentOriginalCaseAssembly']['sha256']=sha(docs[1]);write(docs[0],status)
heading,newline,rest=docs[2].read_text(encoding='utf8').partition('\n');docs[2].write_text(heading+newline+'\n2026-10-14 R17动画上传源核验宿主：'+note+' 见[源核验审核](../'+(out/'audit.json').relative_to(ROOT).as_posix()+')。\n'+rest,encoding='utf8')
actual,mapped=map(read,docs[:2]);actual.pop('currentAnimationUploadSourceHost')
for k in ['next','currentOriginalCaseAssembly']:actual[k]=old_status[k]
assert actual==old_status
mapped['references'].pop('animationUploadSourceHost');mapped['remainingWork']=old_assembly['remainingWork']
for c,old in zip(mapped['cases'],old_assembly['cases'],strict=True):
 if c['id'] in ['P88-02-C1','P88-02-C3','P88-02-C4']:assert c['reconciliation']==old['reconciliation']+' '+note;c['reconciliation']=old['reconciliation']
assert mapped==old_assembly
for p,h in prior['protected'].items():assert sha(p)==h
write(out/'registration.json',dict(audit=entry['audit'],docs={str(p):sha(p) for p in docs},protected=prior['protected'],formalAdmission=False));print(json.dumps(dict(audit=entry['audit'],counts=counts)))
