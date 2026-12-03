"""Audit actual material calls and register scoped evidence without formal admission."""
import copy
import hashlib
import json
from pathlib import Path
import sys
import tempfile

ROOT=Path(__file__).resolve().parents[2]
BASE=ROOT/'artifacts/engine-functional/r17-controller-material-upload'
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

assert len(sys.argv)==7,'full gpu build regression live current selection result paths'
paths=dict(zip(['full','gpu','build','regression','live','selection'],map(Path,sys.argv[1:]),strict=True))
paths['guard']=ROOT/'artifacts/r10-architecture/P68-01/run-yoTJdZ/result.json'
records={};bindings={}
for key,p in paths.items():
 d=read(p);assert d['status']=='PASS' and not any(d.get(k) for k in ['changedInputs','failures','skips','error']),key
 for field in ['hashes','artifacts','artifactHashes','binaries']:
  for source,h in d.get(field,{}).items():assert sha(source)==h,(key,source);bindings[source]=h
 for c in d.get('cases',[]):
  assert c['status'] in ['PASS','ok'] or c['status'].startswith('ignored'),(key,c)
  if 'log' in c:assert sha(c['log'])==c['sha256']
 records[key]=d;bindings[str(p)]=sha(p);print(json.dumps(dict(verified=key)),flush=True)

prior_path=ROOT/'artifacts/engine-functional/r17-controller-upload-events/native-audit-dwzuws4g/audit.json'
prior=read(prior_path);original=ROOT/prior['evidence']['full']['path'];assert sha(original)==prior['evidence']['full']['sha256']
old=read(original);full=records['full']['cases'];by_name={c['name']:c['status'] for c in full}
assert len(old['cases'])==492 and len(full)==495
assert sum(c['status']=='ok' for c in full)==370 and sum(c['status'].startswith('ignored') for c in full)==125
for c in old['cases']:assert by_name[c['name']]==c['status'],c['name']
preserved=[]
for p,h in old['hashes'].items():
 if p.endswith('_tests.rs'):assert sha(p)==h,p;preserved.append(ref(p))
assert len(records['gpu']['cases'])==1 and records['gpu']['cases'][0]['status']=='ok'
assert len(records['regression']['cases'])==5 and all(c['status']=='PASS' for c in records['regression']['cases'])
assert len(records['guard']['cases'])==4 and all(c['status']=='PASS' for c in records['guard']['cases'])

baseline_path=BASE/'baseline-_b09_2u7/result.json';baseline=read(baseline_path)
assert [c['status'] for c in baseline['cases']]==['FAIL','PASS'] and [c['exitCode'] for c in baseline['cases']]==[1,0]
assert 'PLAYER_CONTROL_SELECTION' in (baseline_path.parent/'control-12/stderr.jsonl').read_text(encoding='utf8')
for p,frozen in baseline['sourceSnapshots'].items():assert sha(frozen)==baseline['hashes'][p]
main_key=next(p for p in baseline['sourceSnapshots'] if p.replace('\\','/').endswith('crates/player/src/main.rs'))
marker='#[cfg(test)]\nmod tests {'
assert Path(main_key).read_text(encoding='utf8').split(marker)[-1]==Path(baseline['sourceSnapshots'][main_key]).read_text(encoding='utf8').split(marker)[-1]
for c,version in zip(records['selection']['cases'],[2,1],strict=True):
 assert c['status']=='PASS' and c['exitCode']==0 and not c.get('terminatedByProbe') and not c['readerErrors']
 assert c['sample']['data']['format']==f'native-player-controller-upload-events/{version}'
 assert c['requests'][-1]['reply']['data']['teardownComplete']
checker_failure=BASE/'live-h6xoc7uf/result.json';failed_live=read(checker_failure)
assert failed_live['status']=='FAIL' and failed_live['forcedCleanup'] and len(failed_live['samples'])==512
assert 'controller-material-texture' in failed_live['error']
failed_actor=checker_failure.parent/'check-r17-controller-material-live.before.py'
actor_key=next(p for p in failed_live['hashes'] if p.replace('\\','/').endswith('scripts/engine/check-r17-controller-material-live.py'))
assert sha(failed_actor)==failed_live['hashes'][actor_key]

gpu_path=next(p for p in records['gpu']['artifacts'] if p.endswith('observations.json'));gpu=read(gpu_path)
def verify_gpu(d):
 assert d['pixelsEqual'] and d['visiblePixels']>100
 cold=d['cold'];events=cold['events'];assert cold['format']=='native-player-controller-upload-events/2'
 assert cold['complete'] and cold['droppedEvents']==0 and cold['unattributedEvents']==0
 assert len(events)==8 and sum(e['payloadBytes'] for e in events)==200
 for space in ['srgb','linear']:
  mips=[e for e in events if e.get('texture',{}).get('colorSpace')==space]
  assert [e['payloadBytes'] for e in mips]==[64,16,4]
  assert [e['texture']['mipLevel'] for e in mips]==[0,1,2]
  assert all(e['payloadBytes']==e['texture']['width']*e['texture']['height']*4 for e in mips)
 assert len([e for e in events if e['category']=='controller-material-settings' and e['payloadBytes']==16])==2
 assert d['failedAfterCalls']['events']==events and d['failedAfterCalls']['outcome']=='FAILED'
 assert d['invalidReference']['events']==[] and d['invalidReference']['outcome']=='FAILED'
 assert d['replacementDevice']['events']==events and d['replacementDevice']['context']['deviceGeneration']==2
 assert len(d['changedMaterialContent']['events'])==8
 assert d['changedMaterialContent']['events'][0]['resources'][0]['contentSha256']!=events[0]['resources'][0]['contentSha256']
 for report in [cold,d['changedMaterialContent']]:
  for e in report['events']:
   assert e['resources'][0]['resource']=='mesh:material-test' and e['instanceId'] is None
   assert not any(k in e for k in ['actor','part','group','slot','row','buffer','image','material','channel','index'])
verify_gpu(gpu)
folder=Path(gpu_path).parent
assert (folder/'normal.png').read_bytes()==(folder/'observed.png').read_bytes()
assert (folder/'revised.png').read_bytes()!=(folder/'observed.png').read_bytes()
assert sha(folder/'mesh.glb')==gpu['cold']['events'][0]['resources'][0]['contentSha256']
assert sha(folder/'revised.glb')==gpu['changedMaterialContent']['events'][0]['resources'][0]['contentSha256']

def verify_live(d):
 assert d['status']=='PASS' and not d['forcedCleanup'] and not d['readerErrors'] and d['exitCode']==0
 assert len(d['samples'])==512
 events=[e for s in d['samples'] for e in s['events']]
 assert {'controller-palette','controller-weights','controller-material-settings'}<={e['category'] for e in events}
 settings=[e for e in events if e['category']=='controller-material-settings'];assert len(settings)==4 and all(e['payloadBytes']==16 for e in settings)
 for s in d['samples']:
  assert s['format']=='native-player-controller-upload-events/2' and s['complete'] and s['droppedEvents']==0 and s['unattributedEvents']==0
  assert len(s['events'])<=256 and s['maxReturnedBytes']==524288 and len(json.dumps(s,separators=(',',':')).encode())<=524288
  assert s['timing']=='CPU_API_CALLS_NOT_GPU_COMPLETION' and s['context']['sourceSession'].startswith('session:')
 for e in events:
  if e['category'] in ['controller-palette','controller-weights']:assert e['payloadBytes']==(1024 if e['category']=='controller-palette' else 16)
  assert not any(k in e for k in ['actor','part','group','slot','row','buffer','firstCorner'])
 assert d['rows'][-1]['reply']['status']=='CLOSED' and d['rows'][-1]['reply']['data']['teardownComplete']
 return events
events=verify_live(records['live'])
raw=[json.loads(s) for s in (paths['live'].parent/'requests.jsonl').read_text(encoding='utf8').splitlines()]
assert raw==records['live']['rows']
assert [r['reply']['data'] for r in raw if r['reply']['status']=='CONTROLLER_UPLOADS_OBSERVED']==records['live']['samples']
negatives=[]
for mode in ['lost-sample','forced-close','truncated','wrong-bytes','missing-material']:
 d=copy.deepcopy(records['live'])
 if mode=='lost-sample':d['samples'].pop()
 elif mode=='forced-close':d['forcedCleanup']=True
 elif mode=='truncated':d['samples'][0]['complete']=False
 elif mode=='missing-material':
  for s in d['samples']:s['events']=[e for e in s['events'] if e['category']!='controller-material-settings']
 else:next(e for s in d['samples'] for e in s['events'] if e['category']=='controller-palette')['payloadBytes']=1
 try:verify_live(d)
 except AssertionError:negatives.append(mode)
 else:raise AssertionError(mode)
for mode in ['wrong-mip','lost-partial-failure','false-pixel-parity']:
 d=copy.deepcopy(gpu)
 if mode=='wrong-mip':d['cold']['events'][0]['payloadBytes']=1
 elif mode=='lost-partial-failure':d['failedAfterCalls']['events']=[]
 else:d['pixelsEqual']=False
 try:verify_gpu(d)
 except AssertionError:negatives.append(mode)
 else:raise AssertionError(mode)

protected=read(ROOT/'artifacts/engine-functional/r17-controller-upload-workbench/workbench-audit-wo0yejxh/audit.json')['protected']
for p,h in protected.items():assert sha(p)==h,p
limitations=[
 'Native control12/events2 only. Current Studio session12 selects control11/events1; v2 host/MCP/Workbench delivery remains pending and old validators must not accept new events implicitly.',
 'Controlled actual GPU fixture covers five imported texture uses sharing two color-space mip chains, settings, pixel parity, changed model content and replacement device. Ordinary SDK9 window covers actual cold settings and hot palette/weights; it does not establish textured controller-window coverage or physical device-loss recovery.',
 'CPU call bytes are not GPU completion, VRAM, causal authoring changes or unique material/image/draw attribution. Internal/default/UI and other uploads, complete cost and numeric qualification remain incomplete.',
 'Original492 cases/results and test sources preserved. Current495 has370 pass/125 ignore; six applicable ignored GPU cases pass separately, other119 remain unaccepted. Fixed512 reads and bounded reports are not history completeness, observer overhead, latency or memory qualification.',
 'Formal33/48 and original48tasks/192cases unchanged. R16 dependency, second physical audio deferral, memory calibration and R17/R18 whole-round qualification remain unresolved.'
]
out=Path(tempfile.mkdtemp(prefix='native-audit-',dir=BASE))
docs=[ROOT/'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json',ROOT/'docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json',ROOT/'docs/ENGINE-FRAMEWORK-WORKFLOW.md']
for p in docs:(out/('before-'+p.name)).write_bytes(p.read_bytes())
status,assembly=map(read,docs[:2]);before_status,before_assembly=copy.deepcopy(status),copy.deepcopy(assembly)
assert 'currentControllerMaterialUploadNative' not in status
audit=dict(identity='r17-controller-material-native-audit/2',status='SCOPED_NATIVE_CONTROLLER_MATERIAL_UPLOAD_VERIFIED',contract=ref(ROOT/'docs/design/R17-CONTROLLER-MATERIAL-UPLOAD-v2.json'),prior=ref(prior_path),evidence={k:ref(p) for k,p in paths.items()},selectionFailure=ref(baseline_path),
 implementationFailures=[ref(BASE/'unit-kx5a0u9a/result.json'),ref(BASE/'gpu-7939rkjs/result.json'),ref(checker_failure)],failureExplanation='Test model clone unsupported, corrected by decoding original bytes; textured fixture lacked explicit PBR selection and prepared tangents, corrected to admitted GLB contract. First live checker accidentally required textures in the scalar-material fixture and forced cleanup after512 reads. Corrected only the added texture requirement to match the frozen ordinary-settings versus separate textured-GPU scope; palette/weight/settings and normal-close assertions retained. Product admission unchanged; original failure logs and sources retained.',
 originalTests=ref(original),preservedTestSources=preserved,auditNegativeControls=negatives,rawLiveLogs={p.name:ref(p) for p in paths['live'].parent.glob('*.jsonl')},
 counts=dict(full=495,passed=370,ignored=125,explicitGpuCases=6,unacceptedIgnores=119,texturedColdCalls=8,texturedColdBytes=200,ordinaryMaterialCalls=4,ordinaryMaterialBytes=64,liveReads=512,liveEvents=len(events),livePayloadBytes=sum(e['payloadBytes'] for e in events),normalCloses=3,dependencyGuardCases=4),
 visualInspection='Individually inspected observed.png and revised.png from gpu-29720-1791902013622261700; visible green triangle. Exact normal/observed equality and revised difference verified from file bytes.',
 dimensions=dict(functionalSafety='SCOPED_NATIVE_MATERIAL_CALLS_VERIFIED',workloadCapacity='BOUNDED_REPORT_AND_DEDUP_CALLS_VERIFIED_NOT_FULL_QUALIFICATION',performanceQualification='NOT_RUN',diagnostics='PARTIAL_UPLOAD_CATEGORIES_VERIFIED'),hashes=bindings,protected=protected,limitations=limitations,recorder=ref(Path(__file__)),qualification='NOT_RUN',formalAdmission=False)
write(out/'audit.json',audit)
entry=dict(status=audit['status'],contract=audit['contract'],audit=ref(out/'audit.json'),remaining=limitations,qualification='NOT_RUN',formalAdmission=False)
status['currentControllerMaterialUploadNative']=entry;assembly['references']['controllerMaterialUploadNative']=entry
note='控制器材质原生上传control12/events2已覆盖实际纹理mip和16字节设置调用，旧control1至11保持原范围。真实GPU纹理五种用途共享两组色彩空间mip链共8次200字节，观察开关像素一致，内容变更、失败保留与设备重建通过；普通SDK9窗口512次读取覆盖4次64字节冷材质设置及热矩阵/权重并正常关闭。495项Player中370通过125忽略，6项GPU另行通过，119忽略不验收；原492身份/结果保留。宿主/MCP/GUI新版交付、内部/UI类别及数值资格仍待完成，正式33/48不变。'
assembly['remainingWork']['system-resource-cost-attribution']+=' '+note
for case in assembly['cases']:
 if case['id']=='P88-02-C1':case['reconciliation']+=' '+note
status['next']='继续控制器材质events2显式宿主/MCP/Workbench交付及内部/UI等未覆盖成本归因，再推进完整数值资格。保持R16正式依赖、第二真实音频暂缓、48任务192案例与正式33/48。'
write(docs[1],assembly);status['currentOriginalCaseAssembly']['sha256']=sha(docs[1]);write(docs[0],status)
head,sep,rest=docs[2].read_text(encoding='utf8').partition('\n');docs[2].write_text(head+sep+'\n2026-10-13 R17控制器材质原生上传：'+note+' 见[独立审核](../'+(out/'audit.json').relative_to(ROOT).as_posix()+')。\n'+rest,encoding='utf8',newline='\n')
actual,mapped=map(read,docs[:2]);actual.pop('currentControllerMaterialUploadNative')
for key in ['next','currentOriginalCaseAssembly']:actual[key]=before_status[key]
assert actual==before_status
mapped['references'].pop('controllerMaterialUploadNative');mapped['remainingWork']=before_assembly['remainingWork']
for case,old_case in zip(mapped['cases'],before_assembly['cases'],strict=True):
 if case['id']=='P88-02-C1':assert case['reconciliation']==old_case['reconciliation']+' '+note;case['reconciliation']=old_case['reconciliation']
assert mapped==before_assembly
for p,h in protected.items():assert sha(p)==h
write(out/'registration.json',dict(audit=entry['audit'],docs={str(p):sha(p) for p in docs},protected=protected,formalAdmission=False))
print(json.dumps(dict(audit=entry['audit'],counts=audit['counts'],formalAdmission=False)),flush=True)
