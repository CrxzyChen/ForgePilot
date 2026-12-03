"""Independently reconcile scoped native evidence; never promote formal cases."""
import copy
import hashlib
import json
from pathlib import Path
import sys
import tempfile

ROOT=Path(__file__).resolve().parents[2]
BASE=ROOT/'artifacts/engine-functional/r17-static-upload-events'
def read(p):return json.loads((ROOT/p).read_text(encoding='utf8'))
def sha(p):
 with (ROOT/p).open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def ref(p):return {'path':str(p).replace('\\','/'),'sha256':sha(p)}
def write(p,v):(ROOT/p).write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
keys=['gpu','full','build','currentControl','live','guard','legacyGpu']
assert len(sys.argv)==len(keys)+1
paths={k:Path(p) for k,p in zip(keys,sys.argv[1:],strict=True)}
data={k:read(p) for k,p in paths.items()}
bindings={}
def bind(p,h=None):
 actual=sha(p);assert h is None or h==actual,(str(p),h,actual);bindings[str(p)]=actual
for k,v in data.items():
 assert v['status']=='PASS',k
 assert not v.get('changedInputs'),k
 bind(paths[k])
 for field in ['hashes','artifacts','artifactHashes','binaries']:
  for p,h in v.get(field,{}).items():bind(Path(p),h)
for k in ['gpu','full','build','guard']:assert data[k]['exitCode']==0
assert len(data['legacyGpu']['cases'])==2 and all(c['status']=='PASS' and c['exitCode']==0 for c in data['legacyGpu']['cases'])
assert data['legacyGpu']['materialAoImages']==27
bind(Path(data['legacyGpu']['binary']['path']),data['legacyGpu']['binary']['sha256'])
assert len(data['gpu']['cases'])==1 and data['gpu']['cases'][0]['status']=='ok'
gpu_paths=[Path(p) for p in data['gpu']['artifacts'] if p.endswith('result.json')]
assert len(gpu_paths)==1
gpu_path=gpu_paths[0];gpu=read(gpu_path)
assert gpu['status']=='PASS' and len(gpu['records'])==14

def audit_gpu(gpu):
 rows=gpu['records'];assert len(rows)==14
 cold=rows[0]['events'];assert len(cold)==7
 assert [e['payloadBytes'] for e in cold]==[64,16,4,180,16,180,16]
 assert [e['category'] for e in cold]==['static-mesh-texture']*3+['static-mesh-vertices','static-mesh-material-settings']*2
 for i,e in enumerate(cold[:3]):assert e['texture']==dict(width=4>>i,height=4>>i,mipLevel=i,colorSpace='srgb')
 assert all(e['resource']['contentSha256']==sha(gpu_path.parent/'mesh.glb') for e in cold)
 assert rows[1]['events']==rows[2]['events']==[]
 assert [e['payloadBytes'] for e in rows[3]['events']]==[64,64]
 assert [e['texture']['colorSpace'] for e in rows[3]['events']]==['srgb','linear']
 assert [e['payloadBytes'] for e in rows[4]['events']]==[180,16]
 assert rows[4]['events'][0]['resource']['contentSha256']==sha(gpu_path.parent/'inputs/mesh-v1.obj')
 assert rows[5]['events'][0]['resource']['contentSha256']==sha(gpu_path.parent/'inputs/mesh-v2.obj')
 assert rows[6]['outcome']=='FAILED' and rows[6]['events']==cold
 assert rows[7]['outcome']=='FAILED' and rows[7]['events']==[]
 assert rows[8]['events']==cold and rows[8]['context']['deviceGeneration']>rows[0]['context']['deviceGeneration']
 assert rows[9]['unavailableResourceEvents']==1 and rows[9]['events'][0]['resource']['contentSha256'] is None
 assert len(rows[10]['events'])==1
 assert rows[10]['events'][0]['resource']['contentSha256']==sha(gpu_path.parent/'inputs/image-v1.png')
 assert rows[11]['events'][0]['resource']['contentSha256']==sha(gpu_path.parent/'inputs/image-v2.png')
 assert rows[12]['outcome']=='FAILED' and rows[12]['events']==[]
 assert rows[13]['events']==[]
 for i,row in enumerate(rows):
  assert row['format']=='native-player-static-upload-events/1'
  assert row['complete'] and row['droppedEvents']==0
  assert row['context']['sourceTick']==7 and row['context']['sourceSession']=='static:fixture'
  assert row['context']['renderAttempt']==i+1
  assert len(json.dumps(row).encode())<=524288
 assert gpu['visiblePixels']>100

audit_gpu(gpu)
bind(gpu_path.parent/'default.png');assert sha(gpu_path.parent/'default.png')==sha(gpu_path.parent/'observed.png')

baseline_path=Path('artifacts/engine-functional/r17-static-upload-events/baseline-1oqluwhu/result.json');baseline=read(baseline_path);bind(baseline_path)
assert [r['status'] for r in baseline['cases']]==['FAIL','PASS']
assert baseline['cases'][0]['exitCode']==1 and not baseline['cases'][0].get('terminatedByProbe')
assert any('PLAYER_CONTROL_SELECTION' in str(line) for line in baseline['cases'][0]['stderr']) or 'PLAYER_CONTROL_SELECTION' in (ROOT/baseline_path.parent/'control-9/stderr.jsonl').read_text()
for p in (ROOT/baseline_path.parent).rglob('*'):
 if p.is_file():bind(p)
for original,snapshot in baseline['sourceSnapshots'].items():bind(Path(snapshot),baseline['hashes'][original])
# Preserve the complete existing embedded test modules, not just their names.
for original,snapshot in baseline['sourceSnapshots'].items():
 if Path(original).name in ['main.rs','static_mesh_gpu.rs','material_data_binding.rs']:
  old_text=Path(snapshot).read_text();new_text=Path(original).read_text();marker='#[cfg(test)]\nmod tests {'
  assert old_text.count(marker)==new_text.count(marker)==1
  assert old_text.split(marker,1)[1]==new_text.split(marker,1)[1]
assert [r['status'] for r in data['currentControl']['cases']]==['PASS','PASS']
for row in data['currentControl']['cases']:
 assert row['exitCode']==0 and not row.get('terminatedByProbe') and not row['readerErrors']
 assert row['requests'][-1]['reply']['status']=='CLOSED'
 assert row['requests'][-1]['reply']['data']['teardownComplete'] is True

old_path=Path('artifacts/engine-functional/r17-sprite-upload-events/player-regression-daudqdq8/record.json');old=read(old_path);bind(old_path)
current={c['name']:c['status'] for c in data['full']['cases']}
assert len(current)==len(data['full']['cases'])==484
assert all(current[c['name']]==c['status'] for c in old['cases'])
assert len(old['cases'])==479
assert not any(s=='FAILED' for s in current.values())
for name,status in current.items():
 if 'static_upload' in name and 'actual_gpu' not in name:assert status=='ok'
# All preexisting dedicated test source files retain their exact bytes.
preserved=[]
for p,h in baseline['hashes'].items():
 path=Path(p)
 if path.name.endswith('_tests.rs'):
  bind(path,h);preserved.append(p)

live=data['live'];assert live['exitCode']==0 and not live['forcedTermination'] and live['error'] is None
assert live['watchdogSeconds']==30 and not live['watchdogExpired'] and '--smoke' not in live['args']
def audit_live(live):
 samples=live['samples'];assert len(samples)==64
 assert any(s['events'] for s in samples) and any(not s['events'] for s in samples)
 assert all(b['context']['renderAttempt']>a['context']['renderAttempt'] for a,b in zip(samples,samples[1:]))
 package=Path(live['args'][live['args'].index('--package')+1]);payload=read(package)
 entries=payload['runtime']['native']['source_index']['entries'];assert len(entries)>=1
 source=entries[0];bind(package.parent/source['path'],source['sourceSha256'])
 for s in samples:
  assert s['format']=='native-player-static-upload-events/1' and s['complete'] and s['droppedEvents']==s['unavailableResourceEvents']==0
  context=s['context'];address=context['source']
  assert {k:address[k] for k in source}==source
  assert context['sourceSession'].startswith('session:') and context['sourceTick']>=0 and context['sourceGeneration']==1
  for e in s['events']:
   assert e['category']=='static-texture' and e['operation']=='texture-write' and e['payloadBytes']==16384
   assert e['resource']['path'] in ['assets/atlas.png','assets/replacement.png']
   assert e['resource']['contentSha256']==sha(package.parent/e['resource']['path'])
   assert e['resource']['unavailable'] is None and e['attribution']=='RESOURCE_CALL_NOT_UNIQUE_SCENE_REFERRER'
   assert e['texture']==dict(width=64,height=64,mipLevel=0,colorSpace='srgb')
 assert live['requests'][-1]['reply']['status']=='CLOSED' and live['requests'][-1]['reply']['data']['teardownComplete'] is True
audit_live(live)
negative=[]
for name,which in [('payload-bytes','gpu'),('dropped-event','gpu'),('resource-hash','live'),('owner-context','live'),('normal-teardown','live')]:
 value=copy.deepcopy(gpu if which=='gpu' else live)
 if name=='payload-bytes':value['records'][0]['events'][0]['payloadBytes']+=1
 elif name=='dropped-event':value['records'][0]['events'].pop()
 elif name=='resource-hash':next(s for s in value['samples'] if s['events'])['events'][0]['resource']['contentSha256']='0'*64
 elif name=='owner-context':value['samples'][0]['context']['sourceSession']='obsolete'
 else:value['requests'][-1]['reply']['data']['teardownComplete']=False
 try:(audit_gpu if which=='gpu' else audit_live)(value)
 except AssertionError:negative.append(name)
 else:raise AssertionError('Corrupt evidence accepted: '+name)

guard_text=(ROOT/next(p for p in data['guard']['artifacts'] if p.endswith('output.log'))).read_text()
guard_directory=guard_text.strip().split('; ')[-1];guard_path=Path(guard_directory)/'result.json';guard=read(guard_path)
assert guard['status']=='PASS' and len(guard['cases'])==4 and all(c['status']=='PASS' for c in guard['cases'])
assert not guard['failures'] and not guard['skips'] and not guard['changedInputs']
bind(guard_path)
for p,h in guard['hashes'].items():bind(Path(p),h)
docs=[Path('docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json'),Path('docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json'),Path('docs/ENGINE-FRAMEWORK-WORKFLOW.md')]
status,assembly=map(read,docs[:2]);before_status,before_assembly=copy.deepcopy(status),copy.deepcopy(assembly)
assert 'currentStaticUploadEvents' not in status
prior_ref=status['currentPlayerDiagnosticCommandsV9']['sourceNavigationAudit'];bind(Path(prior_ref['path']),prior_ref['sha256'])
protected=read(Path(prior_ref['path']))['protected']
for p,h in protected.items():bind(Path(p),h)
contract=Path('docs/design/R17-STATIC-UPLOAD-EVENTS-v1.json');bind(contract);bind(Path(__file__))
assert baseline['hashes'][str(ROOT/contract)]==sha(contract)
out=Path(tempfile.mkdtemp(prefix='native-audit-',dir=BASE))
for p in docs:(out/('before-'+p.name)).write_bytes((ROOT/p).read_bytes())
limits=['Static native control9 only; host/MCP/GUI and current-source navigation for static resource claims remain pending.',
 'Ordinary indexed window verifies standalone textures. Mesh/GLB/mip/material calls use actual GPU offscreen fixture with explicit unavailable scene source; no ordinary indexed mesh-window claim.',
 'Resources may have multiple scene referrers. No unique object/component, embedded array index or causal field is invented. Attempt context is not resource import time or GPU completion.',
 'Mesh instance/dynamic material, controller/dynamic geometry, internal defaults, UI raster and other uploads remain uncovered.',
 'Actual post-upload capture I/O failure exercised; surface deferral only controlled and not claimed as new actual surface evidence.',
 'Numerical observer overhead, memory calibration, inherited isolated type/schema failures, R16/R18 and full qualification remain unfinished; second physical audio device remains deferred.']
failures=[]
for directory,reason in [('gpu-dpj3bcvv','New GLB fixture lacked explicit metallic factor; existing admission correctly rejected it.'),('gpu-vpo0e9cb','New GLB fixture lacked required normals; existing admission correctly rejected it.'),('live-itptgq01','Probe requested64 reads with25ms intervals under120-frame automatic smoke close; window ended after32 samples, all empty, before explicit close. Corrected to ordinary window with30s watchdog and explicit close; same fixture,64 reads and cadence retained, no forced uploads.')]:
 p=BASE/directory/'result.json';assert read(p)['status']=='FAIL';bind(p)
 for artifact in p.parent.iterdir():
  if artifact.is_file():bind(artifact)
 failures.append(dict(**ref(p),reason=reason))
audit=dict(identity='r17-static-upload-native-audit/1',status='SCOPED_NATIVE_STATIC_UPLOAD_CALLS_VERIFIED',contract=ref(contract),baseline=ref(baseline_path),evidence={k:ref(p) for k,p in paths.items()},gpu=ref(gpu_path),guard=ref(guard_path),prior=prior_ref,
 counts=dict(playerCases=len(current),playerPassed=sum(s=='ok' for s in current.values()),playerIgnored=sum(s.startswith('ignored') for s in current.values()),preservedOriginalCases=479,preservedDedicatedTestFiles=len(preserved),actualGpuScenarios=14,originalGpuTests=2,materialAoImages=27,ordinaryWindowSamples=64,ordinaryWindowEvents=sum(len(s['events']) for s in live['samples'])),
 corruptionControls=negative,preservedFailures=failures,hashes=bindings,protected=protected,limitations=limits,qualification='NOT_RUN',formalAdmission=False)
write(out/'audit.json',audit)
entry=dict(status=audit['status'],contract=ref(contract),audit=ref(out/'audit.json'),implementation='NATIVE_STATIC_RESOURCE_CPU_CALLS_ONLY',remaining=limits,qualification='NOT_RUN',formalAdmission=False)
status['currentStaticUploadEvents']=entry;assembly['references']['staticUploadEvents']=entry
port=copy.deepcopy(status['currentPlayerDiagnosticCommandsV9'])
port['remaining'][0]='Sprite host/GUI interface only. Static resource CPU upload calls now have separate native control9 evidence; static host/MCP/GUI delivery and mesh-instance/material/controller/other categories remain unfinished.'
status['currentPlayerDiagnosticCommandsV9']=port;assembly['references']['playerDiagnosticCommandsV9']=port
note='静态上传control/9已接入真实调用点：普通纹理、GLB逐mip纹理、网格顶点和导入材质参数；原control/8精灵接口保留。真实GPU14场景检查冷/热、共享、内容修订、释放重载、新设备、上传后失败和借用几何排除；默认/观察像素与工作量一致。普通SDK纹理切换窗口64次读取绑定编译来源并正常关闭。新GLB夹具先后因金属度/法线缺失被既有准入拒绝；窗口探针首轮撞上120帧自动退出，修正为普通启动+30秒看门狗+主动关闭，保持同夹具/64读取/25ms间隔，失败保留。资源不冒充唯一对象/字段或GPU完成；静态宿主/MCP/GUI、其他类别及完整资格仍待完成，正式33/48不变。'
assembly['remainingWork']['system-resource-cost-attribution']+=' '+note
for case in assembly['cases']:
 if case['id'] in ['P88-02-C1','P88-02-C3','P88-02-C4']:case['reconciliation']+=' '+note
status['next']='继续静态上传control/9的严格宿主/MCP交付和当前资源源码校验/工作台展示；后续覆盖网格实例、动态材质、控制器等实际上传类别与观察扰动资格。保留R16正式依赖和R18待验收，第二真实音频设备继续暂缓。'
write(docs[1],assembly);status['currentOriginalCaseAssembly']['sha256']=sha(docs[1]);write(docs[0],status)
workflow=(ROOT/docs[2]).read_text();heading,newline,rest=workflow.partition('\n');line='2026-10-13 R17静态资源上传：'+note+' 见[独立审核](../'+(out/'audit.json').relative_to(ROOT).as_posix()+')。'
(ROOT/docs[2]).write_text(heading+newline+'\n'+line+'\n'+rest,encoding='utf8',newline='\n')
actual,mapped=map(read,docs[:2]);actual.pop('currentStaticUploadEvents');actual['currentPlayerDiagnosticCommandsV9']=before_status['currentPlayerDiagnosticCommandsV9'];actual['next']=before_status['next'];actual['currentOriginalCaseAssembly']=before_status['currentOriginalCaseAssembly'];assert actual==before_status
mapped['references'].pop('staticUploadEvents');mapped['references']['playerDiagnosticCommandsV9']=before_assembly['references']['playerDiagnosticCommandsV9'];mapped['remainingWork']=before_assembly['remainingWork']
for case,old in zip(mapped['cases'],before_assembly['cases'],strict=True):
 if case['id'] in ['P88-02-C1','P88-02-C3','P88-02-C4']:assert case['reconciliation']==old['reconciliation']+' '+note;case['reconciliation']=old['reconciliation']
assert mapped==before_assembly
for p,h in protected.items():assert sha(p)==h
write(out/'registration.json',dict(audit=entry['audit'],docs={str(p):sha(p) for p in docs},protected=protected,qualification='NOT_RUN',formalAdmission=False))
print(json.dumps({'audit':entry['audit'],'status':entry['status'],'counts':audit['counts']}))
