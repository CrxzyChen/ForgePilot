"""Per-phase cost accounting for source-bound ordinary A/B runs, without clock conversion."""
import argparse,json,math,statistics,re
from pathlib import Path
from sources import ROOT,sha,write_new
p=argparse.ArgumentParser();p.add_argument('label');p.add_argument('attempt');a=p.parse_args();base=ROOT/'artifacts/engine-product/N11/ordinary';folder=base/a.label;out=ROOT/'artifacts/engine-product/N11'/('final-cost-'+a.label+'-'+a.attempt);out.mkdir(exist_ok=False);pins={}
def read(path):
 q=Path(path);pins[q.relative_to(ROOT).as_posix()]=sha(q);return json.loads(q.read_bytes())
def stats(values):
 values=sorted(float(v) for v in values if v is not None);assert all(math.isfinite(v) and v>=0 for v in values)
 return {'count':0,'status':'NOT_MEASURED'} if not values else dict(count=len(values),min=values[0],p50=values[max(0,math.ceil(len(values)*.5)-1)],p95=values[max(0,math.ceil(len(values)*.95)-1)],p99=values[max(0,math.ceil(len(values)*.99)-1)],max=values[-1])
def unique(rows,key):
 d={key(v):v for v in rows};assert len(d)==len(rows),'duplicate identity';return d
validation=read(base/(a.label+'-analysis.json'));assert validation['status']=='PASS';v=validation['rows'][0];assert len(v['checks'])==51 and all(v['checks'].values())
raw=read(folder/'observation.json');method=read(folder/'method.json');terminal=read(base/('run-'+a.label+'-terminal.json'));bound=read(base/('run-'+a.label+'-sources.json'))
assert terminal['exit']==0 and terminal['sourcesUnchanged'] and terminal['processesRetired'] and not terminal['timedOut']
assert not raw['observation']['overflow'] and not raw['observation']['omittedInputEvents'] and not raw['renderService']['samplesTruncated']
cpu=raw['completeFrameTimings'];gpu=raw['gpuFrameTimings'];pr=raw['observation']['presentationRows']
assert cpu['status']==gpu['status']=='MEASURED' and gpu['omittedSubmissions']==0 and not gpu['scopeErrors'] and cpu['pendingCallbacks']==0 and cpu['unretainedUnsampled']['presentations']==0
cmap=unique(cpu['rows'],lambda x:x['presentation']);gmap=unique(gpu['samples'],lambda x:x['observation']['id']);rmap=unique([x for x in raw['renderService']['samples'] if x['presentation'] is not None],lambda x:x['presentation'])
assert len(pr)==len(cmap)==len(gmap)==len(rmap)==raw['framesPresented']==cpu['completedPresentations']
assert set(cmap)==set(rmap)==set(range(1,len(pr)+1));assert all(pr[i][1]<pr[i+1][1] for i in range(len(pr)-1))
proof=v['confirmedIntentionalPause'];assert len(proof)==1;pause=[i for i in range(1,len(pr)) if [pr[i-1][0],pr[i][0]]==proof[0]['ticks'] and (pr[i][1]-pr[i-1][1])/1000==proof[0]['intervalMs']];assert len(pause)==1
rows=[];offset=[]
for i,(tick,t) in enumerate(pr):
 c=cmap[i+1];g=gmap[c['observation']['id']];r=rmap[i+1]
 assert c['observation']==g['observation'] and tick==c['tick']==r['tick']==g['observation']['tick'] and g['submissionOrdinal']==i and g['presentSubmitted']
 assert c['deviceGeneration']==g['deviceGeneration']==g['observation']['deviceGeneration'] and c['scopeEpoch']==g['observation']['scopeEpoch']
 rows.append(dict(presentation=i+1,observation=c['observation'],tick=tick,atMicros=t,secondsSinceFirstPresent=(t-pr[0][1])/1e6,pauseGap=i==pause[0],intervalMs=None if i==0 else (t-pr[i-1][1])/1000,hostExecutionWallMs=c['hostCompletePresentationMs'],renderExecutionWallMs=r['executionMs'],renderQueueAgeMs=r['queueMs'],gpuColorElapsedMs=g['colorPassSpanMs'],profileAtMicros=g['presentMicros']))
 offset.append(t-g['presentMicros'])
def summary(selected):
 return dict(presentations=len(selected),firstPresentation=selected[0]['presentation'] if selected else None,lastPresentation=selected[-1]['presentation'] if selected else None,**{key:stats(r[key] for r in selected if key!='intervalMs' or not r['pauseGap']) for key in ['intervalMs','hostExecutionWallMs','renderExecutionWallMs','renderQueueAgeMs','gpuColorElapsedMs']})
events=raw['observation']['inputEvents'];decisions=[(i,e) for i,e in enumerate(events) if e['stage']=='input-decision' and e['details'].get('accepted') and e['details'].get('value')==1];loads=[(i,e) for i,e in decisions if e['details']['action'].endswith('/load')];saves=[(i,e) for i,e in decisions if e['details']['action'].endswith('/save')];assert len(loads)==1 and len(saves)==3
rewind=[i for i in range(1,len(pr)) if pr[i][0]<pr[i-1][0]];assert len(rewind)==1
phases={name:dict(boundary='seconds since first present',rangeSeconds=[lo,hi],**summary([r for r in rows if lo<=r['secondsSinceFirstPresent']<hi])) for name,lo,hi in [('startupFirst5s',0,5),('warm5to30s',5,30)]}
resume=pr[pause[0]][1];load=loads[0][1]['atMicros'];restore=pr[rewind[0]][1]
phases['paused']=dict(presentationGapMs=proof[0]['intervalMs'],controlElapsedMs=proof[0]['controlElapsedMs'],scope='Confirmed Host pause; no interpolation of unavailable frame costs during this interval.')
phases['resumeFirst1s']=dict(boundary='first post-pause successful presentation',**summary([r for r in rows if resume<=r['atMicros']<resume+1e6]))
phases['loadDecisionToFirstRestored']=dict(decisionToFirstRestoredPresentationMs=(restore-load)/1000,decisionPointer=f'/observation/inputEvents/{loads[0][0]}',**summary([r for r in rows if load<=r['atMicros']<=restore]))
phases['loadRestoredFirst1s']=dict(boundary='first tick-rewind presentation',**summary([r for r in rows if restore<=r['atMicros']<restore+1e6]))
for index,(ei,event) in enumerate(saves,1):phases[f'save{index}First1s']=dict(boundary='accepted semantic save decision; not actual I/O lifetime',decisionPointer=f'/observation/inputEvents/{ei}',**summary([r for r in rows if event['atMicros']<=r['atMicros']<event['atMicros']+1e6]))
res=raw['renderService']['staticResources'];dispatch=raw['hostDispatchFinal'];assert res['afterRetirement']['payloadBytes']==0 and all(raw['retirement'].values())
logical={}
def counters(value,path=''):
 if isinstance(value,dict):
  for k,x in value.items():counters(x,path+'/'+k)
 elif isinstance(value,(int,float)) and not isinstance(value,bool) and re.search(r'allocat|copied|copy|outputBytes|upload|decode|total_bytes|total_cpu_parts|initialUpload|created|avoidedBytes',path,re.I):logical[path]=value
counters(res);counters(raw.get('controllerWindowConstruction'),'/controllerWindowConstruction')
diagnostic=[];diagnostic_omissions=[];traces=[];stderr=folder/'stderr.log';pins[stderr.relative_to(ROOT).as_posix()]=sha(stderr)
for line,text in enumerate(stderr.read_text(encoding='utf8').splitlines(),1):
 try:j=json.loads(text)
 except ValueError:continue
 if j.get('kind')=='render-publication-timeline/1':
  traces.append(j)
  diagnostic_omissions.append(dict(line=line,owner=j['owner'],status=j['status'],omitted=j['omitted'],resourceReadsOmitted=j.get('resourceReadsOmitted'),dependencyWaitsOmitted=j.get('dependencyWaitsOmitted')))
  groups={}
  for index,row in enumerate(j['rows']):
   group=groups.setdefault(row['stage'],[]);group.append(row)
  for stage,values in groups.items():
   diagnostic.append(dict(owner=j['owner'],stage=stage,wallSpanMs=stats((r['endNs']-r['startNs'])/1e6 for r in values),osAccountedCpuMs=stats(r['cpuTimeNs']/1e6 for r in values if r.get('cpuTimeNs') is not None),cycles=stats(r['threadCycles'] for r in values if r.get('threadCycles') is not None),samples=[r.get('samples') for r in values],scope='retained diagnostic spans, potentially noncontiguous per-element sums; do not add nested stages or infer whole-run counts',stderrLine=line))
if method['diagnostics']['renderTimeline']=='tails':assert traces,'missing requested diagnostic traces'
else:assert not traces,'ordinary run unexpectedly enabled timeline'
# Preserve all detailed domain resource work; these are actual bounded counters,
# not allocator interception or total physical VRAM. Phase-local details are only
# available when the existing recorder retained them.
write_new(out/'frames.json',rows);write_new(out/'diagnostic-stages.json',diagnostic);write_new(out/'diagnostic-traces.json',traces)
write_new(out/'resources.json',dict(staticResources=res,parseReuse=raw['nativeMeshParseReuse'],controllerConstruction=raw.get('controllerWindowConstruction'),hostDispatch=dispatch,inputAudit=raw['inputAudit'],frameProfileRetirement=raw['frameProfileRetirement'],gpuNodes=gpu['renderNodes']))
write_new(out/'inputs.json',pins)
write_new(out/'result.json',dict(status='MEASURED_SOURCE_BOUND_PHASE_COSTS',label=a.label,mode=method['mode'],variant=bound['variant'],diagnostic=method['diagnostics']['renderTimeline'],gpuPassProfile=method['gpuPassProfileRequest']['value'],adapter=raw['adapter'],geometry=raw['geometry'],surface=raw.get('surface'),method=dict(duration=method['duration'],tier=method['tier'],sourceHashes=method['sources'],replaySha256=method['replaySha256'],controlsSha256=method['controlsSha256'],buildProfile=method['buildProfile'],presentationPacing=method['presentationPacingRequest'],backendValidation=method['backendValidationRequest']),startup=raw['renderService']['startup'],allActive=summary(rows),phases=phases,semanticInput=v['acceptedToAppliedMs'],load=v['load'],saveIo=v['saveIo'],wholeRunLogicalCounters=logical,decode=dict(mesh=res['meshWork'],texture=res['textureWork']),upload=res['uploads'],queue=dict(inputPeak=raw['inputAudit']['queuePeak'],delivery=dispatch['deliveryBudget'],audio=dispatch['audioLane'],preparation=dispatch['preparation'],visual=raw['renderService']['visual']),retirement=raw['retirement'],trackedPayloadAfterRetirement=res['afterRetirement']['payloadBytes'],secondaryCpuClockCheck=dict(status='PASS_ORIGINAL_LIMIT' if max(offset)-min(offset)<=1000 else 'FAIL_ORIGINAL_RANGE_LIMIT_EXCEEDED',rangeUs=max(offset)-min(offset),limitUs=1000,conversionApplied=False),diagnosticOmissions=diagnostic_omissions,unmeasured=['global allocator calls and total heap peak','driver total VRAM','complete-resource first frame','GPU active/residency or full submission span','physical input-to-photon','per-phase allocation/copy counts outside retained diagnostic rows'],scope='Exact presentation identity joins; no cross-clock conversion. CPU host/render spans overlap and include waits; GPU color elapsed excludes commands outside its scope. Phase windows can overlap and are not additive. New-process startup is not OS cold-cache startup.'))
print('COST',a.label,len(rows),'frames',len(diagnostic),'diagnostic stage groups')
