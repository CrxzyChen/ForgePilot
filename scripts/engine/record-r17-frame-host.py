"""Reconcile actual host journeys and wire cases; never promote formal R17 acceptance."""
import copy, hashlib, json, re, sys, tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2];BASE=ROOT/'artifacts/engine-functional';WORK=BASE/'r17-player-diagnostic-commands-v14'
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
assert len(sys.argv)==4,'host result, admission result, checks result'
paths={'host':Path(sys.argv[1]),'admission':Path(sys.argv[2]),'checks':Path(sys.argv[3]),'discovery':BASE/'R17/frame-tool-discovery/run-aItTU3/result.json'}
for task,run in [('player-controller-material-host','ICSBKQ'),('player-controller-upload-host','MW7DfV'),('player-mesh-upload-host','xARBh8'),('player-static-upload-host','GVsfSC'),('player-upload-host','xdU0q6'),('player-control-host','WzFWuY'),('player-frame-target-host','quBBAv'),('player-gpu-shadow-host','WmVBxs')]:paths[task]=BASE/f'R17/{task}/run-{run}/result.json'
records={};bindings={}
for name,p in paths.items():
 d=read(p);assert d['status']=='PASS' and not d.get('failures') and not d.get('skips') and not d.get('changedInputs'),name
 assert all(c['status']=='PASS' for c in d['cases']),name
 for field in ['hashes','artifactHashes']:
  for q,h in d.get(field,{}).items():assert sha(q)==h,(name,q);bindings[q]=h
 for c in d['cases']:
  if 'log' in c:assert sha(c['log'])==c['sha256'];bindings[c['log']]=c['sha256']
 records[name]=d;bindings[str(p)]=sha(p);print(json.dumps(dict(verified=name)),flush=True)
assert len(records['host']['cases'])==4 and len(records['admission']['cases'])==5 and len(records['discovery']['cases'])==1 and len(records['checks']['cases'])==3
guard_path=Path(re.search(r'PASS P68-01: 4/4 actual cases; (.+)',Path(records['checks']['cases'][2]['log']).read_text()).group(1).strip())/'result.json';guard=read(guard_path)
assert guard['status']=='PASS' and len(guard['cases'])==4 and not guard['failures'] and not guard['skips'] and not guard['changedInputs']
for field in ['hashes','artifactHashes']:
 for p,h in guard.get(field,{}).items():assert sha(p)==h;bindings[p]=h
raw=Path(next(p for p in records['host']['artifactHashes'] if p.endswith('observations.json')));journeys=read(raw)
assert {(j['id'],j['entry']) for j in journeys}=={(i,e) for i in ['controller','ui2'] for e in ['human-service','source-mcp']}
counts=dict(journeys=4,explicitReads=0,actualEvents=0,payloadBytes=0,imageCalls=0,glyphCalls=0,normalCloses=0,schemaWireLifecycleCases=5,inheritedCases=sum(len(records[k]['cases']) for k in paths if k.startswith('player-')),discoverySurfaces=1,dependencyGuard=4)
for j in journeys:
 assert j['status']=='PASS' and len(j['samples'])==512 and len([r for r in j['requests'] if r['command']=='player.diagnostics.frame-uploads' and 'value' in r])==512
 start=j['start']['value'];assert start['version']=='native-player-diagnostic-session/14' and start['state']=='RUNNING'
 last=0
 for v in j['samples']:
  s=v['sample'];d=s['data'];c=d['context']
  assert v['sessionId']==start['sessionId'] and v['projectRevision']==start['projectRevision'] and s['owner']==start['playerOwner']
  assert v['scope']=='next-render-attempt-frame-cpu-upload-calls' and s['status']=='FRAME_UPLOADS_OBSERVED' and s['protocol']=='native-player-control/13'
  assert d['format']=='native-player-frame-upload-events/1' and d['complete'] and d['droppedEvents']==0 and d['qualification']=='NOT_EVALUATED'
  assert c['renderAttempt']>last;last=c['renderAttempt'];counts['explicitReads']+=1;counts['actualEvents']+=len(d['events']);counts['payloadBytes']+=sum(e['payloadBytes'] for e in d['events'])
 for key in ['stop','finalStop']:
  s=j[key]['value'];assert s['state']=='CLOSED' and s['graceful'] and not s['forced'] and s['exitCode']==0 and s['closeWitness']['teardownComplete'];counts['normalCloses']+=1
 for key,code in [('stale','PLAYER_DIAGNOSTIC_SESSION_STALE'),('closed','PLAYER_DIAGNOSTIC_SESSION_CLOSED'),('oldOwner','PLAYER_DIAGNOSTIC_SESSION_STALE'),('oldVersion','PLAYER_DIAGNOSTIC_VERSION'),('extra','PLAYER_DIAGNOSTIC_ARGUMENT')]:assert j[key]['error']['code']==code
 assert j['oldController']['value']['sample']['data']['format']=='native-player-controller-upload-events/2'
 if j['id']=='ui2':assert j['textures']['glyph'];counts['imageCalls']+=len(j['textures']['image']);counts['glyphCalls']+=len(j['textures']['glyph'])
assert counts['explicitReads']==2048 and counts['normalCloses']==8 and counts['inheritedCases']==44
baseline=BASE/'R17/frame-host-baseline/run-cu6qqJ/result.json';before=read(baseline);assert before['status']=='FAIL' and len(before['failures'])==1
for p,snapshot in before['sourceSnapshots'].items():assert sha(baseline.parent/snapshot)==before['hashes'][p]
failures=[baseline,BASE/'R17/player-diagnostic-commands-v14/run-WAFS8k/result.json',BASE/'R17/player-diagnostic-commands-v14/run-9VRQH2/result.json',BASE/'R17/frame-tool-discovery/run-xhkM48/result.json',WORK/'checks-ecegve90/result.json']
assert all(read(p)['status']=='FAIL' for p in failures)
native_path=BASE/'r17-frame-upload-events/native-audit-bs5g4f77/audit.json';native=read(native_path)
for p,h in native['protected'].items():assert sha(p)==h
# Native Rust and executables are unchanged. Its old whole-repository guard is
# historical; this host change uses the new actual guard above.
for p,h in native['hashes'].items():
 if str(p).endswith(('.rs','.wgsl','.exe')):assert sha(p)==h;bindings[p]=h
docs=[ROOT/'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json',ROOT/'docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json',ROOT/'docs/ENGINE-FRAMEWORK-WORKFLOW.md']
status,assembly=map(read,docs[:2]);before_status,before_assembly=copy.deepcopy(status),copy.deepcopy(assembly)
assert 'currentFrameUploadHost' not in status and len(assembly['cases'])==24 and all(c['mappingStatus']=='STATIC_MAPPING_NOT_RUN' for c in assembly['cases'])
out=Path(tempfile.mkdtemp(prefix='host-audit-',dir=WORK))
for p in docs:(out/('before-'+p.name)).write_bytes(p.read_bytes())
limits=['Session14 human command registry and source MCP only. Workbench controls and private packaged host remain unaccepted separate work.', 'UI2 ordinary-window image cold coverage is explicitly recorded per journey; absence never becomes zero cost or fabricated observer-forced upload. Glyph identity is the shared fixed font, not a source-text or unique draw claim.', 'CPU API calls do not establish GPU completion, physical VRAM, unique draw attribution or authoring-file verification. Construction-before-request, selected-animation derived calls and uninstrumented uploads remain excluded.', '512-read batches and transport bounds do not qualify observer overhead, latency, memory or workload capacity. R16 dependency, second physical audio DEFERRED_NOT_RUN, original48tasks192cases and formal33/48 remain unchanged.']
audit=dict(identity='r17-frame-upload-host-audit/1',status='SCOPED_FRAME_UPLOAD_HOST_AND_SOURCE_MCP_VERIFIED',contract=ref(ROOT/'docs/design/R17-PLAYER-DIAGNOSTIC-COMMANDS-v14.json'),native=ref(native_path),evidence={k:ref(p) for k,p in paths.items()},guard=ref(guard_path),failures=list(map(ref,failures)),counts=counts,uiCoverage=[dict(entry=j['entry'],imageColdCoverage=j['imageColdCoverage'],imageCalls=len(j['textures']['image']),glyphCalls=len(j['textures']['glyph'])) for j in journeys if j['id']=='ui2'],hashes=bindings,protected=native['protected'],recorder=ref(Path(__file__)),dimensions=dict(functionalSafety='PASS_SCOPED_SESSION14_HOST_AND_SOURCE_MCP',workloadCapacity='SCHEMA_AND_WIRE_BOUNDS_ONLY',performanceQualification='NOT_RUN',diagnostics='ACTUAL_CPU_CALLS_NOT_CAUSAL_OR_GPU_PROOF'),limitations=limits,qualification='NOT_RUN',formalAdmission=False)
write(out/'audit.json',audit)
entry=dict(status=audit['status'],contract=audit['contract'],audit=ref(out/'audit.json'),remaining=limits,qualification='NOT_RUN',formalAdmission=False)
status['currentFrameUploadHost']=entry;assembly['references']['frameUploadHost']=entry
note=f"帧上传会话14宿主/源码MCP交付：普通控制器和当前SDK10/UI2混合项目共4条路径、2048次显式读取、{counts['actualEvents']}次实际CPU调用、8次正常关闭；UI2观测到{counts['imageCalls']}次图片、{counts['glyphCalls']}次字形上传。严格准入/边界/生命周期5组、继承44例、源码工具发现及类型/lint/实际依赖守卫通过。旧会话13拒绝新命令并保留events2。初始会话拒绝、草稿夹具资源协议不匹配、UI2合法语义ID被误拒绝及检查器/lint失败保留；Workbench、独立应用入口、观察器与数值资格仍待验收，正式33/48不变。"
assembly['remainingWork']['system-resource-cost-attribution']+=' '+note
for c in assembly['cases']:
 if c['id'] in ['P88-02-C1','P88-02-C3','P88-02-C4']:c['reconciliation']+=' '+note
status['next']='继续帧上传session14的Workbench与独立应用入口、明确UI2来源定位范围；后续覆盖剩余内部/派生上传与完整数值资格。保持R16依赖、第二真实音频暂缓、原始48任务192案例及正式33/48。'
write(docs[1],assembly);status['currentOriginalCaseAssembly']['sha256']=sha(docs[1]);write(docs[0],status)
heading,newline,rest=docs[2].read_text(encoding='utf8').partition('\n');docs[2].write_text(heading+newline+'\n2026-10-13 R17帧上传宿主：'+note+' 见[独立审核](../'+(out/'audit.json').relative_to(ROOT).as_posix()+')。\n'+rest,encoding='utf8')
actual,mapped=map(read,docs[:2]);actual.pop('currentFrameUploadHost')
for k in ['next','currentOriginalCaseAssembly']:actual[k]=before_status[k]
assert actual==before_status
mapped['references'].pop('frameUploadHost');mapped['remainingWork']=before_assembly['remainingWork']
for c,old in zip(mapped['cases'],before_assembly['cases'],strict=True):
 if c['id'] in ['P88-02-C1','P88-02-C3','P88-02-C4']:assert c['reconciliation']==old['reconciliation']+' '+note;c['reconciliation']=old['reconciliation']
assert mapped==before_assembly
for p,h in native['protected'].items():assert sha(p)==h
write(out/'registration.json',dict(audit=entry['audit'],docs={str(p):sha(p) for p in docs},protected=native['protected'],formalAdmission=False))
print(json.dumps(dict(audit=entry['audit'],counts=counts)))
