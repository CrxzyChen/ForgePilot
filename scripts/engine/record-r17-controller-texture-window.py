"""Verify current textured controller delivery evidence before scoped registration."""
import copy, hashlib, json, re, sys, tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
BASE=ROOT/'artifacts/engine-functional'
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
config=read(sys.argv[1]);paths={k:Path(v) for k,v in config['evidence'].items()}
checks=read(paths['checks']);log=Path(next(c['log'] for c in checks['cases'] if c['id']=='actual-dependency-guard'))
paths['dependencyGuard']=Path(re.search(r'PASS P68-01: 4/4 actual cases; (.+)',log.read_text()).group(1).strip())/'result.json'
records={};bindings={}
for key,path in paths.items():
 d=read(path);assert d['status']=='PASS' and not d.get('failures') and not d.get('skips') and not d.get('changedInputs'),key
 assert d['cases'] and all(c['status']=='PASS' for c in d['cases'])
 for field in ['hashes','artifactHashes']:
  for p,h in d.get(field,{}).items():assert sha(p)==h,(key,p);bindings[p]=h
 records[key]=d;bindings[str(path)]=sha(path);print(json.dumps(dict(verified=key,cases=len(d['cases']))),flush=True)
assert {k:len(d['cases']) for k,d in records.items()}==dict(host=4,private=2,workbench=2,checks=4,dependencyGuard=4)
def raw(d):return read(next(p for p in d['artifactHashes'] if p.endswith('observations.json')))
rows=raw(records['host'])+raw(records['private'])
assert len(rows)==6
variants={r['id']:{e['resources'][0]['contentSha256'] for e in r['textureEvents']} for r in rows}
assert len(variants)==2 and variants['controller-0'].isdisjoint(variants['controller-1'])
prepared=read(config['prepared'])
assert not prepared['installed'] and not prepared['activeClientReplaced']
for field in ['sources','copied','hashes']:
 for p,h in prepared[field].items():assert sha(p)==h,(field,p);bindings[p]=h
def verify(row):
 assert row['status']=='PASS' and len(row['samples'])==512
 assert row['start']['value']['version']=='native-player-diagnostic-session/13'
 events=[e for s in row['samples'] for e in s['sample']['data']['events']]
 textures=[e for e in events if e['category']=='controller-material-texture'];assert textures==row['textureEvents'] and len(textures)==24
 resource_ids={e['resources'][0]['resource'] for e in textures};assert len(resource_ids)==4
 expected=sorted((color,mip,size,size,size*size*4) for color in ['srgb','linear'] for mip,size in enumerate([4,2,1]))
 for resource in resource_ids:
  subset=[e for e in textures if e['resources'][0]['resource']==resource]
  assert sorted((e['texture']['colorSpace'],e['texture']['mipLevel'],e['texture']['width'],e['texture']['height'],e['payloadBytes']) for e in subset)==expected
  assert all(e['operation']=='texture-write' and e['instanceId'] is None and len(e['resources'])==1 for e in subset)
 settings=[e for e in events if e['category']=='controller-material-settings'];assert len(settings)==4 and all(e['payloadBytes']==16 for e in settings)
 assert {'controller-palette','controller-weights'}<={e['category'] for e in events}
 assert len(row['textureSources'])==4
 assert {s['target']['resource']['id'] for s in row['textureSources']}==resource_ids
 for s in row['textureSources']:
  receipt=s['verified']['value'];assert receipt['target']==s['target'] and receipt['sessionId']==row['start']['value']['sessionId']
  source=Path(row['root'])/receipt['resolved']['path'];assert sha(source)==receipt['resolved']['contentSha256']==s['target']['resource']['contentSha256'] and source.stat().st_size==receipt['bytes']
  assert s['changed']['error']['code']=='PLAYER_CONTROLLER_UPLOAD_SOURCE_STALE'
  assert s['closed']['value']==s['verified']['value']
 for k in ['stop','finalStop']:
  c=row[k]['value'];assert c['graceful'] and not c['forced'] and c['exitCode']==0 and c['closeWitness']['teardownComplete']
 assert row['oldVersion']['value']['sample']['data']['format']=='native-player-controller-upload-events/1'
for row in rows:verify(row)
negatives=[]
for name in ['missing-mip','wrong-cpu-bytes','accepted-changed-model','missing-closed-receipt','forced-close']:
 r=copy.deepcopy(rows[0])
 if name=='missing-mip':r['textureEvents'].pop()
 elif name=='wrong-cpu-bytes':r['textureEvents'][0]['payloadBytes']+=1
 elif name=='accepted-changed-model':r['textureSources'][0]['changed']={'value':{}}
 elif name=='missing-closed-receipt':r['textureSources'][0]['closed']={'value':{}}
 else:r['stop']['value']['forced']=True
 try:verify(r)
 except (AssertionError,KeyError):negatives.append(name)
 else:raise AssertionError(name)
ui=raw(records['workbench']);assert len(ui)==2
for r in ui:
 assert r['status']=='PASS' and r['started']['version']=='native-player-diagnostic-session/13'
 assert len(r['textureLabels'])==24 and len([e for e in r['records'] if e['category']=='controller-material-texture'])==24
 assert [l['role'] for l in r['locations']]==['controller','base','animation','mesh']
 assert all(l['readonly'] and l['changedFileRejected'] for l in r['locations'])
 for l in r['locations']:assert sha(Path(r['root'])/l['path'])==l['hash']
 assert all(r[k] for k in ['realUnrelatedDirtyBufferPreserved','testDraftDiscardedWithoutSave','projectCloseRetired','sourceUnchanged'])
 assert r['stopped']['graceful'] and not r['stopped']['forced'] and r['stopped']['closeWitness']['teardownComplete']
 assert r['reopened']['state']=='IDLE' and r['reopened']['sessionId'] is None and r['applicationExit']=={'code':0,'signal':None}
 assert r['afterDiagnostic']['runtime']==r['before']['runtime']
baseline=read(config['baseline']);assert baseline['status']=='FAIL' and len(baseline['failures'])==1 and not baseline['changedInputs']
b=raw(baseline)[0];assert len(b['samples'])==512 and b['textureEvents']==[] and '0 !== 24' in b['error']
assert b['stop']['value']['graceful'] and b['finalStop']['value']['graceful']
for p,h in baseline['artifactHashes'].items():assert sha(p)==h
for p,frozen in baseline['sourceSnapshots'].items():assert sha(Path(config['baseline']).parent/frozen)==baseline['hashes'][p]
prior_path=BASE/'r17-controller-material-workbench/workbench-audit-ufw12nu4/audit.json';prior=read(prior_path)
for p,h in prior['protected'].items():assert sha(p)==h
docs=[ROOT/'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json',ROOT/'docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json',ROOT/'docs/ENGINE-FRAMEWORK-WORKFLOW.md']
status,assembly=map(read,docs[:2]);before_status,before_assembly=copy.deepcopy(status),copy.deepcopy(assembly)
assert 'currentControllerTextureWindow' not in status
assert config['visualInspection']['status']=='INSPECTED'
out=Path(tempfile.mkdtemp(prefix='delivery-audit-',dir=BASE/'r17-controller-texture-window'))
for p in docs:(out/('before-'+p.name)).write_bytes(p.read_bytes())
limitations=['Actual ordinary textured controller CPU-call delivery and parent model source navigation only; no unique material/image/channel IDs or causal draw attribution. Deduplication is per model upload, not global.', 'Existing GPU pixel parity is separate controlled evidence. No pixel-reference, memory, observer overhead, timing or whole-round qualification is established here.', 'R16 formal dependency and deferred second physical audio output remain. Original48tasks/192cases, R17 original24case statuses and formal33/48 unchanged. Internal/UI and other resource costs and full numerical qualification remain.']
audit=dict(identity='r17-controller-texture-window-audit/1',status='SCOPED_ORDINARY_CONTROLLER_TEXTURE_DELIVERY_VERIFIED',prior=ref(prior_path),contract=ref(ROOT/'docs/design/R17-CONTROLLER-TEXTURE-WINDOW-v1.json'),evidence={k:ref(p) for k,p in paths.items()},baseline=ref(config['baseline']),prepared=ref(config['prepared']),historicalRuns=config.get('historicalRuns',[]),hashes=bindings,protected=prior['protected'],recorder=ref(__file__),auditNegativeControls=negatives,visualInspection=config['visualInspection'],counts=dict(hostJourneys=6,reads=3072,textureCalls=144,textureCpuBytes=4032,materialSettingsCalls=24,materialSettingsCpuBytes=384,normalDiagnosticCloses=12,textureModelReceipts=24,changedModelRejections=24,closedModelReceipts=24,fullWorkbenchJourneys=2,workbenchTextureRows=48,workbenchResourceLocations=8,workbenchChangedResourcesRejected=8,workbenchProjectCloseRetirements=2),limitations=limitations,qualification='NOT_RUN',formalAdmission=False)
write(out/'audit.json',audit);entry=dict(status=audit['status'],audit=ref(out/'audit.json'),contract=audit['contract'],remaining=limitations,qualification='NOT_RUN',formalAdmission=False)
status['currentControllerTextureWindow']=entry;assembly['references']['controllerTextureWindow']=entry
note='普通控制器纹理窗口已补齐：两个像素变体经人工命令、源码及私有应用MCP共6条路径/3072次读取，验证144次纹理写入/4032字节、24次材质设置、24组运行与关闭来源回执及变化拒绝、12次正常关闭。两个完整Workbench项目验证48条真实纹理记录和8次资源定位/变化拒绝、草稿保护与会话清理。未改变引擎实现或正式验收状态；内部/UI等剩余成本与完整数值资格继续推进，正式33/48不变。'
assembly['remainingWork']['system-resource-cost-attribution']+=' '+note
for c in assembly['cases']:
 if c['id'] in ['P88-02-C1','P88-02-C3','P88-02-C4']:c['reconciliation']+=' '+note
status['next']='继续内部/UI及其他未覆盖资源成本归因与完整R16/R17/R18数值资格；普通控制器材质和纹理的原生/宿主/MCP/Workbench来源链路已局部验证，R16正式依赖及第二真实音频暂缓保留，正式33/48不变。'
write(docs[1],assembly);status['currentOriginalCaseAssembly']['sha256']=sha(docs[1]);write(docs[0],status)
heading,newline,rest=docs[2].read_text(encoding='utf8').partition('\n');docs[2].write_text(heading+newline+'\n2026-10-13 R17普通控制器纹理：'+note+' 见[审核](../'+(out/'audit.json').relative_to(ROOT).as_posix()+')。\n'+rest,encoding='utf8')
actual,mapped=map(read,docs[:2]);actual.pop('currentControllerTextureWindow')
for k in ['next','currentOriginalCaseAssembly']:actual[k]=before_status[k]
assert actual==before_status
mapped['references'].pop('controllerTextureWindow');mapped['remainingWork']=before_assembly['remainingWork']
for c,old in zip(mapped['cases'],before_assembly['cases'],strict=True):
 if c['id'] in ['P88-02-C1','P88-02-C3','P88-02-C4']:assert c['reconciliation']==old['reconciliation']+' '+note;c['reconciliation']=old['reconciliation']
assert mapped==before_assembly
for p,h in prior['protected'].items():assert sha(p)==h
write(out/'registration.json',dict(audit=entry['audit'],docs={str(p):sha(p) for p in docs},protected=prior['protected'],formalAdmission=False))
print(json.dumps(dict(audit=entry['audit'],counts=audit['counts'])))
