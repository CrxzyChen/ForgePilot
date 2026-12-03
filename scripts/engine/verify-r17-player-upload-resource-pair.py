"""Verify the readiness-separated epoch without promoting performance qualification."""
import copy,hashlib,json,math,sys,tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2];BASE=ROOT/'artifacts/engine-functional/r17-upload-2d-texture-pair';CACHE={};bindings={}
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
   if actual==ROOT/'scripts/engine/prepare-r17-upload-2d-texture-pair.mjs' and sha(actual)!=h:
    actual=Path(sys.argv[3]).resolve();assert actual.name=='fixture-generator-before-lint.mjs'
   assert sha(actual)==h,p;bindings[str(actual)]=h
def stats(values):
 values=sorted(values);return {'n':len(values),'p50':values[math.ceil(len(values)*.5)-1],'p95':values[math.ceil(len(values)*.95)-1],'max':values[-1]}
matrix_path=Path(sys.argv[1]).resolve();matrix=read(matrix_path)
assert matrix['status']=='PASS' and not matrix['changedInputs'];verify(matrix,['hashes','artifacts'])
profile_path=Path(sys.argv[2]).resolve();profile=read(profile_path)
assert matrix['identity']==profile['identity'] and profile['preset']['id'] in ['sprite-atlas','texture-64']
preactor=read(matrix_path.parent/'preactor.json');assert preactor['actorsStarted']==0 and preactor['profile']==profile
for tool in preactor['toolIdentity'].values():assert tool['version'] and sha(tool['executable'])==tool['sha256'];bindings[tool['executable']]=tool['sha256']
fixture=read(ROOT/profile['fixture']);assert fixture['preset']==profile['preset'] and fixture['preset']['sprites']==64
assert preactor['expectedResources']==fixture['expectedResources']==profile['readiness']['resources']
assert len(preactor['expectedResources'])==profile['preset']['textures']
for r in preactor['expectedResources']:assert sha(Path(fixture['root'])/r['path'])==r['sha256'] and r['payloadBytes']==profile['preset']['width']*profile['preset']['height']*4
assert sum(r['payloadBytes'] for r in preactor['expectedResources'])==profile['preset']['textureLogicalPayloadBytes']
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
   sources={(r['kind'],s['path'],s['sha256'],r['payloadBytes']) for r in d['records'] for s in r['sources']}
   ready=(d['complete'] and d['droppedRecords']==0 and not d['sourceAliasesTruncated'] and d['drawItemsTruncated']==0
    and isinstance(d['sourceSession'],str) and bool(d['sourceSession']) and isinstance(d['sourceGeneration'],int) and d['sourceGeneration']>0
    and isinstance(d['sourceTick'],int) and d['sourceTick']>0 and d['frame']>0
    and all((r['kind'],r['path'],r['sha256'],r['payloadBytes']) in sources for r in preactor['expectedResources'])
    and d['dynamicPayloadBytes']['spriteInstances']>0)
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
out=Path(tempfile.mkdtemp(prefix='verified-',dir=BASE))
write(out/'verification.json',{'identity':'r17-upload-resource-pair-verification/1','status':'PASS','matrix':ref(matrix_path),'profile':ref(profile_path),'preset':profile['preset'],'groups':groups,'comparisons':comparisons,'hashes':bindings,'verifier':ref(Path(__file__)),'counts':{'cells':6,'readinessRequests':sum(len(r['readiness']) for r in rows),'warmSlots':48,'measuredSlots':600,'measuredUploadRequests':300,'normalCloses':6,'windowGeometryReadings':12},'qualification':'NOT_RUN','formalAdmission':False})
print(json.dumps({'verification':ref(out/'verification.json'),'preset':profile['preset']['id'],'comparisons':comparisons,'lateMeasuredCounts':[len(g['measuredSlotsLaterThan1ms']) for g in groups]}))
