"""Verify the readiness-separated epoch without promoting performance qualification."""
import copy,hashlib,json,math,sys,tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2];BASE=ROOT/'artifacts/engine-functional/r17-upload-work-tick-pair';CACHE={};bindings={}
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
  for p,h in d.get(field,{}).items():
   actual=Path(p).resolve()
   assert sha(actual)==h,p;bindings[str(actual)]=h
def stats(values):
 values=sorted(values);return {'n':len(values),'p50':values[math.ceil(len(values)*.5)-1],'p95':values[math.ceil(len(values)*.95)-1],'max':values[-1]}
matrix_path=Path(sys.argv[1]).resolve();matrix=read(matrix_path)
assert matrix['status']=='PASS' and not matrix['changedInputs'];verify(matrix,['hashes','artifacts'])
profile_path=Path(sys.argv[2]).resolve();profile=read(profile_path)
work_path=ROOT/'docs/testing/R17-UPLOAD-WORK-TICK-PAIR-v1.json';work=read(work_path)
assert profile_path in [(ROOT/p).resolve() for p in work['profiles']]
profile['wallClockParentIdentity']=profile['identity'];profile['identity']='r17-upload-work-tick-'+profile['preset']['id']+'/1';profile['workTicks']=work['ticks'];profile['workMethod']=work['method'];profile.pop('intervalMs')
assert matrix['identity']==profile['identity'] and profile['preset']['id'] in ['controller','mixed-controller-sprites']
preactor=read(matrix_path.parent/'preactor.json');assert preactor['actorsStarted']==0 and preactor['profile']==profile
for tool in preactor['toolIdentity'].values():assert tool['version'] and sha(tool['executable'])==tool['sha256'];bindings[tool['executable']]=tool['sha256']
fixture=read(ROOT/profile['fixture']);assert fixture['preset']==profile['preset'] and fixture['preset']['actors']==32 and fixture['preset']['parts']==4 and fixture['preset']['skins']==128 and fixture['preset']['staticDrawables']==512
assert preactor['expectedResources']==fixture['expectedResources']==profile['readiness']['resources']
assert preactor['expectedController']==fixture['expectedController']
assert len(preactor['expectedResources'])==(6 if profile['preset']['sprites'] else 5)
for r in preactor['expectedResources']:assert sha(Path(fixture['root'])/r['path'])==r['sha256']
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
  assert row['windowBefore']['observedNs']<row['workBoundaries'][0]['receivedNs']<row['windowAfter']['observedNs']
  readiness=row['readiness'];assert 2<=len(readiness)<=100 and row['coldReadinessMs']<=30000
  last=None;first_established=None
  for index,observation in enumerate(readiness):
   assert observation['request']['operation']['op']=='read-renderer-resources' and observation['reply']['status']=='RENDERER_OBSERVED'
   d=observation['reply']['data'];assert d['format']=='native-player-renderer-resources/3'
   sources={(r['kind'],s['path'],s['sha256'],r['payloadBytes']) for r in d['records'] for s in r['sources']}
   ready=(d['complete'] and d['droppedRecords']==0 and not d['sourceAliasesTruncated'] and d['drawItemsTruncated']==0
    and isinstance(d['sourceSession'],str) and bool(d['sourceSession']) and isinstance(d['sourceGeneration'],int) and d['sourceGeneration']>0
    and isinstance(d['sourceTick'],int) and d['sourceTick']>0 and d['frame']>0
    and all((r['kind'],r['path'],r['sha256'],r['payloadBytes']) in sources for r in preactor['expectedResources'])
    and all(d['dynamicPayloadBytes'][key]>0 for key in profile['readiness']['dynamicPayloads']))
   assert ready==observation['semanticReady']
   if ready and last is not None and d['sourceTick']>last['sourceTick'] and d['frame']>last['frame'] and all(d[k]==last[k] for k in ['sourceSession','sourceGeneration','deviceGeneration']):
    assert first_established is None;first_established=index
   last=d if ready else None
  assert first_established==len(readiness)-1 and readiness[-1]['receivedNs']<=row['windowBefore']['observedNs']
  observation=row['controllerReady'];controller=observation['reply']['data'];expected=fixture['expectedController']
  assert observation['request']['operation']['op']=='read-controller-gpu' and observation['reply']['status']=='CONTROLLER_GPU_OBSERVED'
  assert readiness[-1]['receivedNs']<=observation['startedNs']<=observation['receivedNs']<=row['windowBefore']['observedNs']
  assert controller['format']=='native-player-controller-gpu/1' and controller['resources']==expected['resources']
  last=readiness[-1]['reply']['data'];assert controller['source']['session']==last['sourceSession'] and controller['source']['scene']==expected['sceneId'] and controller['source']['revision']
  assert controller['source']['tick']>=last['sourceTick'] and controller['deviceGeneration']==last['deviceGeneration']
  updated=controller['updatedInstances'];assert 0<len(updated)<=32 and len(set(updated))==len(updated) and set(updated)<=set(expected['instances'])
  assert controller['partDeformations']==len(updated)*4 and [p['stage'] for p in controller['passes']]==['morph-skin','validate-pack']
  for p in controller['passes']:assert int(p['rawEnd'])>=int(p['rawStart']) and abs(p['durationMs']-(int(p['rawEnd'])-int(p['rawStart']))*controller['timestampPeriodNs']/1e6)<1e-9
  assert int(controller['passes'][0]['rawEnd'])<=int(controller['passes'][1]['rawStart']) and len(json.dumps(controller,separators=(',',':')).encode())<=16384
  slots=row['slots'];assert len(slots)==108 and [s['slot'] for s in slots]==list(range(108))
  formats=['native-player-sprite-upload-events/1','native-player-static-upload-events/1','native-player-mesh-upload-events/1','native-player-controller-upload-events/2','native-player-frame-upload-events/2']
  all_calls=readiness+[row['controllerReady']]+[s['request'] for s in slots if s['request']]+[row['endpointGpu'],row['close']]
  for call in all_calls:
   matches=[v for v in wire if v['value'].get('requestId')==call['request']['requestId']];assert len(matches)==1
   v=matches[0];assert v['value']==call['reply'] and v['bytes']==call['replyBytes'] and v['receivedNs']==call['receivedNs']
   assert call['reply']['owner']==call['request']['owner']==row['owner'] and call['replyBytes']<=540672
   assert call['latencyMs']==(call['receivedNs']-call['startedNs'])/1e6
  assert len([v for v in wire if v['value'].get('status','').endswith('UPLOADS_OBSERVED')])==(108 if mode=='uploads' else 0)
  boundaries=row['workBoundaries'];assert [b['tick'] for b in boundaries]==list(range(80,729,6))
  assert row['lastCommitBeforeWarmWait']['tick']<80
  commits=[t for t in traces if t['stage']=='inputs-committed'];assert [t['tick'] for t in commits]==list(range(1,commits[-1]['tick']+1))
  for boundary in boundaries:
   trace=next(t for t in commits if t['tick']==boundary['tick'])
   assert boundary['traceSequence']==trace['sequence'] and boundary['nativeAtMicros']==trace['atMicros'] and boundary['receivedNs']==trace['receivedNs']
   assert boundary['receivedNs']<=boundary['cpuQueryStartedNs']<=boundary['cpuQueryEndedNs'] and boundary['process']['creationFileTime100ns']==row['creationFileTime100ns']
  for index,s in enumerate(slots):
   left,right=boundaries[index:index+2]
   assert s['phase']==('warm' if index<8 else 'measured') and s['tick']==left['tick'] and s['playerCpuMs']>=0
   assert s['triggerDelayMs']==(s['startedNs']-left['receivedNs'])/1e6 and s['triggerDelayMs']>=0
   assert s['intervalMs']==(right['cpuQueryEndedNs']-left['cpuQueryEndedNs'])/1e6
   assert s['nativeElapsedMs']==(right['nativeAtMicros']-left['nativeAtMicros'])/1000
   assert s['playerCpuMs']==(right['process']['cpu100ns']-left['process']['cpu100ns'])/10000
   if mode=='off':assert s['request'] is None
   else:
    r=s['request'];assert r['request']['operation']['op']==profile['operations'][index%5]
    d=r['reply']['data'];assert d['format']==formats[index%5] and d['complete']==(d['droppedEvents']==0)
    assert len(d['events'])<=256 and len(json.dumps(d).encode())<=524288
    if index>=8:assert r['receivedNs']<=boundaries[-1]['cpuQueryStartedNs']
  measured=slots[8:];summary=row['summary'];left,right=boundaries[8],boundaries[-1]
  assert summary['measuredTicks']==600 and summary['tickRange']==[128,728]
  for key,field in [('slotCpuMs','playerCpuMs'),('slotElapsedMs','intervalMs'),('triggerDelayMs','triggerDelayMs')]:assert summary[key]==stats([s[field] for s in measured])
  assert summary['measuredCpuMs']==sum(s['playerCpuMs'] for s in measured)==(right['process']['cpu100ns']-left['process']['cpu100ns'])/10000
  assert summary['measuredElapsedMs']==(right['cpuQueryEndedNs']-left['cpuQueryEndedNs'])/1e6 and abs(summary['measuredElapsedMs']-sum(s['intervalMs'] for s in measured))<1e-8
  assert summary['nativeElapsedMs']==(right['nativeAtMicros']-left['nativeAtMicros'])/1000
  assert summary['cpuQueryWidthMs']==stats([(b['cpuQueryEndedNs']-b['cpuQueryStartedNs'])/1e6 for b in boundaries[8:]])
  assert summary['receiptToCpuQueryMs']==stats([(b['cpuQueryStartedNs']-b['receivedNs'])/1e6 for b in boundaries[8:]])
  presented=[t for t in traces if t['stage']=='present-submitted' and left['receivedNs']<t['receivedNs']<=right['receivedNs']]
  assert summary['presentations']==len(presented) and summary['distinctPresentedTicks']==len({t['tick'] for t in presented})
  categories={}
  for op in profile['operations']:
   calls=[s['request'] for s in measured if s['request'] and s['request']['request']['operation']['op']==op]
   if mode=='uploads':assert len(calls)==20 and summary['requestLatency'][op]==stats([c['latencyMs'] for c in calls])
   else:assert not calls and summary['requestLatency'][op] is None
   categories[op]={'requests':len(calls),'events':sum(len(c['reply']['data']['events']) for c in calls),'droppedEvents':sum(c['reply']['data']['droppedEvents'] for c in calls),'incompleteReplies':sum(not c['reply']['data']['complete'] for c in calls)}
  groups.append({'repetition':repetition,'mode':mode,'readinessReads':len(readiness),'coldReadinessMs':row['coldReadinessMs'],'readinessSourceTicks':[r['reply']['data']['sourceTick'] for r in readiness],'sourceSession':readiness[-1]['reply']['data']['sourceSession'],'controlOwner':row['owner'],'summary':summary,'triggersDelayedOver1ms':[{'slot':s['slot'],'triggerDelayMs':s['triggerDelayMs']} for s in measured if s['triggerDelayMs']>1],'categories':categories,'normalCloseMs':row['close']['latencyMs'],'windows':[row['windowBefore'],row['windowAfter']],'controllerReady':row['controllerReady'],'readyResourceData':readiness[-1]['reply']['data']})
  rows.append(row)
assert len(rows)==6 and len({(r['pid'],r['creationFileTime100ns']) for r in rows})==6
comparisons=[]
for repetition in range(1,4):
 pair={r['mode']:r['summary'] for r in rows if r['repetition']==repetition};off=pair['off'];on=pair['uploads']
 comparisons.append({'repetition':repetition,'playerCpuDifferenceMs':on['measuredCpuMs']-off['measuredCpuMs'],'elapsedDifferenceMs':on['measuredElapsedMs']-off['measuredElapsedMs'],'cpuPerElapsedRatioDifference':on['measuredCpuMs']/on['measuredElapsedMs']-off['measuredCpuMs']/off['measuredElapsedMs'],'meaning':'SAME_COMMITTED_TICK_RANGE_EXTERNAL_CPU_BOUNDARIES_NOT_PURE_CAUSAL_COST'})
assert comparisons==matrix['comparisons']
out=Path(tempfile.mkdtemp(prefix='verified-',dir=BASE))
write(out/'verification.json',{'identity':'r17-upload-work-tick-pair-verification/1','status':'PASS','matrix':ref(matrix_path),'profile':ref(profile_path),'preset':profile['preset'],'groups':groups,'comparisons':comparisons,'hashes':bindings,'verifier':ref(Path(__file__)),'counts':{'cells':6,'readinessRequests':sum(len(r['readiness']) for r in rows),'controllerGpuReadyRequests':6,'warmSlots':48,'measuredSlots':600,'measuredUploadRequests':300,'normalCloses':6,'windowGeometryReadings':12,'measuredCommittedTicks':3600,'cpuBoundarySamples':654},'qualification':'NOT_RUN','formalAdmission':False})
print(json.dumps({'verification':ref(out/'verification.json'),'preset':profile['preset']['id'],'comparisons':comparisons,'delayedTriggers':[len(g['triggersDelayedOver1ms']) for g in groups]}))
