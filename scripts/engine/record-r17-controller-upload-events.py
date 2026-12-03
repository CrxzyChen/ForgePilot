"""Audit native controller calls, preserving failure evidence and formal cases."""
import copy,hashlib,json,sys,tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2];BASE=ROOT/'artifacts/engine-functional/r17-controller-upload-events';CACHE={}
def read(p):return json.loads(Path(p).read_text(encoding='utf8'))
def sha(p):
 p=Path(p).resolve();s=p.stat();key=(str(p),s.st_size,s.st_mtime_ns)
 if key not in CACHE:
  with p.open('rb') as f:CACHE[key]=hashlib.file_digest(f,'sha256').hexdigest()
 return CACHE[key]
def ref(p):
 p=Path(p).resolve();return dict(path=p.relative_to(ROOT).as_posix(),sha256=sha(p))
def write(p,v):Path(p).write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
assert len(sys.argv)==6,'full gpu build regression live result paths required'
paths=dict(zip(['full','gpu','build','regression','live'],map(Path,sys.argv[1:]),strict=True))
paths['guard']=ROOT/'artifacts/r10-architecture/P68-01/run-L5np1N/result.json'
records={};bindings={}
for name,p in paths.items():
 d=read(p);assert d['status']=='PASS' and not any(d.get(k) for k in ['changedInputs','failures','skips','error']),name
 for field in ['hashes','artifacts','artifactHashes','binaries']:
  for source,h in d.get(field,{}).items():assert sha(source)==h,(name,source);bindings[source]=h
 for c in d.get('cases',[]):
  assert c['status'] in ['PASS','ok'] or c['status'].startswith('ignored'),(name,c)
  if 'log' in c:assert sha(c['log'])==c['sha256']
 records[name]=d;bindings[str(p)]=sha(p);print(json.dumps(dict(verified=name)),flush=True)
full=records['full']['cases'];assert len(full)==492 and sum(c['status']=='ok' for c in full)==368 and sum(c['status'].startswith('ignored') for c in full)==124
original=ROOT/'artifacts/engine-functional/r17-mesh-upload-events/full-otkiy03z/result.json';old=read(original)
by_name={c['name']:c['status'] for c in full};assert len(old['cases'])==488
for c in old['cases']:assert by_name[c['name']]==c['status'],c['name']
preserved=[]
for p,h in old['hashes'].items():
 if p.endswith('_tests.rs'):assert sha(p)==h,p;preserved.append(ref(p))
baseline_path=BASE/'baseline-6nbvd0ej/result.json';baseline=read(baseline_path)
assert [c['status'] for c in baseline['cases']]==['FAIL','PASS'] and [c['exitCode'] for c in baseline['cases']]==[1,0]
for p,frozen in baseline['sourceSnapshots'].items():assert sha(frozen)==baseline['hashes'][p]
main_key=next(p for p in baseline['sourceSnapshots'] if p.replace('\\','/').endswith('crates/player/src/main.rs'))
marker='#[cfg(test)]\nmod tests {'
assert Path(main_key).read_text(encoding='utf8').split(marker)[-1]==Path(baseline['sourceSnapshots'][main_key]).read_text(encoding='utf8').split(marker)[-1]
capacity_path=BASE/'live-gqs7dmet/result.json';capacity=read(capacity_path);binding_path=capacity_path.parent/'failure-source-binding.json';binding=read(binding_path)
assert capacity['status']=='FAIL' and binding['resultSha256']==sha(capacity_path)
for k in ['binary','source']:assert sha(binding[k]['path'])==binding[k]['sha256']
bad=capacity['rows'][-1]['reply']['data'];assert not bad['complete'] and bad['droppedEvents']==53 and len(bad['events'])==152
gpu_path=next(p for p in records['gpu']['artifacts'] if p.endswith('observations.json'));gpu=read(gpu_path)
assert gpu['allOutputBytesEqual'] and (gpu['actors'],gpu['parts'],gpu['groups'])==(32,4,1)
assert len(gpu['cold']['events'])==141 and sum(e['payloadBytes'] for e in gpu['cold']['events'])==438416
assert len(gpu['first']['events'])==64 and sum(e['payloadBytes'] for e in gpu['first']['events'])==33280
combined=gpu['combinedColdAndFirst'];assert len(combined['events'])==205 and combined['complete'] and combined['droppedEvents']==0 and combined['maxReturnedBytes']==524288
assert len(records['regression']['cases'])==3
fixture_path=BASE/'fixture-3s39lc/fixture.json';fixture=read(fixture_path)
for p,h in fixture['hashes'].items():assert sha(p)==h,p
def verify_live(d):
 assert d['status']=='PASS' and not d['forcedCleanup'] and not d['readerErrors'] and d['exitCode']==0
 assert len(d['samples'])==512
 events=[e for s in d['samples'] for e in s['events']]
 assert {'controller-palette','controller-weights'}<={e['category'] for e in events}
 for s in d['samples']:
  assert s['complete'] and s['droppedEvents']==0 and s['unattributedEvents']==0 and len(s['events'])<=256
  assert s['maxReturnedBytes']==524288 and len(json.dumps(s,separators=(',',':')).encode())<=524288
  assert s['timing']=='CPU_API_CALLS_NOT_GPU_COMPLETION' and s['context']['sourceSession'].startswith('session:')
 for event in events:
  if event['category'] in ['controller-palette','controller-weights']:assert event['payloadBytes']==(1024 if event['category']=='controller-palette' else 16)
  assert not any(k in event for k in ['actor','part','group','slot','row','buffer','firstCorner'])
 close=d['rows'][-1]['reply'];assert close['status']=='CLOSED' and close['data']['teardownComplete']
 return events
events=verify_live(records['live'])
raw=[json.loads(s) for s in (paths['live'].parent/'requests.jsonl').read_text(encoding='utf8').splitlines()];assert raw==records['live']['rows']
raw_samples=[r['reply']['data'] for r in raw if r['reply']['status']=='CONTROLLER_UPLOADS_OBSERVED'];assert raw_samples==records['live']['samples']
negatives=[]
for mode in ['lost-sample','forced-close','truncated','wrong-bytes']:
 d=copy.deepcopy(records['live'])
 if mode=='lost-sample':d['samples'].pop()
 elif mode=='forced-close':d['forcedCleanup']=True
 elif mode=='truncated':d['samples'][0]['complete']=False
 else:
  next(e for s in d['samples'] for e in s['events'] if e['category']=='controller-palette')['payloadBytes']=1
 try:verify_live(d)
 except AssertionError:negatives.append(mode)
 else:raise AssertionError(mode)
prior_path=ROOT/'artifacts/engine-functional/r17-scene-resource-context/context-audit-gy51mos5/audit.json';prior=read(prior_path)
for p,h in prior['protected'].items():assert sha(p)==h
limitations=['Native control11 only; Studio host/MCP/GUI/controller source navigation is not implemented by this slice. Existing control1..10 and session11 mesh delivery are preserved.',
 'CPU buffer calls are not GPU completion, GPU-generated geometry uploads, causal authoring changes or unique draw referrers. Controller material, internal/default/UI and other upload coverage remains incomplete.',
 '512 fixed reads retain empty attempts and do not establish complete event history, observer reliability, latency, memory or overhead qualification. GPU tests compare actual native buffer outputs and work; they do not by themselves establish compositor pixel parity.',
 'Original488 test identities/results preserved; full492 has368 pass/124 explicit ignores. Four applicable GPU cases executed separately, other120 ignores remain unaccepted.',
 'Formal33/48 and original48 tasks/192 cases unchanged. R16 dependency, physical audio deferral, memory calibration and R17/R18 original whole-round/performance qualification remain unresolved.']
out=Path(tempfile.mkdtemp(prefix='native-audit-',dir=BASE));docs=[ROOT/'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json',ROOT/'docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json',ROOT/'docs/ENGINE-FRAMEWORK-WORKFLOW.md']
for p in docs:(out/('before-'+p.name)).write_bytes(p.read_bytes())
status,assembly=map(read,docs[:2]);before_status,before_assembly=copy.deepcopy(status),copy.deepcopy(assembly);assert 'currentControllerUploadNative' not in status
audit=dict(identity='r17-controller-upload-native-audit/1',status='SCOPED_NATIVE_CONTROLLER_UPLOAD_VERIFIED',contract=ref(ROOT/'docs/design/R17-CONTROLLER-UPLOAD-EVENTS-v1.json'),prior=ref(prior_path),evidence={k:ref(p) for k,p in paths.items()},fixture=ref(fixture_path),
 selectionFailure=ref(baseline_path),capacityFailure=ref(capacity_path),capacityFailureBinding=ref(binding_path),
 capacityCorrection='Actual JSON escaped-byte counting without serialized allocation replaces overconservative sixfold metadata charging. The original256-event/524288-byte ceilings are unchanged; combined cold+first205 calls now fit. Cold141 calls438416 CPU payload bytes are distinct from diagnostic JSON wire size.',
 originalTests=ref(original),preservedTestSources=preserved,auditNegativeControls=negatives,
 rawLiveLogs={p.name:ref(p) for p in paths['live'].parent.glob('*.jsonl')},
 counts=dict(full=492,passed=368,ignored=124,explicitGpuCases=4,unacceptedIgnores=120,coldCalls=141,coldPayloadBytes=438416,combinedCalls=205,liveReads=512,liveEvents=len(events),livePayloadBytes=sum(e['payloadBytes'] for e in events),normalCloses=1,dependencyGuardCases=4),
 dimensions=dict(functionalSafety='SCOPED_NATIVE_CALLS_VERIFIED',workloadCapacity='EVENT_BYTE_BOUNDS_AND_OUTPUT_PARITY_VERIFIED_NOT_FULL_QUALIFICATION',performanceQualification='NOT_RUN',diagnostics='ACTUAL_CALLS_SOURCE_CONTEXT_VERIFIED_PARTIAL_CATEGORY_COVERAGE'),hashes=bindings,protected=prior['protected'],limitations=limitations,recorder=ref(Path(__file__)),qualification='NOT_RUN',formalAdmission=False)
write(out/'audit.json',audit);entry=dict(status=audit['status'],contract=audit['contract'],audit=ref(out/'audit.json'),remaining=limitations,qualification='NOT_RUN',formalAdmission=False)
status['currentControllerUploadNative']=entry;assembly['references']['controllerUploadNative']=entry
note='控制器原生上传control11已接入实际调用点：冷输入/变形/属性/参数及热骨骼矩阵/权重，区分GPU生成几何。真实GPU核对冷141次438416字节、同次冷+首帧205次完整报告、保持/选择更新与设备重建，观察开关输出字节及工作量一致；普通SDK窗口固定512读取、来源校验与正常关闭通过。首次205次调用误截断53条的容量失败保留，修正转义计费而不放宽256条/512KiB上限。原488测试保持，全Player368通过124忽略，4项GPU另行通过，余120忽略不验收。宿主/MCP/GUI、其他类别与性能资格未提升，正式33/48不变。'
assembly['remainingWork']['system-resource-cost-attribution']+=' '+note
for case in assembly['cases']:
 if case['id']=='P88-02-C1':case['reconciliation']+=' '+note
status['next']='继续控制器上传宿主/MCP/GUI交付、控制器材质与内部/UI资源成本归因，以及原始功能和性能资格；保持R16正式依赖及第二真实音频输出暂缓，正式33/48不变。'
write(docs[1],assembly);status['currentOriginalCaseAssembly']['sha256']=sha(docs[1]);write(docs[0],status)
head,sep,rest=docs[2].read_text(encoding='utf8').partition('\n');docs[2].write_text(head+sep+'\n2026-10-13 R17控制器原生上传：'+note+' 见[独立审核](../'+(out/'audit.json').relative_to(ROOT).as_posix()+')。\n'+rest,encoding='utf8',newline='\n')
actual,mapped=map(read,docs[:2]);actual.pop('currentControllerUploadNative')
for key in ['next','currentOriginalCaseAssembly']:actual[key]=before_status[key]
assert actual==before_status
mapped['references'].pop('controllerUploadNative');mapped['remainingWork']=before_assembly['remainingWork']
for case,old_case in zip(mapped['cases'],before_assembly['cases'],strict=True):
 if case['id']=='P88-02-C1':assert case['reconciliation']==old_case['reconciliation']+' '+note;case['reconciliation']=old_case['reconciliation']
assert mapped==before_assembly
for p,h in prior['protected'].items():assert sha(p)==h
write(out/'registration.json',dict(audit=entry['audit'],docs={str(p):sha(p) for p in docs},protected=prior['protected'],formalAdmission=False))
print(json.dumps(dict(audit=entry['audit'],counts=audit['counts'],formalAdmission=False)),flush=True)
