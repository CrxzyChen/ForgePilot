"""Verify current native/host/Workbench linkage without promoting formal cases."""
import copy,hashlib,json,tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2];BASE=ROOT/'artifacts/engine-functional';WORK=BASE/'r17-animation-static-delivery';CACHE={}
def read(p):return json.loads(Path(p).read_text(encoding='utf8'))
def sha(p):
 p=Path(p).resolve();s=p.stat();key=(str(p),s.st_size,s.st_mtime_ns)
 if key not in CACHE:
  with p.open('rb') as f:CACHE[key]=hashlib.file_digest(f,'sha256').hexdigest()
 return CACHE[key]
def ref(p):
 p=Path(p).resolve();return {'path':p.relative_to(ROOT).as_posix(),'sha256':sha(p)}
def write(p,v):Path(p).write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
bindings={}
def verify(d,fields=('hashes','artifactHashes')):
 for field in fields:
  for p,h in d.get(field,{}).items():assert sha(p)==h,p;bindings[str(Path(p).resolve())]=h
paths={'commands':BASE/'R17/animation-static-command/run-4FO3OQ/result.json','privateMcp':BASE/'R17/animation-static-command/run-0WkohF/result.json','workbench':BASE/'R17/animation-static-workbench/run-3jh0Oz/result.json','checks':WORK/'checks-ldlljgrk/result.json'}
records={}
for name,p in paths.items():
 d=read(p);assert d['status']=='PASS' and not d.get('changedInputs') and not d.get('failures') and not d.get('skips'),name
 verify(d);records[name]=d;bindings[str(p)]=sha(p)
 print(json.dumps({'verified':name}),flush=True)
def raw(d):return read(next(p for p in d['artifactHashes'] if p.endswith('observations.json')))
command_rows=raw(records['commands'])+raw(records['privateMcp'])
assert {r['entry'] for r in command_rows}=={'human-service','source-mcp','packaged-mcp'} and len(command_rows)==3
for row in command_rows:
 assert row['status']=='PASS' and not row.get('error') and 1<=len(row['samples'])<=64
 assert row['start']['value']['version']=='native-player-diagnostic-session/15'
 assert len(row['events'])==8 and sum(e['payloadBytes'] for e in row['events'])==92224
 assert len({e['resource']['path'] for e in row['events']})==4
 assert len(row['receipts'])==8 and row['closedReceipts']==row['receipts'] and len(row['rejections'])==8
 assert row['closedChanged']['error']['code']=='PLAYER_STATIC_UPLOAD_SOURCE_STALE'
 assert row['oldOwner']['error']['code']=='PLAYER_DIAGNOSTIC_SESSION_STALE' and row['oldVersion']['error']['code']=='PLAYER_DIAGNOSTIC_VERSION'
 for receipt in row['receipts']:
  assert receipt['assetKind']=='mesh' and receipt['scope']=='CURRENT_RESOURCE_BYTES_NOT_EVENT_AUTHENTICATION_OR_REFERRER_PROOF'
  assert sha(Path(row['root'])/receipt['target']['resource']['path'])==receipt['contentSha256']
 for key in ['stop','finalStop']:
  close=row[key]['value'];assert close['graceful'] and not close['forced'] and close['exitCode']==0 and close['closeWitness']['teardownComplete']
gui_rows=raw(records['workbench']);assert len(gui_rows)==1;gui=gui_rows[0]
assert gui['status']=='PASS' and not gui.get('error') and gui['applicationExit']=={'code':0,'signal':None} and not gui['cleanup']
assert gui['sourceUnchanged'] and gui['unrelatedDirtyBufferPreserved'] and gui['tabSnapshotRetained'] and gui['projectCloseRetired']
assert gui['reopened']['state']=='IDLE' and gui['reopened']['sessionId'] is None
assert len(gui['records'])==8 and len(gui['verifiedViews'])==8 and len(gui['closedVerifiedViews'])==2 and len(gui['changedInputsRejected'])==8
assert gui['stopped']['graceful'] and not gui['stopped']['forced'] and gui['stopped']['exitCode']==0 and gui['stopped']['closeWitness']['teardownComplete']
assert all(v['readonly'] and len(v['preview'].splitlines())==16 for v in gui['verifiedViews']+gui['closedVerifiedViews'])
assert {v['category'] for v in gui['verifiedViews']}=={'static-mesh-vertices','static-mesh-material-settings'}
checks=records['checks'];assert len(checks['cases'])==4 and len(checks['reused']['cases'])==4
for c in checks['cases']+checks['reused']['cases']:assert c['status']=='PASS' and c['exitCode']==0 and sha(c['log'])==c['sha256'];bindings[c['log']]=c['sha256']
old_checks=read(checks['reused']['path']);assert sha(checks['reused']['path'])==checks['reused']['sha256'];verify(old_checks,('hashes',))
assert len(old_checks['hashes'])==checks['reused']['exactUnchangedInputs']==3793
prepared_path=WORK/'prepared-eycEJ1/prepared.json';prepared=read(prepared_path);assert not prepared['installed'] and not prepared['activeClientReplaced'];verify(prepared,('sources','copied','hashes'))
native_path=BASE/'r17-animation-static-upload/native-audit-mlauzgyb/audit.json';native=read(native_path)
assert sha(native_path)=='1f992ab5dbd4a2c9356a23bf070df74133121e8fb05b9b83de9a0d71a775684f';verify(native,('hashes','protected'))
binary=ROOT/'target/debug/ai-game-player.exe'
for p in [Path(prepared['applicationRoot'])/d/'ai-game-player.exe' for d in ['bin','target/debug']]:assert sha(p)==sha(binary)
failure_path=BASE/'R17/animation-static-command/run-09NpGc/result.json';failure=read(failure_path)
assert failure['status']=='FAIL' and len(failure['cases'])==2 and all(c['status']=='FAIL' and "reading 'source'" in c['error'] for c in failure['cases'])
failed_source=failure_path.parent/'failed-harness.mjs';key=next(p for p in failure['hashes'] if p.endswith('check-r17-animation-static-command.mjs'));assert sha(failed_source)==failure['hashes'][key]
previous_gui=BASE/'R17/animation-static-workbench/run-KYl6A2/result.json';old_gui=read(previous_gui);assert old_gui['status']=='PASS'
pre_scroll=previous_gui.parent/'pre-scroll-harness.mjs';key=next(p for p in old_gui['hashes'] if p.endswith('check-r17-animation-static-workbench.mjs'));assert sha(pre_scroll)==old_gui['hashes'][key]
for p,h in native['protected'].items():assert sha(p)==h
docs=[ROOT/'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json',ROOT/'docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json',ROOT/'docs/ENGINE-FRAMEWORK-WORKFLOW.md'];status,assembly=map(read,docs[:2]);before_status,before_assembly=copy.deepcopy(status),copy.deepcopy(assembly)
assert 'currentAnimationStaticDelivery' not in status and len(assembly['cases'])==24 and all(c['mappingStatus']=='STATIC_MAPPING_NOT_RUN' for c in assembly['cases'])
out=Path(tempfile.mkdtemp(prefix='delivery-audit-',dir=WORK))
for p in docs:(out/('before-'+p.name)).write_bytes(p.read_bytes())
limits=[
 'Current session15/control14/static-events1 immutable animation prototype delivery is verified on the same native binary through human commands, source MCP, private application MCP and real Workbench. Existing protocol and product code unchanged. Actual ordinary fixture proves vertices/material settings; embedded textured prototypes remain actual GPU evidence from the parent, not an ordinary textured animation window claim.',
 'Three command journeys each captured8calls and16 running/closed receipts with9 changed-byte rejections and2 normal closes. One final Workbench journey captured8calls, opened8verified GLB views, rejected8 changed inputs, reverified2closed views and preserved an unrelated unsaved script.7 explicit normal-close witnesses plus GUI project-owned process/scratch retirement. The previous GUI behavior pass had an offscreen table screenshot; final screenshot is scrolled into view and inspected. Earlier run is retained but not added to final counts.',
 'First new command harness failed two entries because it used nonexistent manifest.resources.source; actual8calls had already arrived. Failed source preserved, corrected to current resource_catalog; no product admission relaxed.4 new script checks passed;4 prior UI/type/lint checks reused only after3793inputs and tool/log hashes matched. Current native dependency guard and Player tests come from the parent native audit; old native guard is not reused.',
 'CPU API bytes are not GPU completion, total memory, unique actor/referrer or authenticated event origin. Read windows and closed source revalidation are bounded observations, not exhaustive lifetime capture. Raw GLB preview is not model decoding. Nonselected/dynamic animation sites, other uninstrumented uploads, observer overhead and full workload/capacity/performance qualification remain pending.',
 'R16 memory/P65-02 limitations, formal R16 dependency, second physical audio DEFERRED_NOT_RUN and R18 closure remain. Formal33/48, original48tasks192cases and24R17 STATIC_MAPPING_NOT_RUN cases unchanged. No installation or active-client replacement.'
]
counts={'commandJourneys':3,'commandReads':sum(len(r['samples']) for r in command_rows),'commandStaticCalls':24,'verifiedReceipts':48,'commandChangedSourceRejections':27,'guiJourneys':1,'guiReads':gui['staticReadCount'],'guiStaticCalls':8,'guiVerifiedViews':8,'guiClosedVerifiedViews':2,'guiChangedInputRejections':8,'normalCloseWitnesses':7,'projectCloseRetirements':1,'newHarnessChecks':4,'reusedUnchangedChecks':4,'matchedPriorInputs':3793}
audit={'identity':'r17-animation-static-delivery-audit/1','status':'SCOPED_ANIMATION_STATIC_HOST_MCP_WORKBENCH_DELIVERY_VERIFIED','nativeParent':ref(native_path),'contract':ref(ROOT/'docs/design/R17-ANIMATION-STATIC-DELIVERY-v1.json'),'evidence':{k:ref(p) for k,p in paths.items()},'preparedApplication':ref(prepared_path),'harnessFailure':ref(failure_path),'failedHarnessSource':ref(failed_source),'initialGuiPassWithOffscreenTable':ref(previous_gui),'initialGuiSource':ref(pre_scroll),'screensInspected':[ref(p) for p in records['workbench']['artifactHashes'] if p.endswith('.png')],'counts':counts,'hashes':bindings,'protected':native['protected'],'recorder':ref(Path(__file__)),'limitations':limits,'qualification':'NOT_RUN','formalAdmission':False}
write(out/'audit.json',audit);entry={'status':audit['status'],'contract':audit['contract'],'audit':ref(out/'audit.json'),'remaining':limits,'qualification':'NOT_RUN','formalAdmission':False}
status['currentAnimationStaticDelivery']=entry;assembly['references']['animationStaticDelivery']=entry
note='动画静态原型已完成当前二进制宿主/MCP/Workbench交付：人工命令、源码MCP、独立应用MCP各捕获8次真实上传，合计48份运行/关闭来源回执、27次变化拒绝；真实工作台打开8份核验GLB预览、拒绝8次变化、关闭后复核2份并保留未保存脚本。7次正常关闭及项目所有进程/临时目录清理通过，截图已检查；4项新脚本检查及3793输入完全匹配的4项既有UI/类型检查通过。没有新增协议或产品代码；其他成本、观察扰动和完整资格仍待完成，正式33/48不变。'
assembly['remainingWork']['system-resource-cost-attribution']+=' '+note
for c in assembly['cases']:
 if c['id'] in ['P88-02-C1','P88-02-C3','P88-02-C4']:c['reconciliation']+=' '+note
status['next']='核对当前SDK可达的剩余未观测上传调用并补齐必要成本，再推进观察器开销与完整工作量/容量/性能资格；保留R16依赖、第二真实音频暂缓、48任务192案例和正式33/48。'
write(docs[1],assembly);status['currentOriginalCaseAssembly']['sha256']=sha(docs[1]);write(docs[0],status)
heading,newline,rest=docs[2].read_text(encoding='utf8').partition('\n');docs[2].write_text(heading+newline+'\n2026-10-14 R17动画静态原型交付：'+note+' 见[交付审核](../'+(out/'audit.json').relative_to(ROOT).as_posix()+')。\n'+rest,encoding='utf8')
actual,mapped=map(read,docs[:2]);actual.pop('currentAnimationStaticDelivery')
for k in ['next','currentOriginalCaseAssembly']:actual[k]=before_status[k]
assert actual==before_status
mapped['references'].pop('animationStaticDelivery');mapped['remainingWork']=before_assembly['remainingWork']
for c,old in zip(mapped['cases'],before_assembly['cases'],strict=True):
 if c['id'] in ['P88-02-C1','P88-02-C3','P88-02-C4']:assert c['reconciliation']==old['reconciliation']+' '+note;c['reconciliation']=old['reconciliation']
assert mapped==before_assembly
for p,h in native['protected'].items():assert sha(p)==h
write(out/'registration.json',{'audit':entry['audit'],'docs':{str(p):sha(p) for p in docs},'protected':native['protected'],'formalAdmission':False})
print(json.dumps({'audit':entry['audit'],'counts':counts}))
