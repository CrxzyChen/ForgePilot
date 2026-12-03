"""Register native frame-upload evidence without changing formal acceptance."""
import copy, hashlib, json, re, sys, tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2];BASE=ROOT/'artifacts/engine-functional';WORK=BASE/'r17-frame-upload-events'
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
paths={k:WORK/v/'result.json' for k,v in [('full','full-w2575gjs'),('gpu','gpu-2ip10ea9'),('build','build-09udsn39'),('regressions','regression-hjhckop4'),('selection','baseline-gn0h2tl9'),('guard','guard-rx0ds3m9')]};paths['live']=Path(sys.argv[1])
records={};bindings={}
for key,p in paths.items():
 d=read(p);assert d['status']=='PASS' and not d.get('changedInputs') and not d.get('error') and not d.get('readerErrors'),key
 for field in ['hashes','artifacts','binaries']:
  for q,h in d.get(field,{}).items():assert sha(q)==h,(key,q);bindings[q]=h
 records[key]=d;bindings[str(p)]=sha(p);print(json.dumps(dict(verified=key)),flush=True)
full=records['full'];assert len(full['cases'])==498 and sum(c['status']=='ok' for c in full['cases'])==372
old_path=BASE/'r17-controller-material-upload/full-i2xeaxj4/result.json';old=read(old_path);old_cases={c['name']:c['status'] for c in old['cases']};current={c['name']:c['status'] for c in full['cases']};assert len(old_cases)==495
assert all(current.get(k)==v for k,v in old_cases.items())
assert len(records['gpu']['cases'])==1 and records['gpu']['cases'][0]['status']=='ok'
regressions=records['regressions'];assert len(regressions['cases'])==9 and all(c['status']=='PASS' for c in regressions['cases'])
explicit={c['name'] for c in regressions['cases']}|{records['gpu']['cases'][0]['name']};assert len(explicit)==10 and all(current[n].startswith('ignored') for n in explicit)
remaining=[n for n,s in current.items() if s.startswith('ignored') and n not in explicit];assert len(remaining)==116
guard_log=Path(next(p for p in records['guard']['artifacts'] if p.endswith('output.log')))
guard_path=Path(re.search(r'PASS P68-01: 4/4 actual cases; (.+)',guard_log.read_text()).group(1).strip())/'result.json';guard=read(guard_path)
assert guard['status']=='PASS' and len(guard['cases'])==4 and not guard['failures'] and not guard['skips'] and not guard['changedInputs']
for field in ['hashes','artifactHashes']:
 for p,h in guard.get(field,{}).items():assert sha(p)==h;bindings[p]=h
assert len(records['selection']['cases'])==2 and all(c['status']=='PASS' and c['exitCode']==0 and not c.get('terminatedByProbe') for c in records['selection']['cases'])
live=records['live'];assert len(live['samples'])==512 and live['exitCode']==0 and not live['forcedCleanup']
events=[e for s in live['samples'] for e in s['events']]
assert {'camera2d-uniform','scene3d-uniform','shadow-settings','shadow-matrix'}<={e['category'] for e in events}
assert all(s['format']=='native-player-frame-upload-events/1' and s['complete'] and s['droppedEvents']==0 for s in live['samples'])
assert live['rows'][-1]['reply']['status']=='CLOSED' and live['rows'][-1]['reply']['data']['teardownComplete']
gpu_path=Path(next(p for p in records['gpu']['artifacts'] if p.endswith('observations.json')));gpu=read(gpu_path)
assert len(gpu['cold']['events'])==9 and len(gpu['warm']['events'])==4
assert all(e['operation']=='buffer-write' for e in gpu['warm']['events'])
assert len([e for e in gpu['rectangleChanged']['events'] if 'rectangle' in e['category'] and e['operation']=='buffer-write'])==2
assert len(gpu['fallback']['events'])==2 and gpu['fallback']['events'][0]['category']=='shadow-fallback-instance'
assert gpu['failed']['outcome']=='FAILED' and gpu['failed']['events'] and not gpu['invalid']['events']
assert gpu['recreated']['context']['deviceGeneration']==2 and len([e for e in gpu['recreated']['events'] if e['operation']=='texture-write'])==2
for name in ['warm.png','unobserved.png']:assert sha(gpu_path.parent/name)==sha(gpu_path.parent/'observed.png')
before_path=WORK/'baseline-s2ms1bxl/result.json';before=read(before_path)
assert before['status']=='FAIL' and [c['status'] for c in before['cases']]==['FAIL','PASS'] and before['cases'][0]['exitCode']==1
for p,frozen in before['sourceSnapshots'].items():assert sha(frozen)==before['hashes'][p]
for p,h in before['hashes'].items():
 if p.endswith('_tests.rs') and Path(p).exists():assert sha(p)==h,p
prior_path=BASE/'r17-controller-texture-window/delivery-audit-9ch7vys5/audit.json';prior=read(prior_path)
for p,h in prior['protected'].items():assert sha(p)==h
docs=[ROOT/'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json',ROOT/'docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json',ROOT/'docs/ENGINE-FRAMEWORK-WORKFLOW.md']
status,assembly=map(read,docs[:2]);before_status,before_assembly=copy.deepcopy(status),copy.deepcopy(assembly)
assert 'currentFrameUploadNative' not in status
out=Path(tempfile.mkdtemp(prefix='native-audit-',dir=WORK))
for p in docs:(out/('before-'+p.name)).write_bytes(p.read_bytes())
limits=['Native control13/frame events1 only. Host/MCP/Workbench require explicit versioned admission and source-navigation delivery; they do not yet expose this capability.', 'Ordinary window covers frame uniforms/shadow calls. Admitted UI2 image/glyph GPU coverage is controlled offscreen with exact pixels, cold/warm/changed/failed/device cases; it is not an ordinary UI2 window journey.', 'Request-scope CPU calls exclude earlier renderer construction, separate sprite/static/mesh/controller families, selected-animation derived uploads and uninstrumented sites. No complete cost, unique draw, edit causality or GPU completion claim.', 'Shared UI image source now carries bounded semantic ID metadata; whole observer overhead, memory/timing and R16/R17/R18 numerical qualification remain NOT_RUN. Original48tasks/192cases, formal33/48 and R16 dependency/deferred second audio remain unchanged.', 'Full suite includes126 explicit ignores. Ten were run on actual GPU against this source; remaining116 stay unaccepted.']
audit=dict(identity='r17-frame-upload-native-audit/1',status='SCOPED_NATIVE_FRAME_UPLOAD_EVENTS_VERIFIED',contract=ref(ROOT/'docs/design/R17-FRAME-UPLOAD-EVENTS-v1.json'),prior=ref(prior_path),evidence={k:ref(p) for k,p in paths.items()},actualDependencyGuard=ref(guard_path),baseline=ref(before_path),originalFull=ref(old_path),originalCasesPreserved=495,ignoredUnaccepted=remaining,
 historicalFailure=dict(evidence=ref(WORK/'unit-r564ty9r/result.json'),reason='Per-event reservation2048 plus separately charged resource metadata exhausted byte budget at215 short records. Fixed bounded event-field reservation1024, retained exact256 expectation and total512KiB cap, added long-identity byte-cap case; full suite now passes.'),
 counts=dict(fullCases=498,fullPassed=372,fullIgnored=126,explicitGpuCases=10,ignoredUnaccepted=116,liveReads=512,liveEvents=len(events),liveCpuBytes=sum(e['payloadBytes'] for e in events),normalWindowCloses=3,coldGpuCalls=len(gpu['cold']['events']),coldGpuCpuBytes=sum(e['payloadBytes'] for e in gpu['cold']['events']),dependencyGuardCases=4),
 visualInspection=dict(status='INSPECTED',path=ref(gpu_path.parent/'observed.png'),description='Actual320x180 offscreen image individually inspected: multicolor UI image, Chinese glyph and rectangle visible. Exact cold/warm/unobserved PNG bytes checked; this is not gameplay pixel qualification.'),hashes=bindings,protected=prior['protected'],recorder=ref(__file__),limitations=limits,qualification='NOT_RUN',formalAdmission=False)
write(out/'audit.json',audit);entry=dict(status=audit['status'],audit=ref(out/'audit.json'),contract=audit['contract'],remaining=limits,qualification='NOT_RUN',formalAdmission=False)
status['currentFrameUploadNative']=entry;assembly['references']['frameUploadNative']=entry
note='原生帧上传观测接入control13：按需记录相机/场景/灯光/阴影、矩形批次及UI图像/字形真实CPU调用，保留control1–12语义。498项Player回归含372通过/126忽略，另显式10项实际GPU通过，116项忽略仍不接受；512次普通窗口读取及3次正常关闭通过。UI2覆盖为受控GPU证据，宿主/MCP/Workbench和普通UI2窗口仍待交付，完整成本/性能资格未完成，正式33/48不变。'
assembly['remainingWork']['system-resource-cost-attribution']+=' '+note
for c in assembly['cases']:
 if c['id'] in ['P88-02-C1','P88-02-C3','P88-02-C4']:c['reconciliation']+=' '+note
status['next']='继续帧上传观测的显式宿主/MCP/Workbench协议准入与普通UI2窗口来源闭环，再补初始化/其余成本及完整数值资格。原生control13已局部验证；R16正式依赖、第二真实音频暂缓及原始案例保留，正式33/48不变。'
write(docs[1],assembly);status['currentOriginalCaseAssembly']['sha256']=sha(docs[1]);write(docs[0],status)
heading,newline,rest=docs[2].read_text(encoding='utf8').partition('\n');docs[2].write_text(heading+newline+'\n2026-10-13 R17原生帧上传：'+note+' 见[审核](../'+(out/'audit.json').relative_to(ROOT).as_posix()+')。\n'+rest,encoding='utf8')
actual,mapped=map(read,docs[:2]);actual.pop('currentFrameUploadNative')
for k in ['next','currentOriginalCaseAssembly']:actual[k]=before_status[k]
assert actual==before_status
mapped['references'].pop('frameUploadNative');mapped['remainingWork']=before_assembly['remainingWork']
for c,old in zip(mapped['cases'],before_assembly['cases'],strict=True):
 if c['id'] in ['P88-02-C1','P88-02-C3','P88-02-C4']:assert c['reconciliation']==old['reconciliation']+' '+note;c['reconciliation']=old['reconciliation']
assert mapped==before_assembly
for p,h in prior['protected'].items():assert sha(p)==h
write(out/'registration.json',dict(audit=entry['audit'],docs={str(p):sha(p) for p in docs},protected=prior['protected'],formalAdmission=False))
print(json.dumps(dict(audit=entry['audit'],counts=audit['counts'])))
