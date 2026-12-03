"""Verify the readiness-separated epoch without promoting performance qualification."""
import copy,hashlib,json,math,tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2];BASE=ROOT/'artifacts/engine-functional/r17-player-upload-observer-pair';CACHE={};bindings={}
def read(p):return json.loads(Path(p).read_text(encoding='utf8'))
def sha(p):
 p=Path(p).resolve();s=p.stat();key=(str(p),s.st_size,s.st_mtime_ns)
 if key not in CACHE:
  with p.open('rb') as f:CACHE[key]=hashlib.file_digest(f,'sha256').hexdigest()
 return CACHE[key]
def ref(p):
 p=Path(p).resolve();return {'path':p.relative_to(ROOT).as_posix(),'sha256':sha(p)}
def write(p,v):Path(p).write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
def verify(d,fields):
 for field in fields:
  for p,h in d.get(field,{}).items():assert sha(p)==h,p;bindings[str(Path(p).resolve())]=h
def stats(values):
 values=sorted(values);return {'n':len(values),'p50':values[math.ceil(len(values)*.5)-1],'p95':values[math.ceil(len(values)*.95)-1],'max':values[-1]}
matrix_path=BASE/'matrix-0n2bzmzp/result.json';matrix=read(matrix_path)
assert matrix['status']=='PASS' and not matrix['changedInputs'];verify(matrix,['hashes','artifacts'])
profile_path=ROOT/'docs/testing/R17-PLAYER-UPLOAD-OBSERVER-PAIR-v5.json';profile=read(profile_path)
assert matrix['identity']==profile['identity']=='r17-player-upload-observer-pair/5'
preactor=read(matrix_path.parent/'preactor.json');assert preactor['actorsStarted']==0 and preactor['profile']==profile
for tool in preactor['toolIdentity'].values():assert tool['version'] and sha(tool['executable'])==tool['sha256'];bindings[tool['executable']]=tool['sha256']
fixture=read(ROOT/profile['fixture']);assert (fixture['staticDrawables'],fixture['actors'],fixture['skins'])==(512,32,128)
assert len(preactor['expectedModels'])==5
for p,v in preactor['expectedModels'].items():assert sha(Path(fixture['root'])/p)==v['sha256'] and profile['readiness']['models'][p]==v['payloadBytes']
rows=[];groups=[]
for repetition,order in enumerate(profile['orders'],1):
 for mode in order:
  directory=matrix_path.parent/f'{repetition}-{mode}';row=read(directory/'result.json');wire=read(directory/'wire.json');traces=read(directory/'trace.json')
  assert row['status']=='PASS' and not row.get('error') and row['exitCode']==0 and not row['readerErrors'] and not row['forcedCleanup']
  assert row['repetition']==repetition and row['mode']==mode
  assert '--profile-frames' not in row['args'] and row['args'][-1]=='native-player-control/14'
  assert row['physicalDimensions']==[1280,720] and row['completeFrameTiming']==row['completeGpuFrameTiming']=='NOT_RUN'
  assert row['close']['reply']['status']=='CLOSED' and row['close']['reply']['data']['teardownComplete'] and row['endpointGpu']['reply']['status']=='GPU_OBSERVED'
  assert row['endTrace']['details']['failure'] is None and not any(t['stage']=='trace-truncated' for t in traces)
  assert len([t for t in traces if t['stage']=='window-loop-ended'])==1
  for phase in ['windowBefore','windowAfter']:
   g=row[phase];assert g['pid']==row['pid'] and g['creationFileTime100ns']==row['creationFileTime100ns']
   assert g['dpi']==96 and g['physicalClient']==g['logicalClient']==[1280,720] and g['selectedTitle']==profile['readiness']['windowTitle']
   assert sum(c['title']==g['selectedTitle'] for c in g['ownedVisibleCandidates'])==1
  assert row['windowBefore']['observedNs']<=row['measurementOriginNs']<row['windowAfter']['observedNs']
  readiness=row['readiness'];assert 2<=len(readiness)<=100 and row['coldReadinessMs']<=30000
  last=None;first_established=None
  for index,observation in enumerate(readiness):
   assert observation['request']['operation']['op']=='read-renderer-resources' and observation['reply']['status']=='RENDERER_OBSERVED'
   d=observation['reply']['data'];assert d['format']=='native-player-renderer-resources/3'
   sources={s['path']:(s['sha256'],r['payloadBytes']) for r in d['records'] if r['kind']=='mesh-static-payload' for s in r['sources']}
   ready=(d['complete'] and d['droppedRecords']==0 and not d['sourceAliasesTruncated'] and d['drawItemsTruncated']==0
    and isinstance(d['sourceSession'],str) and bool(d['sourceSession']) and isinstance(d['sourceGeneration'],int) and d['sourceGeneration']>0
    and isinstance(d['sourceTick'],int) and d['sourceTick']>0 and d['frame']>0
    and all(sources.get(p)==(v['sha256'],v['payloadBytes']) for p,v in preactor['expectedModels'].items())
    and d['dynamicPayloadBytes']['selectedAnimationOutputs']>0)
   assert ready==observation['semanticReady']
   if ready and last is not None and d['sourceTick']>last['sourceTick'] and d['frame']>last['frame'] and all(d[k]==last[k] for k in ['sourceSession','sourceGeneration','deviceGeneration']):
    assert first_established is None;first_established=index
   last=d if ready else None
  assert first_established==len(readiness)-1 and readiness[-1]['receivedNs']<=row['windowBefore']['observedNs']
  slots=row['slots'];assert len(slots)==108 and [s['slot'] for s in slots]==list(range(108))
  formats=['native-player-sprite-upload-events/1','native-player-static-upload-events/1','native-player-mesh-upload-events/1','native-player-controller-upload-events/2','native-player-frame-upload-events/2']
  all_calls=readiness+[s['request'] for s in slots if s['request']]+[row['endpointGpu'],row['close']]
  for call in all_calls:
   matches=[v for v in wire if v['value'].get('requestId')==call['request']['requestId']];assert len(matches)==1
   v=matches[0];assert v['value']==call['reply'] and v['bytes']==call['replyBytes'] and v['receivedNs']==call['receivedNs']
   assert call['reply']['owner']==call['request']['owner']==row['owner'] and call['replyBytes']<=540672
   assert call['latencyMs']==(call['receivedNs']-call['startedNs'])/1e6
  assert len([v for v in wire if v['value'].get('status','').endswith('UPLOADS_OBSERVED')])==(108 if mode=='uploads' else 0)
  for index,s in enumerate(slots):
   assert s['phase']==('warm' if index<8 else 'measured') and s['playerCpuMs']>=0 and s['latestPresentedTick'] is not None
   assert s['dueNs']==row['measurementOriginNs']+index*100_000_000 and s['latenessMs']==max(0,(s['startedNs']-s['dueNs'])/1e6)
   previous=row['measurementOriginNs'] if index==0 else slots[index-1]['endedNs'];assert s['intervalMs']==(s['endedNs']-previous)/1e6
   if mode=='off':assert s['request'] is None
   else:
    r=s['request'];assert r['request']['operation']['op']==profile['operations'][index%5]
    d=r['reply']['data'];assert d['format']==formats[index%5] and d['complete']==(d['droppedEvents']==0)
    assert len(d['events'])<=256 and len(json.dumps(d).encode())<=524288
  measured=slots[8:];summary=row['summary']
  for key,field in [('slotCpuMs','playerCpuMs'),('slotElapsedMs','intervalMs'),('latenessMs','latenessMs')]:assert summary[key]==stats([s[field] for s in measured])
  assert summary['measuredCpuMs']==sum(s['playerCpuMs'] for s in measured) and summary['measuredElapsedMs']==sum(s['intervalMs'] for s in measured)
  categories={}
  for op in profile['operations']:
   calls=[s['request'] for s in measured if s['request'] and s['request']['request']['operation']['op']==op]
   if mode=='uploads':assert len(calls)==20 and summary['requestLatency'][op]==stats([c['latencyMs'] for c in calls])
   else:assert not calls and summary['requestLatency'][op] is None
   categories[op]={'requests':len(calls),'events':sum(len(c['reply']['data']['events']) for c in calls),'droppedEvents':sum(c['reply']['data']['droppedEvents'] for c in calls),'incompleteReplies':sum(not c['reply']['data']['complete'] for c in calls)}
  groups.append({'repetition':repetition,'mode':mode,'readinessReads':len(readiness),'coldReadinessMs':row['coldReadinessMs'],'readinessSourceTicks':[r['reply']['data']['sourceTick'] for r in readiness],'sourceSession':readiness[-1]['reply']['data']['sourceSession'],'controlOwner':row['owner'],'summary':summary,'measuredSlotsLaterThan1ms':[{'slot':s['slot'],'latenessMs':s['latenessMs']} for s in measured if s['latenessMs']>1],'categories':categories,'normalCloseMs':row['close']['latencyMs'],'windows':[row['windowBefore'],row['windowAfter']]})
  rows.append(row)
assert len(rows)==6 and len({(r['pid'],r['creationFileTime100ns']) for r in rows})==6
comparisons=[]
for repetition in range(1,4):
 pair={r['mode']:r['summary'] for r in rows if r['repetition']==repetition};off=pair['off'];on=pair['uploads']
 comparisons.append({'repetition':repetition,'playerCpuDifferenceMs':on['measuredCpuMs']-off['measuredCpuMs'],'cpuPerElapsedRatioDifference':on['measuredCpuMs']/on['measuredElapsedMs']-off['measuredCpuMs']/off['measuredElapsedMs'],'meaning':'INDEPENDENT_PROCESS_DIFFERENCE_NOT_PURE_UPLOAD_CAUSAL_COST'})
assert comparisons==matrix['comparisons']
failures=[]
for name,reason in [('matrix-mlw4o9_e','WRONG_EQUALITY_OF_DISTINCT_CONTROL_AND_SOURCE_IDENTITIES'),('matrix-oiwtzps4','AMBIGUOUS_OWNED_TOP_LEVEL_WINDOWS')]:
 p=BASE/name/'result.json';d=read(p);verify(d,['hashes','artifacts']);assert d['status']=='FAIL' and len(d['cells'])==1
 r=read(p.parent/'1-off/result.json');assert r['status']=='FAIL' and not r['slots'] and r['forcedCleanup']
 failures.append({'report':ref(p),'reason':reason,'readinessRequests':len(r['readiness']),'samplingSlots':0,'forcedOwnedCleanup':True,'error':r['error']})
parent_path=BASE/'analysis-gt8eanyh/audit.json';parent=read(parent_path)
assert sha(parent_path)=='b2661b3a16238863709301d7dc8195f23c6cb592e98955c19a452573ab1db17b';verify(parent,['hashes','protected'])
docs=[ROOT/'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json',ROOT/'docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json',ROOT/'docs/ENGINE-FRAMEWORK-WORKFLOW.md']
status,assembly=map(read,docs[:2]);old_status,old_assembly=copy.deepcopy(status),copy.deepcopy(assembly)
assert 'currentPlayerUploadReadyPair' not in status and len(assembly['cases'])==24 and all(c['mappingStatus']=='STATIC_MAPPING_NOT_RUN' for c in assembly['cases'])
out=Path(tempfile.mkdtemp(prefix='ready-analysis-',dir=BASE))
for p in docs:(out/('before-'+p.name)).write_bytes(p.read_bytes())
limitations=[
 'Diagnostic collection only: same current debug SDK10 full-animation fixture and native binary, three independent off/uploads pairs. Semantic readiness precedes fixed8warm+100measured slots. All samples retained; no elapsed-time pass threshold, adaptive warmup, sample dropping, workload mutation or product change.',
 'The two readiness snapshots prove complete post-submission attribution of five expected mesh allocations with exact content hashes and advancing source Tick/frame, stable sourceSession/generation and positive aggregate selected-animation outputs. They do not prove GPU completion, all128 independently warmed skin outputs or thermal/stochastic steady state. Control owner and simulation sourceSession are distinct native identities, both checked within their own scopes.',
 'DPI96 and physical/logical1280x720 verified before/after each measurement on the owned PID/creation identity window selected by immutable package title. Winit helper candidate is recorded separately. Python/Node version and executable hashes, hardware/driver/power and input hashes are frozen before actors. OtherDPI, release build and other hardware remain unmeasured.',
 'The first two readiness actors failed before sampling: identity equality assumption and ambiguous owned helper window. Their source, all raw readiness replies and forced owned-process cleanup remain preserved. The earlier v2 startup-contaminated600samples and two incompatible profiling startup failures also remain unchanged. New data never replace failed or unfavorable data.',
 'GetProcessTimes sums Player threads with visible15.625ms quantization. Off retains required decode/window observers; independent-process normalized CPU differences are not pure upload causal cost, uninstrumented release performance or total-machine CPU percentages. Five categories have20samples each per repetition; do not pool them as100sample per-category performance qualification.',
 'All bounded upload replies preserve truncation and dropped-event counts. Collection PASS is not exhaustive event coverage. One endpoint GPU reply per cell is outside CPU sampling; complete CPU/GPU frame timing, child-tree memory, physical input latency and resource-level causal allocation remain NOT_RUN.',
 'Remaining2d/mixed/controller/texture-heavy profiles, ordinary human/MCP/GUI observation costs, performance/capacity, R16 memory/P65-02 and R18 closure remain. Second physical audio DEFERRED_NOT_RUN; original48tasks192cases, R17 dependency and formal33/48 unchanged.'
]
audit={'identity':'r17-player-upload-ready-pair-analysis/1','status':'SCOPED_READINESS_SEPARATED_DIAGNOSTIC_COLLECTED','functionalCollection':'PASS','workloadCapacity':'NOT_QUALIFIED','performanceQualification':'NOT_RUN','diagnostic':'MEASURED','parent':ref(parent_path),'profile':ref(profile_path),'matrix':ref(matrix_path),'failedReadinessEpochs':failures,'groups':groups,'comparisons':comparisons,'counts':{'cells':6,'readinessRequests':sum(len(r['readiness']) for r in rows),'warmSlots':48,'measuredSlots':600,'measuredUploadRequests':300,'normalCloses':6,'endpointGpuObservations':6,'windowGeometryReadings':12,'requestSamplesPerCategoryPerRepetition':20},'hashes':bindings,'protected':parent['protected'],'recorder':ref(Path(__file__)),'limitations':limitations,'qualification':'NOT_RUN','formalAdmission':False}
write(out/'audit.json',audit);entry={'status':audit['status'],'audit':ref(out/'audit.json'),'remaining':limitations,'qualification':'NOT_RUN','formalAdmission':False}
status['currentPlayerUploadReadyPair']=entry;assembly['references']['playerUploadReadyPair']=entry
note='上传观察开销已完成分离启动阶段的新诊断轮：先核验5模型实际分配和内容哈希、连续源Tick推进，再固定8次热身和100次采样；6个普通SDK10进程保留600测量时段、300次请求与6次正常关闭。前置绑定Python/Node身份，12次实测确认96DPI及逻辑/物理1280×720。控制owner与源session分开核验，游戏窗口按包标题区分Winit事件窗口；两个零采样脚本失败及旧启动积压样本完整保留。该结果仍是受限CPU/请求诊断，完整帧耗时、其他预设和宿主交付成本未完成，正式33/48不变。'
assembly['remainingWork']['system-resource-cost-attribution']+=' '+note
for case in assembly['cases']:
 if case['id'] in ['P88-02-C1','P88-02-C3','P88-02-C4']:case['reconciliation']+=' '+note
status['next']='在已冻结资源就绪与固定采样方案上推进2d/mixed/controller/texture-heavy诊断及普通人类/MCP/GUI观察成本，核对各预设真实准入与容量，不将局部诊断提升为完整帧/性能资格；继续保留R16依赖、第二真实音频暂缓、48任务192案例和正式33/48。'
write(docs[1],assembly);status['currentOriginalCaseAssembly']['sha256']=sha(docs[1]);write(docs[0],status)
heading,newline,rest=docs[2].read_text(encoding='utf8').partition('\n');docs[2].write_text(heading+newline+'\n2026-10-14 R17上传观察就绪分离：'+note+' 见[就绪分离诊断](../'+(out/'audit.json').relative_to(ROOT).as_posix()+')。\n'+rest,encoding='utf8')
actual,mapped=map(read,docs[:2]);actual.pop('currentPlayerUploadReadyPair')
for key in ['next','currentOriginalCaseAssembly']:actual[key]=old_status[key]
assert actual==old_status
mapped['references'].pop('playerUploadReadyPair');mapped['remainingWork']=old_assembly['remainingWork']
for case,old in zip(mapped['cases'],old_assembly['cases'],strict=True):
 if case['id'] in ['P88-02-C1','P88-02-C3','P88-02-C4']:assert case['reconciliation']==old['reconciliation']+' '+note;case['reconciliation']=old['reconciliation']
assert mapped==old_assembly
for p,h in parent['protected'].items():assert sha(p)==h
write(out/'registration.json',{'audit':entry['audit'],'docs':{str(p):sha(p) for p in docs},'protected':parent['protected'],'formalAdmission':False})
print(json.dumps({'audit':entry['audit'],'counts':audit['counts'],'comparisons':comparisons,'lateMeasuredCounts':[len(g['measuredSlotsLaterThan1ms']) for g in groups]}))
