"""Register scoped Workbench session15 evidence, preserving formal round status."""
import copy, hashlib, json, re, tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
BASE=ROOT/'artifacts/engine-functional'; WORK=BASE/'r17-animation-upload-workbench'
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
paths={
 'controls':BASE/'R17/animation-gui-controls/run-rvNqPG/result.json',
 'animation':BASE/'R17/animation-workbench/run-yL8WPm/result.json',
 'image':BASE/'R17/animation-image-workbench/run-Y1xUrg/result.json',
 'checks':WORK/'checks-9j6_dsmg/result.json'
}
records={};bindings={}
def verify(name,path,count):
 d=read(path);assert d['status']=='PASS' and not d.get('failures') and not d.get('skips') and not d.get('changedInputs'),name
 assert len(d['cases'])==count and all(c['status']=='PASS' for c in d['cases']),name
 for field in ['hashes','artifactHashes']:
  for p,h in d.get(field,{}).items():assert sha(p)==h,(name,p);bindings[p]=h
 for c in d['cases']:
  if 'log' in c:assert sha(c['log'])==c['sha256'];bindings[c['log']]=c['sha256']
 records[name]=d;bindings[str(path)]=sha(path);print(json.dumps(dict(verified=name)),flush=True)
for name,path in paths.items():verify(name,path,5 if name=='checks' else 1)
guard_log=next(c['log'] for c in records['checks']['cases'] if c['id']=='actual-dependency-guard')
guard_path=Path(re.search(r'PASS P68-01: 4/4 actual cases; (.+)',Path(guard_log).read_text(encoding='utf8')).group(1).strip())/'result.json'
verify('actualDependencyGuard',guard_path,4)
controls=records['controls']['cases'][0]['details']['cases']
assert len(controls)==28 and all(c['status']=='PASS' for c in controls)
assert {'session15-manual-only256-records','thirteen-categories-cpu-meaning','derived-identities-labels-and-source-boundary','unknown-animation-no-guessed-file','session14-retains-events1','minimum260px150percent','wrong-format-rejected','mismatched-cache-cleared','busy-late-read-project-retirement'}.issubset({c['id'] for c in controls})
prepared_path=WORK/'prepared-UtTMoq/prepared.json';prepared=read(prepared_path)
assert not prepared['installed'] and not prepared['activeClientReplaced']
for field in ['sources','copied','hashes']:
 for p,h in prepared[field].items():assert sha(p)==h,p;bindings[p]=h
def raw(name):return read(next(p for p in records[name]['artifactHashes'] if p.endswith('observations.json')))
counts=dict(controlledCases=len(controls),realWorkbenchJourneys=0,manualFrameReads=0,actualFrameCalls=0,derivedCalls=0,normalWitnessedCloses=0,projectRetirements=0,unchangedSourceProjects=0,actualDependencyGuardCases=4)
for name in ['animation','image']:
 rows=raw(name);assert len(rows)==1
 j=rows[0];assert j['status']=='PASS' and j['applicationExit']==dict(code=0,signal=None) and not j['cleanup']
 assert j['started']['state']=='RUNNING' and j['started']['version']=='native-player-diagnostic-session/15'
 assert j['disposeStarted']['sessionId']!=j['started']['sessionId'] and j['disposeStarted']['version']==j['started']['version']
 assert j['tabSnapshotRetained'] and j['projectCloseRetired'] and j['sourceUnchanged'] and not Path(j['scratch']).exists()
 stop=j['stopped'];assert stop['state']=='CLOSED' and stop['graceful'] and not stop['forced'] and stop['exitCode']==0 and stop['closeWitness']['teardownComplete']
 assert j['reopened']['state']=='IDLE' and j['reopened']['sessionId'] is None
 assert j['before']['runtime']==j['afterNavigation']['runtime']==j['afterDiagnostic']['runtime']
 counts['realWorkbenchJourneys']+=1;counts['manualFrameReads']+=j['frameReadCount'];counts['actualFrameCalls']+=len(j['records']);counts['normalWitnessedCloses']+=1;counts['projectRetirements']+=1;counts['unchangedSourceProjects']+=1
 root=Path(j['root']);manifest=read(root/'scripts/runtime.json');assert manifest['version']=='game-project/10'
 if name=='animation':
  assert len(j['derived'])==12 and len(j['records'])==15
  source=read(root/'animations/source.animation.json');resources={m['id']:m for m in read(root/manifest['resource_catalog'])['resources']}
  for codes in j['derived']:
   skin=next(s for s in source['skins'] if codes[1]=='蒙皮 · '+s['id']);mesh=resources[skin['meshResourceId']]
   assert codes==['动画 · '+source['animationId'],'蒙皮 · '+skin['id'],'网格 · '+mesh['id'],'动画源 SHA-256 · '+sha(root/'animations/source.animation.json'),'网格 SHA-256 · '+sha(root/mesh['projectPath'])]
  assert {'animation-skin-vertices','animation-skin-palette','animation-original-attributes'}.issubset({r['category'] for r in j['records']})
  assert '当前文件尚未核验' in j['uploadText'];counts['derivedCalls']+=len(j['derived'])
 else:
  assert all(j[k] for k in ['changedImageRejected','exactImagePixels','realUnrelatedDirtyBufferPreserved','closedImageReverified'])
  image=j['image'];assert image['path']=='assets/neutral-ui.png' and image['width']==image['height']==16
  assert image['declaredHash']==j['claim']['resourceHash']==sha(root/image['path'])
  assert len(image['pixels'])==1024
  for y in range(16):
   for x in range(16):assert image['pixels'][(y*16+x)*4:(y*16+x+1)*4]==(([255,0,0,255] if y<8 else [0,0,255,255]) if x<8 else ([0,255,0,255] if y<8 else [255,255,255,255]))
baseline_path=BASE/'R17/animation-gui-controls/run-qFWtvS/result.json';baseline=read(baseline_path)
assert baseline['status']=='FAIL' and len(baseline['cases'])==1
for p,snapshot in baseline['sourceSnapshots'].items():assert sha(baseline_path.parent/snapshot)==baseline['hashes'][p]
for p,h in baseline['artifactHashes'].items():assert sha(p)==h
baseline_raw=read(next(p for p in baseline['artifactHashes'] if p.endswith('observations.json')))
assert baseline_raw['status']=='FAIL' and 'frame-uploads' in baseline_raw['error']
assert next(c for c in baseline_raw['calls'] if c['command'].endswith('.start'))['input']['version']=='native-player-diagnostic-session/14'
prior_path=BASE/'r17-player-diagnostic-commands-v15/host-audit-2gyd35sb/audit.json';prior=read(prior_path)
assert sha(prior_path)=='f983e0842145b586692b717d0249067b35fb767d619b6b6b5287448e6d109e4a'
for p,h in prior['reusedNativeHashes'].items():assert sha(p)==h,p
for p,h in prior['protected'].items():assert sha(p)==h,p
docs=[ROOT/'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json',ROOT/'docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json',ROOT/'docs/ENGINE-FRAMEWORK-WORKFLOW.md']
status,assembly=map(read,docs[:2]);old_status,old_assembly=copy.deepcopy(status),copy.deepcopy(assembly)
assert 'currentAnimationUploadWorkbench' not in status and len(assembly['cases'])==24 and all(c['mappingStatus']=='STATIC_MAPPING_NOT_RUN' for c in assembly['cases'])
out=Path(tempfile.mkdtemp(prefix='workbench-audit-',dir=WORK))
for p in docs:(out/('before-'+p.name)).write_bytes(p.read_bytes())
limits=[
 'Workbench explicitly starts session15/events2 and preserves session14/events1. Twenty-eight controlled Electron cases and two private full-app journeys cover animation identity presentation, image verification inheritance and lifecycle; no installation or active-client replacement.',
 'Rendered animation/source/skin/mesh identities match fixture admission inputs; source and mesh SHA256 are not uploaded-buffer hashes or current authored-file verification. Animation current-file lookup remains pending; the UI deliberately exposes no guessed animation path.',
 'One actual request-window capture contains12 selected-animation calls in the ordinary SDK10 fixture. Diagnostics are not exhaustive frame coverage, observer-overhead measurement, capacity acceptance or performance qualification.',
 'Animation static prototypes, nonselected animation and other uninstrumented uploads, observer overhead and full workload/capacity/performance qualification remain pending. Preserve R16 memory dependency, P65-02 inherited failures, second physical audio DEFERRED_NOT_RUN, R18 closure, original48tasks192cases and formal33/48.'
]
screenshots=[ref(p) for name in ['controls','animation','image'] for p in records[name]['artifactHashes'] if p.endswith('.png')]
audit=dict(identity='r17-animation-upload-workbench-audit/1',status='SCOPED_SESSION15_WORKBENCH_VERIFIED',prior=ref(prior_path),contract=ref(ROOT/'docs/design/R17-ANIMATION-UPLOAD-WORKBENCH-v1.json'),prepared=ref(prepared_path),evidence={k:ref(p) for k,p in paths.items()},actualDependencyGuard=ref(guard_path),baseline=ref(baseline_path),baselineInterpretation='The unchanged original panel requested session14 and could not perform the required session15 manual frame read. Source snapshots and raw IPC calls retain this failure.',counts=counts,screenshots=screenshots,visualReview='Inspected actual animation identity table and controlled normal/260px at150percent screenshots: source/mesh labels and hashes remain wrapped inside the scrollable table without page overflow. Existing Studio tokens preserved.',hashes=bindings,reusedNativeHashes=prior['reusedNativeHashes'],protected=prior['protected'],recorder=ref(Path(__file__)),limitations=limits,qualification='NOT_RUN',formalAdmission=False)
write(out/'audit.json',audit);entry=dict(status=audit['status'],contract=audit['contract'],audit=ref(out/'audit.json'),remaining=limits,qualification='NOT_RUN',formalAdmission=False)
status['currentAnimationUploadWorkbench']=entry;assembly['references']['animationUploadWorkbench']=entry
note='Workbench已显式接入session15/events2，保留session14/events1；28项实际Electron控件检查和2条隔离应用旅程通过。真实动画帧15次调用含12次派生上传，身份与源/网格哈希逐项匹配；图片文件变更拒绝、像素、未保存脚本和关闭后复核回归通过。2次有凭据正常关闭、2次项目回收/重开通过；类型、lint、UI合同和实际依赖守卫通过。动画当前文件定位、其他上传及完整资格仍待完成，正式33/48不变。'
assembly['remainingWork']['system-resource-cost-attribution']+=' '+note
for c in assembly['cases']:
 if c['id'] in ['P88-02-C1','P88-02-C3','P88-02-C4']:c['reconciliation']+=' '+note
status['next']='继续动画派生上传的当前源文件核验定位，补齐动画静态原型和其他未覆盖上传，再推进观察器开销与完整工作量/容量/性能资格；保留R16依赖、第二真实音频暂缓、48任务192案例和正式33/48。'
write(docs[1],assembly);status['currentOriginalCaseAssembly']['sha256']=sha(docs[1]);write(docs[0],status)
heading,newline,rest=docs[2].read_text(encoding='utf8').partition('\n');docs[2].write_text(heading+newline+'\n2026-10-14 R17动画上传Workbench：'+note+' 见[界面审核](../'+(out/'audit.json').relative_to(ROOT).as_posix()+')。\n'+rest,encoding='utf8')
actual,mapped=map(read,docs[:2]);actual.pop('currentAnimationUploadWorkbench')
for k in ['next','currentOriginalCaseAssembly']:actual[k]=old_status[k]
assert actual==old_status
mapped['references'].pop('animationUploadWorkbench');mapped['remainingWork']=old_assembly['remainingWork']
for c,old in zip(mapped['cases'],old_assembly['cases'],strict=True):
 if c['id'] in ['P88-02-C1','P88-02-C3','P88-02-C4']:assert c['reconciliation']==old['reconciliation']+' '+note;c['reconciliation']=old['reconciliation']
assert mapped==old_assembly
for p,h in prior['protected'].items():assert sha(p)==h
write(out/'registration.json',dict(audit=entry['audit'],docs={str(p):sha(p) for p in docs},protected=prior['protected'],formalAdmission=False))
print(json.dumps(dict(audit=entry['audit'],counts=counts)))
