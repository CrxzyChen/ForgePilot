"""Register scoped native prototype evidence; preserve formal task/case status."""
import copy, hashlib, json, re, tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
BASE=ROOT/'artifacts/engine-functional'
WORK=BASE/'r17-animation-static-upload'
CACHE={}
def read(p):return json.loads(Path(p).read_text(encoding='utf8'))
def sha(p):
 p=Path(p).resolve();s=p.stat();key=(str(p),s.st_size,s.st_mtime_ns)
 if key not in CACHE:
  with p.open('rb') as f:CACHE[key]=hashlib.file_digest(f,'sha256').hexdigest()
 return CACHE[key]
def ref(p):
 p=Path(p).resolve();return {'path':p.relative_to(ROOT).as_posix(),'sha256':sha(p)}
def write(p,v):Path(p).write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
paths={k:WORK/v/'result.json' for k,v in [
 ('gpu','gpu-djfyafjr'),('full','full-eqt0c6om'),('selectedRegression','selected-regression-r75yv2ng'),
 ('derivedRegression','derived-regression-wkksrxzt'),('staticRegression','static-regression-3k6fqtrc'),
 ('build','build-rglicl6p'),('guard','guard-qk3ilyws'),('live','live-cph9h69x')]}
records={};bindings={}
for name,p in paths.items():
 d=read(p);assert d['status']=='PASS' and not d.get('changedInputs') and not d.get('error') and not d.get('readerErrors'),name
 for field in ['hashes','artifacts','binaries']:
  for q,h in d.get(field,{}).items():assert sha(q)==h,(name,q);bindings[q]=h
 records[name]=d;bindings[str(p)]=sha(p)
 print(json.dumps({'verified':name}),flush=True)
old=read(BASE/'r17-animation-derived-upload/full-0g8mv2r3/result.json')
old_cases={c['name']:c['status'] for c in old['cases']};current={c['name']:c['status'] for c in records['full']['cases']}
assert len(old_cases)==501 and all(current[n]==s for n,s in old_cases.items())
assert len(current)==502 and sum(s=='ok' for s in current.values())==374 and sum(s.startswith('ignored') for s in current.values())==128
assert current['renderer_diagnostics::static_upload_activity_tests::static_upload_cancelled_or_expired_activity_never_fulfills_and_releases_slot']=='ok'
explicit=set()
for name in ['gpu','selectedRegression','derivedRegression','staticRegression']:
 cs=records[name]['cases'];assert len(cs)==1 and cs[0]['status']=='ok';explicit.add(cs[0]['name']);assert current[cs[0]['name']].startswith('ignored')
assert len(explicit)==4
# Original test sources and assertion bodies remain intact, including all ignores.
for tail in ['animation_upload_test.rs','static_upload_events_tests.rs','renderer_diagnostics.rs']:
 p=ROOT/'crates/player/src'/tail;assert sha(p)==old['hashes'][str(p)]
selected=ROOT/'crates/player/src/animation_selected_residency_test.rs'
original=selected.read_bytes().replace(b'\r\n',b'\n').replace(b'#[path="animation_prototype_upload_test.rs"]\nmod animation_prototype_upload_test;\n',b'')
# Previous source used CRLF on this checkout; compare both encodings without changing it.
assert old['hashes'][str(selected)] in {hashlib.sha256(original).hexdigest(),hashlib.sha256(original.replace(b'\n',b'\r\n')).hexdigest()}
baseline_path=WORK/'gpu-3ulxsqaq/result.json';baseline=read(baseline_path)
assert baseline['status']=='FAIL' and len(baseline['cases'])==1 and baseline['cases'][0]['status']=='FAILED'
for p,snapshot in baseline['sourceSnapshots'].items():assert sha(snapshot)==baseline['hashes'][p]
for p,h in baseline['artifacts'].items():assert sha(p)==h;bindings[p]=h
assert len(read(WORK/'gpu-3ulxsqaq/device/cold.json')['events'])==0
log=(WORK/'gpu-3ulxsqaq/output.log').read_text(encoding='utf8');assert 'left: 0' in log and 'right: 8' in log
gpu_path=WORK/'gpu-djfyafjr/device/observations.json';gpu=read(gpu_path)
expected={'cold':8,'sameTick':0,'held':0,'warmRefresh':0,'sourceRevision':0,'meshRevision':2,'invalid':0,'released':8,'recreated':8,'textured':8,'shared':0,'budget':0,'partialFailure':2}
assert gpu['status']=='PASS' and gpu['pixelParity'] and gpu['actualDeviceGeneration']==2
for k,n in expected.items():assert len(gpu[k]['events'])==n,k
assert gpu['partialFailure']['outcome']=='FAILED' and gpu['budget']['outcome']=='FAILED' and gpu['invalid']['outcome']=='FAILED'
assert gpu['textured']['unavailableResourceEvents']==8
assert all(e['resource']['path'] is None and e['resource']['contentSha256'] is None for e in gpu['textured']['events'])
# This original case does not print an artifact marker. Bind its actual outputs now.
selected_output=Path(records['selectedRegression']['environment']['AIGAME_SELECTED_RESIDENCY_OUTPUT'])
assert (selected_output/'selected-residency-gpu.json').is_file()
for p in selected_output.rglob('*'):
 if p.is_file():bindings[str(p.resolve())]=sha(p)
guard_path=ROOT/'artifacts/r10-architecture/P68-01/run-iCWPZR/result.json';guard=read(guard_path)
assert guard['status']=='PASS' and len(guard['cases'])==4 and not guard['failures'] and not guard['skips'] and not guard['changedInputs']
for p,h in guard['hashes'].items():assert sha(p)==h;bindings[p]=h
live=records['live'];assert len(live['samples'])==64 and live['exitCode']==0 and not live['forcedCleanup'] and live['prototypeCalls']==8
assert live['rows'][-1]['reply']['status']=='CLOSED' and live['rows'][-1]['reply']['data']['teardownComplete']
events=[e for s in live['samples'] for e in s['events']]
assert len(events)==8 and sum(e['payloadBytes'] for e in events)==92224
assert {e['category'] for e in events}=={'static-mesh-vertices','static-mesh-material-settings'}
assert len({e['resource']['path'] for e in events})==4
assert all(s['format']=='native-player-static-upload-events/1' and s['complete'] and s['droppedEvents']==0 and s['unavailableResourceEvents']==0 for s in live['samples'])
assert any(not s['events'] for s in live['samples'])
for p in paths['live'].parent.iterdir():
 if p.is_file():bindings[str(p)]=sha(p)
fixture_path=WORK/'fixture-CqILoE/fixture.json';fixture=read(fixture_path)
assert fixture['migration']['to']=='game-project/10' and fixture['actors']==32 and fixture['skins']==128 and fixture['staticDrawables']==512
prior_path=BASE/'r17-animation-source-workbench/workbench-audit-p58e_351/audit.json';prior=read(prior_path)
assert sha(prior_path)=='95e58ced1e41c386f2d3878f2ef9a1041e4c89e3e16119532c944499a3a5e505'
for p,h in prior['protected'].items():assert sha(p)==h
docs=[ROOT/'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json',ROOT/'docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json',ROOT/'docs/ENGINE-FRAMEWORK-WORKFLOW.md']
status,assembly=map(read,docs[:2]);before_status,before_assembly=copy.deepcopy(status),copy.deepcopy(assembly)
assert 'currentAnimationStaticUploads' not in status
assert len(assembly['cases'])==24 and all(c['mappingStatus']=='STATIC_MAPPING_NOT_RUN' for c in assembly['cases'])
out=Path(tempfile.mkdtemp(prefix='native-audit-',dir=WORK))
for p in docs:(out/('before-'+p.name)).write_bytes(p.read_bytes())
limits=[
 'Native static channel only: existing control9+ static events1 carries these calls; control14 frame events2 retains its static-prototype exclusion because it is a separate request channel. No new protocol/version, forced cache invalidation or polling. Host/MCP/Workbench require current-binary delivery refresh; earlier evidence retains its own revisions.',
 'CPU calls and submitted bytes are not GPU completion, total GPU memory, unique actor/part attribution or uploaded-buffer content hashes. Mesh paths/hashes identify verified published mesh bytes. Synthetic texture tests deliberately have unavailable identity. Controlled selected GPU fixture is not ordinary SDK admission; separate ordinary SDK10 window preserves512static/32actor/128skin topology.',
 'All three animation preparation callers forward verified mesh paths. Actual newly instrumented rendering coverage is selected animation. Node/nonselected dynamic upload families remain unmeasured; their original device ignores are not acceptance. Request windows are partial temporal coverage, not all frames or all128skin uploads.',
 'Original501 test identities/statuses and original test bodies preserved. Current374pass/128ignored; four explicit GPU cases passed separately,124 remaining ignored unaccepted. First actual GPU baseline recorded0 instead of8 calls. New synthetic fixture explicitly resized to2x2 before passing run; initial live harness used meshId instead of meshResourceId and failed before Player launch, preserved and corrected without product changes.',
 'Observer overhead, other uncovered upload costs, full workload/capacity/performance qualification, R16 memory/P65-02 and R18 closure remain pending. Second physical audio remains DEFERRED_NOT_RUN. Formal33/48, original48tasks192cases and R17 formal dependency unchanged.'
]
counts={'rustCases':502,'passed':374,'ignored':128,'originalCasesPreserved':501,'explicitGpuCases':4,'remainingUnacceptedIgnored':124,'gpuStaticCalls':expected,'liveReads':64,'liveStaticCalls':8,'liveStaticBytes':92224,'liveMeshSources':4,'liveDropped':0,'normalWitnessedCloses':1,'dependencyGuardCases':4}
audit={'identity':'r17-animation-static-upload-audit/1','status':'SCOPED_NATIVE_ANIMATION_STATIC_CPU_UPLOADS_VERIFIED','prior':ref(prior_path),'contract':ref(ROOT/'docs/design/R17-ANIMATION-STATIC-UPLOAD-v1.json'),'evidence':{k:ref(p) for k,p in paths.items()},'failureBaseline':ref(baseline_path),'harnessFailure':ref(WORK/'harness-failure-w5jxolho/result.json'),'fixture':ref(fixture_path),'actualDependencyGuard':ref(guard_path),'counts':counts,'hashes':bindings,'protected':prior['protected'],'recorder':ref(Path(__file__)),'limitations':limits,'qualification':'NOT_RUN','formalAdmission':False}
write(out/'audit.json',audit)
entry={'status':audit['status'],'contract':audit['contract'],'audit':ref(out/'audit.json'),'remaining':limits,'qualification':'NOT_RUN','formalAdmission':False}
status['currentAnimationStaticUploads']=entry;assembly['references']['animationStaticUploads']=entry
note='动画静态原型已接入原有静态上传events1通道：三个动画调用点传递已核验网格路径/哈希，缓存命中不记账。真实GPU验证冷8次、网格修订2次、释放/设备恢复各8次、纹理共享与部分失败，观察开关像素一致；普通SDK10完整规模64次读取捕获4网格8次共92224字节，正常关闭。原501测试身份/结果保留，现374通过128忽略，4项GPU另行通过。当前二进制的宿主/MCP/Workbench交付、其他未覆盖调用、观察成本与数值资格仍待完成；正式33/48不变。'
assembly['remainingWork']['system-resource-cost-attribution']+=' '+note
for c in assembly['cases']:
 if c['id'] in ['P88-02-C1','P88-02-C3','P88-02-C4']:c['reconciliation']+=' '+note
status['next']='刷新动画静态原型在现有静态通道的宿主/MCP/Workbench当前二进制交付，继续其他未覆盖上传，再推进观察器开销与完整工作量/容量/性能资格；保留R16依赖、第二真实音频暂缓、48任务192案例和正式33/48。'
write(docs[1],assembly);status['currentOriginalCaseAssembly']['sha256']=sha(docs[1]);write(docs[0],status)
heading,newline,rest=docs[2].read_text(encoding='utf8').partition('\n')
docs[2].write_text(heading+newline+'\n2026-10-14 R17动画静态原型上传：'+note+' 见[原生审核](../'+(out/'audit.json').relative_to(ROOT).as_posix()+')。\n'+rest,encoding='utf8')
actual,mapped=map(read,docs[:2]);actual.pop('currentAnimationStaticUploads')
for k in ['next','currentOriginalCaseAssembly']:actual[k]=before_status[k]
assert actual==before_status
mapped['references'].pop('animationStaticUploads');mapped['remainingWork']=before_assembly['remainingWork']
for c,old_case in zip(mapped['cases'],before_assembly['cases'],strict=True):
 if c['id'] in ['P88-02-C1','P88-02-C3','P88-02-C4']:assert c['reconciliation']==old_case['reconciliation']+' '+note;c['reconciliation']=old_case['reconciliation']
assert mapped==before_assembly
for p,h in prior['protected'].items():assert sha(p)==h
write(out/'registration.json',{'audit':entry['audit'],'docs':{str(p):sha(p) for p in docs},'protected':prior['protected'],'formalAdmission':False})
print(json.dumps({'audit':entry['audit'],'counts':counts}))
