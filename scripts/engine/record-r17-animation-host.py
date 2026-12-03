"""Reconcile current session15 host/MCP evidence; no formal-round promotion."""
import copy,hashlib,json,re,tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2];BASE=ROOT/'artifacts/engine-functional';WORK=BASE/'r17-player-diagnostic-commands-v15'
def read(p):return json.loads(Path(p).read_text(encoding='utf8'))
CACHE={}
def sha(p):
 p=Path(p).resolve();s=p.stat();key=(str(p),s.st_size,s.st_mtime_ns)
 if key not in CACHE:
  with p.open('rb') as f:CACHE[key]=hashlib.file_digest(f,'sha256').hexdigest()
 return CACHE[key]
def ref(p):
 p=Path(p).resolve();return dict(path=p.relative_to(ROOT).as_posix(),sha256=sha(p))
def write(p,v):Path(p).write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
specs=[('schema','player-animation-frame-host','eOqRQm',6),('legacySchema','player-frame-host','iOurx7',5),
 ('commands','player-diagnostic-commands-v15','v2wlOk',2),('privateMcp','player-diagnostic-commands-v15','d46sYT',1),
 ('imageInheritance','animation-frame-image-source-command','rkOOK3',2),('privateImage','animation-frame-image-source-command','X9D7mG',1),
 ('legacyImage','frame-image-source-command','O1LedU',2),('discovery','animation-tool-discovery','poi0pH',2)]
paths={name:BASE/f'R17/{task}/run-{run}/result.json' for name,task,run,_ in specs};paths['checks']=WORK/'checks-qcqohywh/result.json'
records={};bindings={}
def verify(name,p,count):
 d=read(p);assert d['status']=='PASS' and not d.get('failures') and not d.get('skips') and not d.get('changedInputs'),name
 assert len(d['cases'])==count and all(c['status']=='PASS' for c in d['cases']),name
 for field in ['hashes','artifactHashes']:
  for q,h in d.get(field,{}).items():assert sha(q)==h,(name,q);bindings[q]=h
 for c in d['cases']:
  if 'log' in c:assert sha(c['log'])==c['sha256'];bindings[c['log']]=c['sha256']
 records[name]=d;bindings[str(p)]=sha(p);print(json.dumps(dict(verified=name)),flush=True)
for name,_,_,count in specs:verify(name,paths[name],count)
verify('checks',paths['checks'],3)
schema=records['schema']['cases'];assert schema[0]['details']['malformedDerivedControls']==186 and schema[1]['details']['rawGpuRecords']==9
assert schema[4]['details']==dict(command=1048576,data=524288,nativeFrame=540672,completeMcpWire=3153920,allOneByteOverRejected=True)
assert schema[5]['details']['lifecycleModes']==6 and schema[5]['details']['automaticRetries']==0
prepared_path=WORK/'prepared-5lk41C/prepared.json';prepared=read(prepared_path);assert not prepared['installed'] and not prepared['activeClientReplaced']
for field in ['sources','copied','hashes']:
 for p,h in prepared[field].items():assert sha(p)==h,p;bindings[p]=h
guard_log=next(c['log'] for c in records['checks']['cases'] if c['id']=='actual-dependency-guard');guard_path=Path(re.search(r'PASS P68-01: 4/4 actual cases; (.+)',Path(guard_log).read_text()).group(1).strip())/'result.json';verify('actualDependencyGuard',guard_path,4)
def raw(key):return read(next(p for p in records[key]['artifactHashes'] if p.endswith('observations.json')))
def closed(s):assert s['state']=='CLOSED' and s['graceful'] and not s['forced'] and s['exitCode']==0 and s['closeWitness']['teardownComplete']
counts=dict(schemaCases=6,legacySchemaCases=5,derivedMalformedControls=186,animationJourneys=0,animationReads=0,frameCalls=0,derivedCalls=0,droppedEvents=0,imageSourceJourneys=0,legacyImageSourceJourneys=0,verifiedImageReceipts=0,sourceChangeRejections=0,normalWitnessedCloses=0,toolDiscoverySurfaces=2,actualDependencyGuardCases=4)
for key in ['commands','privateMcp']:
 for j in raw(key):
  assert j['status']=='PASS' and len(j['samples'])==64
  start=j['start']['value'];assert start['version']=='native-player-diagnostic-session/15' and start['state']=='RUNNING'
  last=0
  root=Path(j['root']);manifest=read(root/'scripts/runtime.json');assert manifest['version']=='game-project/10'
  source=read(root/'animations/source.animation.json');resources={r['id']:r for r in read(root/manifest['resource_catalog'])['resources']}
  derived=[]
  for v in j['samples']:
   sample=v['sample'];data=sample['data'];context=data['context']
   assert v['version']==start['version'] and v['sessionId']==start['sessionId'] and v['projectRevision']==start['projectRevision'] and sample['owner']==start['playerOwner']
   assert sample['protocol']=='native-player-control/14' and sample['status']=='FRAME_UPLOADS_OBSERVED' and data['format']=='native-player-frame-upload-events/2'
   assert data['complete']==(data['droppedEvents']==0) and context['renderAttempt']>last;last=context['renderAttempt']
   counts['animationReads']+=1;counts['frameCalls']+=len(data['events']);counts['droppedEvents']+=data['droppedEvents'];derived.extend(e for e in data['events'] if e['category'].startswith('animation-'))
  assert derived and derived==j['derived']
  for e in derived:
   r=e['resource'];skin=next(s for s in source['skins'] if s['id']==r['skinId']);mesh=resources[r['meshId']]
   assert r['sourceSha256']==sha(root/'animations/source.animation.json') and r['meshSha256']==sha(root/mesh['projectPath'])
   assert r['animationId']==source['animationId'] and skin['meshResourceId']==r['meshId'] and r['meaning']=='ADMITTED_DERIVATION_INPUTS_NOT_UPLOADED_BYTES_HASH'
  counts['derivedCalls']+=len(derived);counts['animationJourneys']+=1
  assert j['oldVersion']['value']['sample']['protocol']=='native-player-control/13' and j['oldVersion']['value']['sample']['data']['format']=='native-player-frame-upload-events/1'
  for field,code in [('stale','PLAYER_DIAGNOSTIC_SESSION_STALE'),('extra','PLAYER_DIAGNOSTIC_ARGUMENT'),('closed','PLAYER_DIAGNOSTIC_SESSION_CLOSED'),('oldOwner','PLAYER_DIAGNOSTIC_SESSION_STALE')]:assert j[field]['error']['code']==code
  for field in ['stop','finalStop']:closed(j[field]['value']);counts['normalWitnessedCloses']+=1
for key in ['imageInheritance','privateImage','legacyImage']:
 for j in raw(key):
  assert j['status']=='PASS';start=j['start']['value'];expected='native-player-diagnostic-session/'+('14' if key=='legacyImage' else '15');assert start['version']==expected
  receipt=j['source']['value'];assert receipt==j['closedSource']['value'] and receipt['sessionId']==start['sessionId'] and receipt['target']==j['target'] and receipt['bytes']==88
  assert receipt['scope']=='CURRENT_CATALOG_MAPPING_AND_RESOURCE_BYTES_NOT_EVENT_AUTHENTICATION'
  root=Path(j['root']);assert sha(root/receipt['resolved']['path'])==receipt['resolved']['contentSha256']==j['target']['resource']['contentSha256']
  assert sha(root/'scripts/runtime.json')==receipt['mapping']['manifestSha256'] and sha(root/receipt['mapping']['catalog']['path'])==receipt['mapping']['catalog']['sha256']
  for field,code in [('changedImage','PLAYER_FRAME_IMAGE_SOURCE_STALE'),('closedChangedImage','PLAYER_FRAME_IMAGE_SOURCE_STALE'),('changedCatalog','PLAYER_FRAME_IMAGE_SOURCE_MEMBERSHIP'),('changedManifest','PLAYER_FRAME_IMAGE_SOURCE_MEMBERSHIP')]:assert j[field]['error']['code']==code;counts['sourceChangeRejections']+=1
  for field in ['stop','finalStop']:closed(j[field]['value']);counts['normalWitnessedCloses']+=1
  counts['legacyImageSourceJourneys' if key=='legacyImage' else 'imageSourceJourneys']+=1;counts['verifiedImageReceipts']+=2
assert counts['animationJourneys']==3 and counts['animationReads']==192 and counts['normalWitnessedCloses']==16
prior_path=BASE/'r17-animation-derived-upload/native-audit-zekjy3hj/audit.json';prior=read(prior_path)
assert sha(prior_path)=='ba2f0d1b88a5eeca71b6e4859c5263f4d225d2e4d944bc993a473e62a91752ca'
native_reused={p:h for p,h in prior['hashes'].items() if '/crates/' in p.replace('\\','/') or p.endswith('ai-game-player.exe') or p.endswith('game-runtime.exe')}
assert native_reused
for p,h in native_reused.items():assert sha(p)==h,p
for p,h in prior['protected'].items():assert sha(p)==h
baseline_path=BASE/'R17/animation-host-baseline/run-oN8IjU/result.json';baseline=read(baseline_path);assert baseline['status']=='FAIL' and len(baseline['cases'])==1
for p,snapshot in baseline['sourceSnapshots'].items():assert sha(baseline_path.parent/snapshot)==baseline['hashes'][p]
failures=[baseline_path,WORK/'checks-ofrapawt/result.json',*[BASE/f'R17/animation-tool-discovery/run-{run}/result.json' for run in ['goRK2x','rvyQX2','Y27sKt','d0jwXA']]]
assert all(read(p)['status']=='FAIL' for p in failures)
docs=[ROOT/'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json',ROOT/'docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json',ROOT/'docs/ENGINE-FRAMEWORK-WORKFLOW.md'];status,assembly=map(read,docs[:2]);before_status,before_assembly=copy.deepcopy(status),copy.deepcopy(assembly)
assert 'currentAnimationUploadHost' not in status and len(assembly['cases'])==24 and all(c['mappingStatus']=='STATIC_MAPPING_NOT_RUN' for c in assembly['cases'])
out=Path(tempfile.mkdtemp(prefix='host-audit-',dir=WORK))
for p in docs:(out/('before-'+p.name)).write_bytes(p.read_bytes())
limits=[
 'Explicit session15/control14/events2 is verified through human registry, source MCP and private application MCP. Workbench still explicitly selects session14/events1; session15 controls/display/navigation require separate contract and actual UI evidence.',
 'Derivation IDs/source-mesh hashes name admitted inputs, not uploaded buffer hashes, current authored-file verification, causal edits or unique draws. Current UI-image source verification is inherited and separately exercised in sessions15 and14. Animation current-file lookup remains pending.',
 'Three ordinary animation journeys retain512static/32actor/128skin topology;192 request-window reads are diagnostic evidence, not exhaustive frame coverage or performance qualification. Native byte/row bounds remain unchanged; native GPU evidence is reused only against verified unchanged Rust/binaries.',
 'Animation static prototypes, nonselected animation and other uninstrumented uploads, observer overhead and full workload/capacity/performance qualification remain pending. Preserve R16 memory dependency, P65-02 inherited failures, second physical audio DEFERRED_NOT_RUN, R18 closure, original48tasks192cases and formal33/48.'
]
audit=dict(identity='r17-animation-upload-host-audit/1',status='SCOPED_SESSION15_HOST_AND_PRIVATE_MCP_VERIFIED',prior=ref(prior_path),contract=ref(ROOT/'docs/design/R17-PLAYER-DIAGNOSTIC-COMMANDS-v15.json'),prepared=ref(prepared_path),evidence={k:ref(p) for k,p in paths.items()},actualDependencyGuard=ref(guard_path),failures=list(map(ref,failures)),failureInterpretation='Initial session15 admission rejected before production changes. Lint found ambiguous tuple inference in a new JS negative test; explicit record fields fixed it. Discovery assertions retained stale version labels; actual inherited descriptions and corresponding new expectations reconciled, preserving original test files and every failed run.',counts=counts,hashes=bindings,reusedNativeHashes=native_reused,protected=prior['protected'],recorder=ref(Path(__file__)),limitations=limits,qualification='NOT_RUN',formalAdmission=False)
write(out/'audit.json',audit);entry=dict(status=audit['status'],contract=audit['contract'],audit=ref(out/'audit.json'),remaining=limits,qualification='NOT_RUN',formalAdmission=False)
status['currentAnimationUploadHost']=entry;assembly['references']['animationUploadHost']=entry
note=f"动画派生上传已接入显式session15宿主与源码/隔离应用MCP：3条动画旅程192次读取，{counts['derivedCalls']}次实际派生调用均核对源/网格身份；session14保留events1。6项新校验与原5项frame1检查通过；新会话3条及原会话2条图片源核验旅程覆盖文件变更拒绝、关闭历史与换主。合计16次有凭据正常关闭；工具发现、类型/lint/实际依赖守卫通过。Workbench新会话、动画源定位及其他成本/完整资格仍待完成，正式33/48不变。"
assembly['remainingWork']['system-resource-cost-attribution']+=' '+note
for c in assembly['cases']:
 if c['id'] in ['P88-02-C1','P88-02-C3','P88-02-C4']:c['reconciliation']+=' '+note
status['next']='继续session15/events2的Workbench显式交付与动画当前源核验定位，补齐动画静态原型和其他未覆盖上传，再推进观察器开销与完整工作量/容量/性能资格；保留R16依赖、第二真实音频暂缓、48任务192案例和正式33/48。'
write(docs[1],assembly);status['currentOriginalCaseAssembly']['sha256']=sha(docs[1]);write(docs[0],status)
heading,newline,rest=docs[2].read_text(encoding='utf8').partition('\n');docs[2].write_text(heading+newline+'\n2026-10-14 R17动画上传宿主：'+note+' 见[宿主审核](../'+(out/'audit.json').relative_to(ROOT).as_posix()+')。\n'+rest,encoding='utf8')
actual,mapped=map(read,docs[:2]);actual.pop('currentAnimationUploadHost')
for k in ['next','currentOriginalCaseAssembly']:actual[k]=before_status[k]
assert actual==before_status
mapped['references'].pop('animationUploadHost');mapped['remainingWork']=before_assembly['remainingWork']
for c,old in zip(mapped['cases'],before_assembly['cases'],strict=True):
 if c['id'] in ['P88-02-C1','P88-02-C3','P88-02-C4']:assert c['reconciliation']==old['reconciliation']+' '+note;c['reconciliation']=old['reconciliation']
assert mapped==before_assembly
for p,h in prior['protected'].items():assert sha(p)==h
write(out/'registration.json',dict(audit=entry['audit'],docs={str(p):sha(p) for p in docs},protected=prior['protected'],formalAdmission=False));print(json.dumps(dict(audit=entry['audit'],counts=counts)))
