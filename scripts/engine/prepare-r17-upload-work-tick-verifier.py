"""Keep readiness/ownership assertions and audit fixed native commit boundaries."""
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
source=(ROOT/'scripts/engine/verify-r17-player-upload-controller-pair.py').read_text(encoding='utf8')
source=source.replace("BASE=ROOT/'artifacts/engine-functional/r17-upload-controller-mixed-pair'", "BASE=ROOT/'artifacts/engine-functional/r17-upload-work-tick-pair'")
needle="profile_path=Path(sys.argv[2]).resolve();profile=read(profile_path)"
addition=needle+"\nwork_path=ROOT/'docs/testing/R17-UPLOAD-WORK-TICK-PAIR-v1.json';work=read(work_path)\nassert profile_path in [(ROOT/p).resolve() for p in work['profiles']]\nprofile['wallClockParentIdentity']=profile['identity'];profile['identity']='r17-upload-work-tick-'+profile['preset']['id']+'/1';profile['workTicks']=work['ticks'];profile['workMethod']=work['method'];profile.pop('intervalMs')"
source=source.replace(needle,addition)
source=source.replace("row['windowBefore']['observedNs']<=row['measurementOriginNs']<row['windowAfter']['observedNs']", "row['windowBefore']['observedNs']<row['workBoundaries'][0]['receivedNs']<row['windowAfter']['observedNs']")
start=source.index('  for index,s in enumerate(slots):');end=source.index('  categories={}',start)
source=source[:start]+'''  boundaries=row['workBoundaries'];assert [b['tick'] for b in boundaries]==list(range(80,729,6))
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
'''+source[end:]
source=source.replace("'measuredSlotsLaterThan1ms':[{'slot':s['slot'],'latenessMs':s['latenessMs']} for s in measured if s['latenessMs']>1]", "'triggersDelayedOver1ms':[{'slot':s['slot'],'triggerDelayMs':s['triggerDelayMs']} for s in measured if s['triggerDelayMs']>1]")
source=source.replace("'INDEPENDENT_PROCESS_DIFFERENCE_NOT_PURE_UPLOAD_CAUSAL_COST'", "'SAME_COMMITTED_TICK_RANGE_EXTERNAL_CPU_BOUNDARIES_NOT_PURE_CAUSAL_COST'")
source=source.replace("'cpuPerElapsedRatioDifference':on", "'elapsedDifferenceMs':on['measuredElapsedMs']-off['measuredElapsedMs'],'cpuPerElapsedRatioDifference':on")
source=source.replace("'r17-upload-controller-pair-verification/1'", "'r17-upload-work-tick-pair-verification/1'")
source=source.replace("'windowGeometryReadings':12", "'windowGeometryReadings':12,'measuredCommittedTicks':3600,'cpuBoundarySamples':654")
source=source.replace("'lateMeasuredCounts':[len(g['measuredSlotsLaterThan1ms']) for g in groups]", "'delayedTriggers':[len(g['triggersDelayedOver1ms']) for g in groups]")
destination=ROOT/'scripts/engine/verify-r17-player-upload-work-tick-pair.py';assert not destination.exists();destination.write_text(source,encoding='utf8');print(destination)
