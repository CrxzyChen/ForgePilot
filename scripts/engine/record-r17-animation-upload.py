"""Verify native animation call evidence without promoting formal acceptance."""
import copy, hashlib, json, re, tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2];BASE=ROOT/'artifacts/engine-functional';WORK=BASE/'r17-animation-derived-upload'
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
paths={k:WORK/v/'result.json' for k,v in [('full','full-0g8mv2r3'),('gpu','gpu-br9rhgxe'),('build','build-_c8e9p8w'),('guard','guard-4vqmx6o2'),('selection','baseline-ob3t_iai'),('live','live-bpkz1tdx'),('selectedRegression','selected-regression-6dl8khmi')]}
paths['frameRegression']=BASE/'r17-frame-upload-events/gpu-wnfw3t6u/result.json'
records={};bindings={}
for name,p in paths.items():
 d=read(p);assert d['status']=='PASS' and not d.get('changedInputs') and not d.get('error') and not d.get('readerErrors'),name
 for field in ['hashes','artifacts','binaries']:
  for q,h in d.get(field,{}).items():assert sha(q)==h,(name,q);bindings[q]=h
 records[name]=d;bindings[str(p)]=sha(p);print(json.dumps(dict(verified=name)),flush=True)
current={c['name']:c['status'] for c in records['full']['cases']};assert len(current)==501 and sum(s=='ok' for s in current.values())==374 and sum(s.startswith('ignored') for s in current.values())==127
old=read(BASE/'r17-frame-upload-events/full-w2575gjs/result.json');old_cases={c['name']:c['status'] for c in old['cases']};assert len(old_cases)==498 and all(current[n]==s for n,s in old_cases.items())
explicit=set()
for name in ['gpu','selectedRegression','frameRegression']:
 cs=records[name]['cases'];assert len(cs)==1 and cs[0]['status']=='ok';explicit.add(cs[0]['name']);assert current[cs[0]['name']].startswith('ignored')
assert len(explicit)==3
guard_log=next(p for p in records['guard']['artifacts'] if p.endswith('output.log'));guard_path=Path(re.search(r'PASS P68-01: 4/4 actual cases; (.+)',Path(guard_log).read_text()).group(1).strip())/'result.json';guard=read(guard_path)
assert guard['status']=='PASS' and len(guard['cases'])==4 and not guard['failures'] and not guard['skips'] and not guard['changedInputs']
for field in ['hashes','artifactHashes']:
 for p,h in guard.get(field,{}).items():assert sha(p)==h;bindings[p]=h
gpu_path=next(p for p in records['gpu']['artifacts'] if p.endswith('observations.json'));gpu=read(gpu_path)
assert gpu['status']=='PASS' and gpu['pixelParity'] and gpu['actualDeviceGeneration']==2
def uploads(value):return [e for e in value['events'] if e['category'].startswith('animation-')]
expected={'cold':12,'sameTick':0,'held':0,'warmRefresh':12,'legacy':0,'revised':12,'recreated':12,'partialFailure':2,'invalid':0,'sameFrameReuse':3}
for field,count in expected.items():assert len(uploads(gpu[field]))==count,field
assert gpu['legacy']['format']=='native-player-frame-upload-events/1' and gpu['cold']['format']=='native-player-frame-upload-events/2'
assert gpu['partialFailure']['outcome']=='FAILED' and gpu['recreated']['context']['deviceGeneration']==2
assert uploads(gpu['cold'])==uploads(gpu['warmRefresh'])
assert {e['resource']['sourceSha256'] for e in uploads(gpu['cold'])}!={e['resource']['sourceSha256'] for e in uploads(gpu['revised'])}
assert {e['category'] for e in uploads(gpu['cold'])}=={'animation-skin-vertices','animation-skin-palette','animation-original-attributes'}
live=records['live'];assert len(live['samples'])==64 and live['exitCode']==0 and not live['forcedCleanup']
assert live['rows'][-1]['reply']['status']=='CLOSED' and live['rows'][-1]['reply']['data']['teardownComplete']
events=[e for sample in live['samples'] for e in sample['events']];derived=[e for e in events if e['category'].startswith('animation-')]
assert len(derived)==12 and {e['category'] for e in derived}=={'animation-skin-vertices','animation-skin-palette','animation-original-attributes'}
assert all(s['format']=='native-player-frame-upload-events/2' and s['complete']==(s['droppedEvents']==0) for s in live['samples'])
assert all(b['context']['renderAttempt']>a['context']['renderAttempt'] for a,b in zip(live['samples'],live['samples'][1:]))
fixture_path=next(p for p in live['hashes'] if p.endswith('fixture.json') and 'fixture-' in p and 'r17-animation-derived-upload' in p);fixture=read(fixture_path)
assert fixture['migration']['to']=='game-project/10' and fixture['actors']==32 and fixture['skins']==128 and fixture['staticDrawables']==512
assert read(Path(fixture['root'])/'scripts/runtime.json')['version']=='game-project/10'
selection=records['selection'];assert len(selection['cases'])==2
for row in selection['cases']:
 assert row['status']=='PASS' and row['exitCode']==0 and not row.get('terminatedByProbe')
 assert row['requests'][-1]['reply']['status']=='CLOSED' and row['requests'][-1]['reply']['data']['teardownComplete']
assert selection['cases'][0]['sample']['data']['format']=='native-player-frame-upload-events/2' and selection['cases'][1]['sample']['data']['format']=='native-player-frame-upload-events/1'
before_path=WORK/'baseline-58450k27/result.json';before=read(before_path)
assert before['status']=='FAIL' and before['cases'][0]['exitCode']==1 and before['cases'][1]['status']=='PASS'
baseline_stderr=before_path.parent/'control-14/stderr.jsonl'
assert 'PLAYER_CONTROL_SELECTION' in baseline_stderr.read_text(encoding='utf8')
bindings[str(baseline_stderr)]=sha(baseline_stderr)
for p,snapshot in before['sourceSnapshots'].items():assert sha(snapshot)==before['hashes'][p]
failed_unit=WORK/'unit-6lbw_vsu/result.json';assert read(failed_unit)['status']=='FAIL'
failed_source=WORK/'unit-6lbw_vsu/failed-frame-upload-tests.rs';assert sha(failed_source)==read(failed_unit)['hashes'][str(ROOT/'crates/player/src/frame_upload_tests.rs')]
prior_path=BASE/'r17-frame-image-source/image-source-audit-1frb5kjl/audit.json';prior=read(prior_path)
assert sha(prior_path)=='05ac1141214925803a5745270eeebbe8835dd7725d4465af037b74c7b2ef7267'
for p,h in prior['protected'].items():assert sha(p)==h
docs=[ROOT/'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json',ROOT/'docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json',ROOT/'docs/ENGINE-FRAMEWORK-WORKFLOW.md'];status,assembly=map(read,docs[:2]);before_status,before_assembly=copy.deepcopy(status),copy.deepcopy(assembly)
assert 'currentAnimationDerivedUploads' not in status and len(assembly['cases'])==24 and all(c['mappingStatus']=='STATIC_MAPPING_NOT_RUN' for c in assembly['cases'])
out=Path(tempfile.mkdtemp(prefix='native-audit-',dir=WORK))
for p in docs:(out/('before-'+p.name)).write_bytes(p.read_bytes())
limits=[
 'Native control14/events2 verified only. Host/MCP/Workbench must explicitly select a new session and validate/deliver events2; existing session14 remains control13/events1. Earlier delivery evidence retains its original binary/source identities and is not automatically refreshed by this native change.',
 'Actual CPU initialization bytes are not GPU completion or output allocation cost. Resource hashes name admitted derivation inputs, not uploaded buffer hashes, unique draws or causal edits. Selected binding1.9 only; nonselected animation, static animation prototypes, renderer construction, GPU-generated data/copy/readback and other uninstrumented sites remain uncovered.',
 'Live64 manual reads captured12 derived calls across4 mesh sources; this is request-window evidence, not exhaustive frames or all128 simultaneous skin uploads. GPU controlled4-part scene proves refresh/hold/reuse and device behavior. Historical derived snapshot was a private GPU fixture; ordinary package was explicitly migrated to SDK10 with catalog5 single panel and recompiled, retaining512static/32actor/128skin topology.',
 'Original498 test identities/statuses preserved; current374pass/127ignored. Three ignored actual GPU cases executed separately, remaining124 unaccepted by this turn. Workload/capacity/performance and observer overhead, R16 memory, P65-02 failures, R18 closure remain pending. Second physical audio DEFERRED_NOT_RUN. Formal33/48 and original48tasks192cases unchanged.'
]
counts=dict(rustCases=501,passed=374,ignored=127,explicitGpuCases=3,remainingUnacceptedIgnored=124,liveReads=64,liveEvents=len(events),liveDerivedCalls=len(derived),liveDropped=sum(s['droppedEvents'] for s in live['samples']),normalWitnessedCloses=3,dependencyGuardCases=4,gpuDerivedCalls={k:len(uploads(gpu[k])) for k in expected})
audit=dict(identity='r17-animation-derived-upload-audit/1',status='SCOPED_NATIVE_SELECTED_ANIMATION_CPU_UPLOADS_VERIFIED',prior=ref(prior_path),contract=ref(ROOT/'docs/design/R17-ANIMATION-DERIVED-UPLOAD-v1.json'),evidence={k:ref(p) for k,p in paths.items()},fixture=ref(fixture_path),actualDependencyGuard=ref(guard_path),failureBaseline=ref(before_path),failedBoundaryTest=ref(failed_unit),failedBoundarySource=ref(failed_source),failureInterpretation='Valid animation identity hits conservative byte charging before256event limit; corrected new test checks both independent limits without relaxing production bounds. Preimplementation14 rejected;13 passed. Initial fixture preparation rejected bare SDK10 without UI/audio; explicit catalog5 panel added. A separate preparation bundler defaultCJS rejected top-level await; explicitESM fixed. No product admission rules relaxed.',counts=counts,hashes=bindings,protected=prior['protected'],recorder=ref(Path(__file__)),limitations=limits,qualification='NOT_RUN',formalAdmission=False)
write(out/'audit.json',audit);entry=dict(status=audit['status'],contract=audit['contract'],audit=ref(out/'audit.json'),remaining=limits,qualification='NOT_RUN',formalAdmission=False)
status['currentAnimationDerivedUploads']=entry;assembly['references']['animationDerivedUploads']=entry
note='动画派生上传已完成原生局部验证：显式control14/events2记录蒙皮顶点、骨骼矩阵、原始顶点属性的实际CPU初始化；control13/events1保留。实际GPU验证刷新/保持/同帧复用、像素一致、失败前已发生调用、源修订及设备恢复；原始498测试身份/状态保留，现374通过127忽略，另显式执行3项GPU检查。SDK10普通窗口保留512静态/32角色/128蒙皮规模，64次读取捕获12次派生上传；合计3次正常关闭。宿主/MCP/Workbench新协议、动画静态原型和其他成本、观察扰动与完整资格仍未完成，正式33/48不变。'
assembly['remainingWork']['system-resource-cost-attribution']+=' '+note
for c in assembly['cases']:
 if c['id'] in ['P88-02-C1','P88-02-C3','P88-02-C4']:c['reconciliation']+=' '+note
status['next']='继续动画派生events2的显式宿主会话/MCP/Workbench交付与来源核验，补齐动画静态原型和其他未覆盖上传，再推进观察器开销与完整工作量/容量/性能资格；保留R16依赖、第二真实音频暂缓、48任务192案例和正式33/48。'
write(docs[1],assembly);status['currentOriginalCaseAssembly']['sha256']=sha(docs[1]);write(docs[0],status)
heading,newline,rest=docs[2].read_text(encoding='utf8').partition('\n');docs[2].write_text(heading+newline+'\n2026-10-14 R17动画派生上传：'+note+' 见[原生审核](../'+(out/'audit.json').relative_to(ROOT).as_posix()+')。\n'+rest,encoding='utf8')
actual,mapped=map(read,docs[:2]);actual.pop('currentAnimationDerivedUploads')
for k in ['next','currentOriginalCaseAssembly']:actual[k]=before_status[k]
assert actual==before_status
mapped['references'].pop('animationDerivedUploads');mapped['remainingWork']=before_assembly['remainingWork']
for c,old in zip(mapped['cases'],before_assembly['cases'],strict=True):
 if c['id'] in ['P88-02-C1','P88-02-C3','P88-02-C4']:assert c['reconciliation']==old['reconciliation']+' '+note;c['reconciliation']=old['reconciliation']
assert mapped==before_assembly
for p,h in prior['protected'].items():assert sha(p)==h
write(out/'registration.json',dict(audit=entry['audit'],docs={str(p):sha(p) for p in docs},protected=prior['protected'],formalAdmission=False));print(json.dumps(dict(audit=entry['audit'],counts=counts)))
