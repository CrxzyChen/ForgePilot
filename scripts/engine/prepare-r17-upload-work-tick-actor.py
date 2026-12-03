"""Build a separately frozen work-aligned actor; retain prior wall-clock actors."""
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
source=(ROOT/'scripts/engine/measure-r17-player-upload-controller-pair.py').read_text(encoding='utf8')
source=source.replace('r17-upload-controller-mixed-pair\';base.mkdir', 'r17-upload-work-tick-pair\';base.mkdir')
source=source.replace("profile=read(PROFILE);fixture_path", "work_path=ROOT/'docs/testing/R17-UPLOAD-WORK-TICK-PAIR-v1.json';work=read(work_path)\nassert PROFILE in [(ROOT/p).resolve() for p in work['profiles']]\nprofile=read(PROFILE);profile['wallClockParentIdentity']=profile['identity'];profile['identity']='r17-upload-work-tick-'+profile['preset']['id']+'/1';profile['workTicks']=work['ticks'];profile['workMethod']=work['method'];profile.pop('intervalMs');fixture_path")
source=source.replace('inputs=[PROFILE,','inputs=[PROFILE,work_path,')
source=source.replace("row={'repetition':rep", "boundary_queue=queue.Queue();boundary_ticks=set(range(work['ticks']['warmStart'],work['ticks']['measureEnd']+1,work['ticks']['intervalTicks']));boundaries=[]\n row={'repetition':rep",1)
source=source.replace("elif value.get('kind')=='native-window-input-trace/1':traces.append({'receivedNs':received,**value})", """elif value.get('kind')=='native-window-input-trace/1':
      trace={'receivedNs':received,**value};traces.append(trace)
      if value['stage']=='inputs-committed' and value['tick'] in boundary_ticks:
       began=time.perf_counter_ns();process=cpu(handle);ended=time.perf_counter_ns();assert process['creationFileTime100ns']==birth
       event={'tick':value['tick'],'traceSequence':value['sequence'],'nativeAtMicros':value['atMicros'],'receivedNs':received,'cpuQueryStartedNs':began,'cpuQueryEndedNs':ended,'process':process}
       boundaries.append(event);boundary_queue.put(event)""")
start=source.index("  origin=time.perf_counter_ns();row['measurementOriginNs']");end=source.index("  row['windowAfter']=",start)
source=source[:start]+'''  committed=[t for t in traces if t['stage']=='inputs-committed'];assert committed and committed[-1]['tick']<work['ticks']['warmStart'],'readiness missed frozen warm-start Tick'
  row['lastCommitBeforeWarmWait']=committed[-1];row['workBoundaries']=boundaries
  for index,target in enumerate(range(work['ticks']['warmStart'],work['ticks']['measureEnd']+1,work['ticks']['intervalTicks'])):
   boundary=boundary_queue.get(timeout=10);assert boundary['tick']==target
   if target==work['ticks']['measureEnd']:break
   began=time.perf_counter_ns();request=None
   if mode=='uploads':
    op=profile['operations'][index%5];request=call(op,f'sample:{index}');reply=request['reply']
    assert reply['status'].endswith('UPLOADS_OBSERVED'),reply
    d=reply['data'];formats=['native-player-sprite-upload-events/1','native-player-static-upload-events/1','native-player-mesh-upload-events/1','native-player-controller-upload-events/2','native-player-frame-upload-events/2']
    assert d['format']==formats[index%5] and len(d['events'])<=256 and len(json.dumps(d).encode())<=524288 and request['replyBytes']<=540672
    assert d['complete']==(d['droppedEvents']==0)
   ended=time.perf_counter_ns()
   row['slots'].append({'slot':index,'phase':'warm' if index<8 else 'measured','tick':target,'startedNs':began,'endedNs':ended,'triggerDelayMs':(began-boundary['receivedNs'])/1e6,'request':request})
   assert (ended-started)/1e9<profile['limits']['cellSeconds'],'fixed cell deadline exceeded'
  assert len(boundaries)==109 and len(row['slots'])==108
  for slot,left,right in zip(row['slots'],boundaries,boundaries[1:]):
   slot['playerCpuMs']=(right['process']['cpu100ns']-left['process']['cpu100ns'])/10000
   slot['intervalMs']=(right['cpuQueryEndedNs']-left['cpuQueryEndedNs'])/1e6
   slot['nativeElapsedMs']=(right['nativeAtMicros']-left['nativeAtMicros'])/1000
  assert all(s['request'] is None or s['request']['receivedNs']<=boundaries[-1]['cpuQueryStartedNs'] for s in row['slots'] if s['phase']=='measured'),'request crosses frozen measurement endpoint'
'''+source[end:]
start=source.index("  measured=[s for s in row['slots']");end=source.index("  row['status']='PASS'",start)
source=source[:start]+'''  measured=row['slots'][8:];assert len(measured)==100
  commits=[t for t in traces if t['stage']=='inputs-committed'];assert [t['tick'] for t in commits]==list(range(1,commits[-1]['tick']+1))
  left,right=boundaries[8],boundaries[-1];assert [left['tick'],right['tick']]==[128,728]
  presented=[t for t in traces if t['stage']=='present-submitted' and left['receivedNs']<t['receivedNs']<=right['receivedNs']]
  row['summary']={'measuredTicks':600,'tickRange':[128,728],'slotCpuMs':stats([s['playerCpuMs'] for s in measured]),'slotElapsedMs':stats([s['intervalMs'] for s in measured]),'triggerDelayMs':stats([s['triggerDelayMs'] for s in measured]),'measuredCpuMs':(right['process']['cpu100ns']-left['process']['cpu100ns'])/10000,'measuredElapsedMs':(right['cpuQueryEndedNs']-left['cpuQueryEndedNs'])/1e6,'nativeElapsedMs':(right['nativeAtMicros']-left['nativeAtMicros'])/1000,'cpuQueryWidthMs':stats([(b['cpuQueryEndedNs']-b['cpuQueryStartedNs'])/1e6 for b in boundaries[8:]]),'receiptToCpuQueryMs':stats([(b['cpuQueryStartedNs']-b['receivedNs'])/1e6 for b in boundaries[8:]]),'requestLatency':{op:stats([s['request']['latencyMs'] for s in measured if s['request'] and s['request']['request']['operation']['op']==op]) for op in profile['operations']},'presentations':len(presented),'distinctPresentedTicks':len({t['tick'] for t in presented}),'replyBytes':sum(s['request']['replyBytes'] for s in measured if s['request']),'recordedEvents':sum(len(s['request']['reply']['data']['events']) for s in measured if s['request'])}
  if mode=='uploads':assert all(v['n']==20 for v in row['summary']['requestLatency'].values())
'''+source[end:]
source=source.replace("'INDEPENDENT_PROCESS_DIFFERENCE_NOT_PURE_UPLOAD_CAUSAL_COST'", "'SAME_COMMITTED_TICK_RANGE_EXTERNAL_CPU_BOUNDARIES_NOT_PURE_CAUSAL_COST'")
source=source.replace("'cpuPerElapsedRatioDifference':on", "'elapsedDifferenceMs':on['measuredElapsedMs']-off['measuredElapsedMs'],'cpuPerElapsedRatioDifference':on")
destination=ROOT/'scripts/engine/measure-r17-player-upload-work-tick-pair.py';assert not destination.exists();destination.write_text(source,encoding='utf8');print(destination)
