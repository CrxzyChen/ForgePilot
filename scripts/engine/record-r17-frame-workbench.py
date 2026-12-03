"""Register bounded Workbench and private MCP evidence without formal admission."""
import copy, hashlib, json, re, tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2];BASE=ROOT/'artifacts/engine-functional';WORK=BASE/'r17-frame-upload-workbench'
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
paths={k:BASE/f'R17/{task}/run-{run}/result.json' for k,task,run in [('gui','frame-gui-controls','AXrM6Y'),('controller','frame-controller-gui-regressions','WCKfXk'),('workbench','frame-workbench','rB85mG'),('privateMcp','frame-private-mcp','g5cCaA'),('discovery','frame-tool-discovery','nPmPQo')]}
paths['checks']=WORK/'checks-90yxy1hv/result.json'
records={};bindings={}
for name,p in paths.items():
 d=read(p);assert d['status']=='PASS' and not d.get('failures') and not d.get('skips') and not d.get('changedInputs'),name
 assert all(c['status']=='PASS' for c in d['cases']),name
 for field in ['hashes','artifactHashes']:
  for q,h in d.get(field,{}).items():assert sha(q)==h,(name,q);bindings[q]=h
 for c in d['cases']:
  if 'log' in c:assert sha(c['log'])==c['sha256'];bindings[c['log']]=c['sha256']
 records[name]=d;bindings[str(p)]=sha(p);print(json.dumps(dict(verified=name)),flush=True)
for k,n in [('gui',18),('controller',27)]:
 assert len(records[k]['cases'])==1;inner=records[k]['cases'][0]['details'];assert inner['status']=='PASS' and len(inner['cases'])==n and len({c['id'] for c in inner['cases']})==n and all(c['status']=='PASS' for c in inner['cases'])
assert len(records['workbench']['cases'])==2 and len(records['privateMcp']['cases'])==2 and len(records['discovery']['cases'])==2 and len(records['checks']['cases'])==5
prepared_path=WORK/'prepared-tUKEsN/prepared.json';prepared=read(prepared_path);assert not prepared['installed'] and not prepared['activeClientReplaced']
for field in ['sources','copied','hashes']:
 for p,h in prepared[field].items():assert sha(p)==h;bindings[p]=h
guard_log=next(c['log'] for c in records['checks']['cases'] if c['id']=='actual-dependency-guard');guard_path=Path(re.search(r'PASS P68-01: 4/4 actual cases; (.+)',Path(guard_log).read_text()).group(1).strip())/'result.json';guard=read(guard_path)
assert guard['status']=='PASS' and len(guard['cases'])==4 and not guard['failures'] and not guard['skips'] and not guard['changedInputs']
for field in ['hashes','artifactHashes']:
 for p,h in guard.get(field,{}).items():assert sha(p)==h;bindings[p]=h
def raw(key):return read(next(p for p in records[key]['artifactHashes'] if p.endswith('observations.json')))
ui,mcp=raw('workbench'),raw('privateMcp');assert {r['id'] for r in ui}=={'controller','ui2'} and {r['id'] for r in mcp}=={'controller','ui2'}
counts=dict(controlledFrameCases=18,inheritedControllerCases=27,workbenchJourneys=2,workbenchReads=0,workbenchEvents=0,workbenchImageCalls=0,workbenchGlyphCalls=0,privateMcpJourneys=2,privateMcpReads=0,privateMcpEvents=0,normalWitnessedCloses=0,projectRetirements=0,discoverySurfaces=2,dependencyGuard=4)
for j in ui:
 assert j['status']=='PASS' and j['sourceUnchanged'] and j['tabSnapshotRetained'] and j['projectCloseRetired'] and not j['cleanup'] and j['applicationExit']=={'code':0,'signal':None}
 assert j['started']['version']=='native-player-diagnostic-session/14' and j['started']['state']=='RUNNING' and j['reopened']['state']=='IDLE' and j['reopened']['sessionId'] is None
 s=j['stopped'];assert s['state']=='CLOSED' and s['graceful'] and not s['forced'] and s['exitCode']==0 and s['closeWitness']['teardownComplete']
 assert j['before']['runtime']==j['afterDiagnostic']['runtime'];assert not Path(j['scratch']).exists()
 counts['normalWitnessedCloses']+=1;counts['projectRetirements']+=1;counts['workbenchReads']+=j['frameReadCount'];counts['workbenchEvents']+=len(j['records']);counts['workbenchImageCalls']+=sum(r['category']=='ui-image-texture' for r in j['records']);counts['workbenchGlyphCalls']+=sum(r['category']=='ui-glyph-texture' for r in j['records'])
 if j['id']=='ui2':assert any(r['category']=='ui-glyph-texture' for r in j['records'])
for j in mcp:
 assert j['status']=='PASS' and j['entry']=='packaged-mcp' and len(j['samples'])==512
 start=j['start']['value'];last=0
 assert start['version']=='native-player-diagnostic-session/14' and start['state']=='RUNNING'
 for v in j['samples']:
  s=v['sample'];d=s['data'];c=d['context'];assert v['sessionId']==start['sessionId'] and s['owner']==start['playerOwner'] and v['projectRevision']==start['projectRevision']
  assert s['protocol']=='native-player-control/13' and s['status']=='FRAME_UPLOADS_OBSERVED' and d['format']=='native-player-frame-upload-events/1' and d['complete'] and d['droppedEvents']==0 and d['qualification']=='NOT_EVALUATED'
  assert c['renderAttempt']>last;last=c['renderAttempt'];counts['privateMcpReads']+=1;counts['privateMcpEvents']+=len(d['events'])
 for key in ['stop','finalStop']:
  s=j[key]['value'];assert s['state']=='CLOSED' and s['graceful'] and not s['forced'] and s['exitCode']==0 and s['closeWitness']['teardownComplete'];counts['normalWitnessedCloses']+=1
 for key,code in [('stale','PLAYER_DIAGNOSTIC_SESSION_STALE'),('closed','PLAYER_DIAGNOSTIC_SESSION_CLOSED'),('oldOwner','PLAYER_DIAGNOSTIC_SESSION_STALE'),('oldVersion','PLAYER_DIAGNOSTIC_VERSION')]:assert j[key]['error']['code']==code
 assert j['oldController']['value']['sample']['data']['format']=='native-player-controller-upload-events/2'
assert counts['privateMcpReads']==1024 and counts['normalWitnessedCloses']==6 and counts['projectRetirements']==2
baseline=BASE/'R17/frame-gui-controls/run-dzZqEU/result.json';before=read(baseline);assert before['status']=='FAIL'
baseline_raw=read(next(p for p in before['artifactHashes'] if p.endswith('observations.json')));assert 'Missing explicit manual frame upload action' in baseline_raw['error']
for p,snapshot in before['sourceSnapshots'].items():assert sha(baseline.parent/snapshot)==before['hashes'][p]
failures=[baseline,BASE/'R17/frame-gui-controls/run-i7XDBG/result.json',WORK/'checks-6_8ch2k1/result.json'];assert all(read(p)['status']=='FAIL' for p in failures)
prior_path=BASE/'r17-player-diagnostic-commands-v14/host-audit-m9x4bel4/audit.json';prior=read(prior_path)
for p,h in prior['protected'].items():assert sha(p)==h
docs=[ROOT/'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json',ROOT/'docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json',ROOT/'docs/ENGINE-FRAMEWORK-WORKFLOW.md'];status,assembly=map(read,docs[:2]);before_status,before_assembly=copy.deepcopy(status),copy.deepcopy(assembly)
assert 'currentFrameUploadWorkbench' not in status and len(assembly['cases'])==24 and all(c['mappingStatus']=='STATIC_MAPPING_NOT_RUN' for c in assembly['cases'])
out=Path(tempfile.mkdtemp(prefix='workbench-audit-',dir=WORK))
for p in docs:(out/('before-'+p.name)).write_bytes(p.read_bytes())
limits=['Verified Workbench session14 display and private application MCP; image/font/engine identities are not current-file verification, unique draw or causal authoring attribution. Verified UI image file navigation remains pending; no invented paths.', 'Actual UI2 window image/glyph calls are included; selected-animation derived uploads, construction before request and other uninstrumented upload positions remain uncovered.', 'Controlled256 rows and sequential read batches validate state/bounds only. Observer overhead, memory and latency/workload qualification, R16 dependency and R18 closure remain pending. Second physical audio DEFERRED_NOT_RUN; formal33/48 and original48tasks192cases unchanged.']
visual=[WORK/'gui-acTqpD/frame-normal.png',WORK/'gui-acTqpD/frame-minimum-150.png',WORK/'run-cyLA93/controller-0/actual-frame-upload-events.png',WORK/'run-cyLA93/controller-1/actual-frame-upload-events.png']
audit=dict(identity='r17-frame-upload-workbench-audit/1',status='SCOPED_FRAME_UPLOAD_WORKBENCH_AND_PRIVATE_MCP_VERIFIED',prior=ref(prior_path),contract=ref(ROOT/'docs/design/R17-FRAME-UPLOAD-WORKBENCH-v1.json'),prepared=ref(prepared_path),evidence={k:ref(p) for k,p in paths.items()},actualDependencyGuard=ref(guard_path),failures=list(map(ref,failures)),counts=counts,visualInspection=dict(status='INSPECTED',images=list(map(ref,visual)),finding='Normal and260px150percent content readable; local48/32percent column widths avoid fragmented call labels. Actual controller frame uniforms and UI2 font/image identity visible in unchanged Studio shell.'),hashes=bindings,protected=prior['protected'],recorder=ref(Path(__file__)),limitations=limits,qualification='NOT_RUN',formalAdmission=False)
write(out/'audit.json',audit);entry=dict(status=audit['status'],contract=audit['contract'],audit=ref(out/'audit.json'),remaining=limits,qualification='NOT_RUN',formalAdmission=False)
status['currentFrameUploadWorkbench']=entry;assembly['references']['frameUploadWorkbench']=entry
note=f"帧上传Workbench已显式选择会话14：受控Electron18项与继承控制器27项、普通控制器/UI2两条真实应用路径通过；{counts['workbenchEvents']}条实际调用记录与标签页恢复、2次项目关闭退役验证。独立应用MCP1024次读取、{counts['privateMcpEvents']}条调用、源码/独立工具发现通过；合计6次有凭据正常关闭。常规和260px/150%截图已检查，类型/lint/UI/实际依赖守卫通过。UI图片当前文件核验定位及其他上传/数值资格仍未完成；正式33/48不变。"
assembly['remainingWork']['system-resource-cost-attribution']+=' '+note
for c in assembly['cases']:
 if c['id'] in ['P88-02-C1','P88-02-C3','P88-02-C4']:c['reconciliation']+=' '+note
status['next']='继续UI图片的当前目录/字节核验定位与缺失成本归因，覆盖所选动画派生和其他未计量上传，再推进观察器与完整数值资格；保留R16依赖、第二真实音频暂缓、原始48任务192案例和正式33/48。'
write(docs[1],assembly);status['currentOriginalCaseAssembly']['sha256']=sha(docs[1]);write(docs[0],status)
heading,newline,rest=docs[2].read_text(encoding='utf8').partition('\n');docs[2].write_text(heading+newline+'\n2026-10-14 R17帧上传Workbench：'+note+' 见[独立审核](../'+(out/'audit.json').relative_to(ROOT).as_posix()+')。\n'+rest,encoding='utf8')
actual,mapped=map(read,docs[:2]);actual.pop('currentFrameUploadWorkbench')
for k in ['next','currentOriginalCaseAssembly']:actual[k]=before_status[k]
assert actual==before_status
mapped['references'].pop('frameUploadWorkbench');mapped['remainingWork']=before_assembly['remainingWork']
for c,old in zip(mapped['cases'],before_assembly['cases'],strict=True):
 if c['id'] in ['P88-02-C1','P88-02-C3','P88-02-C4']:assert c['reconciliation']==old['reconciliation']+' '+note;c['reconciliation']=old['reconciliation']
assert mapped==before_assembly
for p,h in prior['protected'].items():assert sha(p)==h
write(out/'registration.json',dict(audit=entry['audit'],docs={str(p):sha(p) for p in docs},protected=prior['protected'],formalAdmission=False))
print(json.dumps(dict(audit=entry['audit'],counts=counts)))
