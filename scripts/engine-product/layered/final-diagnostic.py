"""Join retained domain work to phases using the recorder's single epoch and exact presents."""
import argparse,bisect,json,math
from pathlib import Path
from sources import ROOT,sha,write_new
p=argparse.ArgumentParser();p.add_argument('label');p.add_argument('attempt');a=p.parse_args();b=ROOT/'artifacts/engine-product/N11';cost=b/('final-cost-'+a.label+'-01');out=b/('final-diagnostic-'+a.label+'-'+a.attempt);out.mkdir(exist_ok=False)
read=lambda p:json.loads(p.read_bytes())
c=read(cost/'result.json');frames=read(cost/'frames.json');traces=read(cost/'diagnostic-traces.json');assert c['diagnostic']=='tails' and c['gpuPassProfile']=='off'
render=[v for v in traces if v['owner']=='render'];assert len(render)==1;render=render[0]
assert render['mode']=='tails' and render['status']=='MEASURED' and render['omitted']==0
for key in ['resourceReadsOmitted','dependencyWaitsOmitted','restoreSpritesOmitted']:assert render[key]==0,key
bounds=sorted({(r['startNs'],r['endNs'],r['tick']) for r in render['rows'] if r['stage']=='render.frame'});assert len(bounds)==render['framesObserved'];assert all(bounds[i][1]<=bounds[i+1][0] for i in range(len(bounds)-1));starts=[r[0] for r in bounds]
points=sorted([r for r in render['rows'] if r['stage']=='render.presented'],key=lambda r:r['startNs']);assert len(points)==len(frames)
by_present={};offsets=[]
for point,frame in zip(points,frames,strict=True):
 i=bisect.bisect_right(starts,point['startNs'])-1;assert i>=0 and bounds[i][0]<=point['startNs']<=bounds[i][1] and bounds[i][2]==point['tick']==frame['tick']
 assert i not in by_present.values();by_present[frame['presentation']]=i;offsets.append(point['startNs']-frame['atMicros']*1000)
def stats(v):
 v=sorted(v);return dict(count=0,status='NOT_CAPTURED') if not v else dict(count=len(v),p50=v[math.ceil(len(v)*.5)-1],p95=v[math.ceil(len(v)*.95)-1],p99=v[math.ceil(len(v)*.99)-1],max=v[-1])
window={}
for name,phase in c['phases'].items():
 if not phase.get('firstPresentation'):continue
 lo=bounds[by_present[phase['firstPresentation']]][0];hi=bounds[by_present[phase['lastPresentation']]][1]
 if name=='startupFirst5s':lo=0
 window[name]=(lo,hi)
# Every native trace owner uses render_timeline::EPOCH (one OnceLock<Instant>).
# Only this same-recorder epoch is used for phase attribution. Never convert to
# the separate observation clock or subtract wall intervals from OS CPU time.
phases={}
for name,(lo,hi) in window.items():
 groups={};seen=set();reads=[]
 for trace in traces:
  for r in trace['rows']:
   if not lo<=r['startNs']<hi:continue
   identity=(trace['owner'],json.dumps(r,sort_keys=True))
   if identity in seen:continue
   seen.add(identity);groups.setdefault((trace['owner'],r['stage']),[]).append(r)
  for readrow in trace.get('resourceReads',[]):
   if lo<=readrow['startedNs']<hi:reads.append(readrow)
 values=[]
 for (owner,stage),rows in groups.items():
  if not any(k in stage for k in ['allocate','buffer-create','staging-create','copy','changed-bytes','decode','read','parse','upload','restore','save','render.frame']):continue
  values.append(dict(owner=owner,stage=stage,observedOperations=sum(r['samples'] if r.get('samples') is not None else 1 for r in rows),wallMs=stats([(r['endNs']-r['startNs'])/1e6 for r in rows]),osAccountedCpuMs=stats([r['cpuTimeNs']/1e6 for r in rows if r.get('cpuTimeNs') is not None]),threadCycles=stats([r['threadCycles'] for r in rows if r.get('threadCycles') is not None])))
 resource_stages={}
 for job in reads:
  for detail in job['stages']:
   resource_stages.setdefault(detail['stage'],[]).append(detail)
 resource_summary={stage:dict(observedOperations=sum(r['samples'] if r.get('samples') is not None else 1 for r in rs),wallMs=stats([(r['endNs']-r['startNs'])/1e6 for r in rs]),osAccountedCpuMs=stats([r['cpuTimeNs']/1e6 for r in rs if r.get('cpuTimeNs') is not None]),threadCycles=stats([r['threadCycles'] for r in rs if r.get('threadCycles') is not None])) for stage,rs in resource_stages.items()}
 read_cost=dict(count=len(reads),executionWallMs=stats([r['executionNs']/1e6 for r in reads]),osAccountedCpuMs=stats([r['cpuTimeNs']/1e6 for r in reads if r.get('cpuTimeNs') is not None]),queuedToStartMs=stats([(r['startedNs']-r['queuedNs'])/1e6 for r in reads]),omittedNestedStages=sum(r['stagesOmitted'] for r in reads),stages=resource_summary)
 phases[name]=dict(recorderBoundsNs=[lo,hi],stages=values,resourceReads=reads,resourceReadCost=read_cost,coverage='Retained diagnostic rows and bounded resource reads beginning in this phase. Counts are observed operations at named production sites, not all allocator calls or whole-run copy bytes. Spans can cross phase ends; nested durations must not be summed.',status='MEASURED_RETAINED_DETAIL' if values or reads else 'NO_RETAINED_DETAIL')
clock_range=(max(offsets)-min(offsets))/1000
write_new(out/'phases.json',phases)
write_new(out/'result.json',dict(status='PASS_EXACT_PRESENTATION_JOIN',label=a.label,presentations=len(frames),frameAttempts=len(bounds),retainedTails=len(render['selectedFrames']),warmupTick=0,clockMapping=dict(status='PASS_ORIGINAL_LIMIT' if clock_range<=1000 else 'FAIL_ORIGINAL_RANGE_LIMIT_EXCEEDED',rangeUs=clock_range,thresholdUs=1000,applied=False),omissions=c['diagnosticOmissions'],phases={k:v['status'] for k,v in phases.items()},scope='Phase association within one native recorder epoch; exact ordinal/tick/frame enclosure for presented frames. Retained-tail selection is biased and not a full allocator profile. No uninstrumented performance qualification.'))
write_new(out/'inputs.json',{str(p.relative_to(ROOT)):sha(p) for p in [Path(__file__).resolve(),cost/'result.json',cost/'frames.json',cost/'diagnostic-traces.json']})
print('DIAGNOSTIC',a.label,len(frames),'presentations',len(phases),'phase windows')
