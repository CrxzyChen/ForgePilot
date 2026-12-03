"""Register scoped Workbench session15 evidence, preserving formal round status."""
import copy, hashlib, json, re, tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
BASE=ROOT/'artifacts/engine-functional'; WORK=BASE/'r17-animation-source-workbench'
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
 'controls':BASE/'R17/animation-source-gui/run-0DsC4b/result.json',
 'animation':BASE/'R17/animation-source-workbench/run-hlClgD/result.json',
 'image':BASE/'R17/animation-image-workbench/run-LFuKzm/result.json',
 'bytes':BASE/'R17/animation-resource-bytes/run-IJbTtU/result.json',
 'document':BASE/'R17/animation-resource-document/run-vuiyEH/result.json',
 'checks':WORK/'checks-nccefh30/result.json'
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
for name,path in paths.items():verify(name,path,{'checks':5,'bytes':4,'document':19}.get(name,1))
guard_log=next(c['log'] for c in records['checks']['cases'] if c['id']=='actual-dependency-guard')
guard_path=Path(re.search(r'PASS P68-01: 4/4 actual cases; (.+)',Path(guard_log).read_text(encoding='utf8')).group(1).strip())/'result.json'
verify('actualDependencyGuard',guard_path,4)
controls=records['controls']['cases'][0]['details']['cases']
assert len(controls)==34 and all(c['status']=='PASS' for c in controls)
assert {'session15-manual-only256-records','thirteen-categories-cpu-meaning','derived-identities-labels-and-source-boundary','unknown-animation-no-guessed-file','session14-retains-events1','minimum260px150percent','wrong-format-rejected','mismatched-cache-cleared','busy-late-read-project-retirement'}.issubset({c['id'] for c in controls})
byte_details=records['bytes']['cases'];assert byte_details[0]['details']['busyRejections']==11 and byte_details[1]['details']['json']==4194304 and byte_details[1]['details']['mesh']==67108864 and byte_details[1]['details']['oneByteOverRejected']
assert byte_details[3]['details']==dict(normalCloses=2,closedHistory=True,replacedDuringRead=True,disposedDuringRead=True)
assert records['document']['cases'][-2]['details']['invalidReceipts']==24 and records['document']['cases'][-1]['details']['incompleteUtf8TailOmitted']
failed_checks=WORK/'checks-gqk9c9xm/result.json';assert read(failed_checks)['status']=='FAIL'
for name in ['check-r17-animation-resource-bytes.mjs','check-r17-animation-source-workbench.mjs']:
 p=ROOT/'scripts/engine'/name;assert sha(failed_checks.parent/('before-'+name))==read(failed_checks)['hashes'][str(p)]
prepared_path=WORK/'prepared-Eulf4u/prepared.json';prepared=read(prepared_path)
assert not prepared['installed'] and not prepared['activeClientReplaced']
for field in ['sources','copied','hashes']:
 for p,h in prepared[field].items():assert sha(p)==h,p;bindings[p]=h
def raw(name):return read(next(p for p in records[name]['artifactHashes'] if p.endswith('observations.json')))
counts=dict(byteCases=4,documentCases=19,invalidReceipts=24,ownerByteReadNormalCloses=2,controlledCases=len(controls),realWorkbenchJourneys=0,manualFrameReads=0,actualFrameCalls=0,derivedCalls=0,normalWitnessedCloses=0,projectRetirements=0,unchangedSourceProjects=0,actualDependencyGuardCases=4)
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
  assert '查看文件时将重新核验' in j['uploadText'];counts['derivedCalls']+=len(j['derived'])
  assert j['unrelatedDirtyBufferPreserved'] and len(j['changedInputsRejected'])==4
  assert j['badOwner']['error']['code']=='PLAYER_DIAGNOSTIC_SESSION_STALE' and j['badProject']['error']['code']=='WORKSPACE_CHANGED'
  assert j['verifiedViews']==j['closedVerifiedViews']
  for role,view in j['verifiedViews'].items():
   path=root/view['path'];data=path.read_bytes();assert sha(path)==view['hash']
   assert '只读' in view['text'] and ('动画源文件' if role=='animation' else '动画网格依赖') in view['text']
   expected=data[:65536].decode('utf8',errors='ignore') if role=='animation' else '\n'.join(f'{offset:08x}  '+' '.join(f'{b:02x}' for b in data[offset:min(offset+16,256)]) for offset in range(0,min(len(data),256),16))
   assert view['preview']==expected

 else:
  assert all(j[k] for k in ['changedImageRejected','exactImagePixels','realUnrelatedDirtyBufferPreserved','closedImageReverified'])
  image=j['image'];assert image['path']=='assets/neutral-ui.png' and image['width']==image['height']==16
  assert image['declaredHash']==j['claim']['resourceHash']==sha(root/image['path'])
  assert len(image['pixels'])==1024
  for y in range(16):
   for x in range(16):assert image['pixels'][(y*16+x)*4:(y*16+x+1)*4]==(([255,0,0,255] if y<8 else [0,0,255,255]) if x<8 else ([0,255,0,255] if y<8 else [255,255,255,255]))
baseline_path=BASE/'R17/animation-source-gui/run-yFL7eF/result.json';baseline=read(baseline_path)
assert baseline['status']=='FAIL' and len(baseline['cases'])==1
for p,snapshot in baseline['sourceSnapshots'].items():assert sha(baseline_path.parent/snapshot)==baseline['hashes'][p]
for p,h in baseline['artifactHashes'].items():assert sha(p)==h
baseline_raw=read(next(p for p in baseline['artifactHashes'] if p.endswith('observations.json')))
assert baseline_raw['status']=='FAIL' and 'Missing explicit animation file action' in baseline_raw['error']
prior_path=BASE/'r17-animation-upload-source/source-host-audit-vofr0_pk/audit.json';prior=read(prior_path)
assert sha(prior_path)=='0f6d229907f9f4fb1048297133da4eeaa1ef6fe239e529e5616b25e192c371aa'
for p,h in prior['reusedNativeHashes'].items():assert sha(p)==h,p
for p,h in prior['protected'].items():assert sha(p)==h,p
docs=[ROOT/'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json',ROOT/'docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json',ROOT/'docs/ENGINE-FRAMEWORK-WORKFLOW.md']
status,assembly=map(read,docs[:2]);old_status,old_assembly=copy.deepcopy(status),copy.deepcopy(assembly)
assert 'currentAnimationSourceWorkbench' not in status and len(assembly['cases'])==24 and all(c['mappingStatus']=='STATIC_MAPPING_NOT_RUN' for c in assembly['cases'])
out=Path(tempfile.mkdtemp(prefix='workbench-audit-',dir=WORK))
for p in docs:(out/('before-'+p.name)).write_bytes(p.read_bytes())
limits=[
 'Session15 known animation events expose animation-source JSON and mesh raw-file actions; full current mapping and both files are reverified at opening. The new byte IPC explicitly captures project and session ownership; closed history is permitted, replaced or disposed owners fail. Original image navigation is preserved.',
 '34 actual Electron controls,19 actual Workbench callback/document cases and4 byte cases passed. Two private full-app journeys verify actual raw animation/mesh previews and inherited UI-image navigation; changed files and stale project/session requests fail, unrelated dirty buffers and normal retirement remain intact.',
 'JSON/OBJ displays at most64KiB, GLB at most256 raw bytes; hashes cover the entire detached selected file. Current source membership and raw-byte display do not establish decoder validity, uploaded-buffer hashes, causal edits or unique referrers. Byte-bound fixtures are not capacity/performance qualification.',
 'Animation static prototypes, nonselected animation and other uninstrumented uploads, observer overhead and full workload/capacity/performance qualification remain pending. Preserve R16 memory dependency, P65-02 inherited failures, second physical audio DEFERRED_NOT_RUN, R18 closure, original48tasks192cases and formal33/48. No installation or active-client replacement.'
]
screenshots=[ref(p) for name in ['controls','animation','image'] for p in records[name]['artifactHashes'] if p.endswith('.png')]
audit=dict(identity='r17-animation-source-workbench-audit/1',status='SCOPED_ANIMATION_SOURCE_WORKBENCH_VERIFIED',prior=ref(prior_path),contract=ref(ROOT/'docs/design/R17-ANIMATION-SOURCE-WORKBENCH-v1.json'),prepared=ref(prepared_path),evidence={k:ref(p) for k,p in paths.items()},actualDependencyGuard=ref(guard_path),baseline=ref(baseline_path),baselineInterpretation='The actual pre-edit Electron panel displayed animation identities but lacked the required file action. Its failed assertion and production source snapshots are retained.',counts=counts,failedChecks=ref(failed_checks),failureInterpretation='Lint detected a duplicate local variable and an unused fixture variable in the new tests; both were corrected with prior source copies retained. Original test files and assertions were preserved.',screenshots=screenshots,visualReview='Inspected real animation JSON and mesh hex views, plus normal/260px150percent controls. Fixed adjacent action spacing using the existing dependency-action grammar; long identities remain inside the scrollable table. Existing Studio tokens preserved.',hashes=bindings,reusedNativeHashes=prior['reusedNativeHashes'],protected=prior['protected'],recorder=ref(Path(__file__)),limitations=limits,qualification='NOT_RUN',formalAdmission=False)
write(out/'audit.json',audit);entry=dict(status=audit['status'],contract=audit['contract'],audit=ref(out/'audit.json'),remaining=limits,qualification='NOT_RUN',formalAdmission=False)
status['currentAnimationSourceWorkbench']=entry;assembly['references']['animationSourceWorkbench']=entry
note='动画源文件Workbench已交付：已知动画记录可查看重新核验的动画JSON或网格原始字节，字节入口绑定项目和session15。34项实际Electron控件、19项打开函数/文档检查、4组字节边界与所有者检查通过；真实应用双角色视图逐字节比对、4种文件变更拒绝、旧会话/错误项目拒绝、未保存脚本及关闭历史复核通过，图片查看回归通过。2条应用旅程正常关闭并回收项目，类型/lint/UI合同/实际依赖守卫通过。其他上传和完整资格仍待完成，正式33/48不变。'
assembly['remainingWork']['system-resource-cost-attribution']+=' '+note
for c in assembly['cases']:
 if c['id'] in ['P88-02-C1','P88-02-C3','P88-02-C4']:c['reconciliation']+=' '+note
status['next']='继续补齐动画静态原型和其他未覆盖上传的实际记录及交付，然后推进观察器开销与完整工作量/容量/性能资格；保留R16依赖、第二真实音频暂缓、48任务192案例和正式33/48。'
write(docs[1],assembly);status['currentOriginalCaseAssembly']['sha256']=sha(docs[1]);write(docs[0],status)
heading,newline,rest=docs[2].read_text(encoding='utf8').partition('\n');docs[2].write_text(heading+newline+'\n2026-10-14 R17动画源文件Workbench：'+note+' 见[界面审核](../'+(out/'audit.json').relative_to(ROOT).as_posix()+')。\n'+rest,encoding='utf8')
actual,mapped=map(read,docs[:2]);actual.pop('currentAnimationSourceWorkbench')
for k in ['next','currentOriginalCaseAssembly']:actual[k]=old_status[k]
assert actual==old_status
mapped['references'].pop('animationSourceWorkbench');mapped['remainingWork']=old_assembly['remainingWork']
for c,old in zip(mapped['cases'],old_assembly['cases'],strict=True):
 if c['id'] in ['P88-02-C1','P88-02-C3','P88-02-C4']:assert c['reconciliation']==old['reconciliation']+' '+note;c['reconciliation']=old['reconciliation']
assert mapped==old_assembly
for p,h in prior['protected'].items():assert sha(p)==h
write(out/'registration.json',dict(audit=entry['audit'],docs={str(p):sha(p) for p in docs},protected=prior['protected'],formalAdmission=False))
print(json.dumps(dict(audit=entry['audit'],counts=counts)))
