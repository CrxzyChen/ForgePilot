"""R16 v2 raw numeric evaluation. Numerical success is never qualification."""
import hashlib,json,math,re
from pathlib import Path

PERCENTILES={'R16.simulationP95Ms':95,'R16.simulationP99Ms':99,'R16.frameProcessingP95Ms':95,'R16.gpuMainPassP95Ms':95,'R16.inputToComposedPixelP95Ms':95}
MAXIMA={'R16.'+name for name in ['coldReadyMaxMs','closeMaxMs','runtimePeakRssMiB','playerPeakRssMiB','studioViewportPeakRssMiB','warmRssGrowthMiB','postCycleRssGrowthMiB','gpuPayloadMiB','glyphEntries','glyphPayloadMiB','imageDecodedMiB','pcmDecodedMiB','hostQueuedRequests','hostAudioQueuedOperations','decodeLanes','decodeQueuedUniqueClips','deviceOperationTimeoutMs']}
GROWTH={'R16.warmRssGrowthMiB','R16.postCycleRssGrowthMiB'}
COUNTS={'R16.'+name for name in ['glyphEntries','hostQueuedRequests','hostAudioQueuedOperations','decodeLanes','decodeQueuedUniqueClips']}

def require(ok,message):
 if not ok:raise ValueError(message)

def number(value,negative=False):
 require(type(value) in (int,float) and math.isfinite(value),'Expected finite non-boolean number')
 require(negative or value>=0,'Negative non-growth observation')
 return value

def load_policy(path,expected_sha256):
 raw=Path(path).read_bytes()
 require(hashlib.sha256(raw).hexdigest()==expected_sha256,'Policy digest changed')
 policy=json.loads(raw.decode('utf-8-sig'));require(policy.get('identity')=='engine-acceptance-policy/2','Wrong policy identity')
 ids=[v['id'] for v in policy['metrics']];require(len(ids)==len(set(ids)),'Duplicate policy metric')
 return policy

def definition(metric,policy):
 require(policy.get('identity')=='engine-acceptance-policy/2','Wrong policy identity')
 matches=[v for v in policy['metrics'] if v['id']==metric]
 require(len(matches)==1,'Unknown or duplicate policy metric: '+metric)
 selected=matches[0];number(selected['activeValue'])
 require(selected['category'] in ('EXPERIENCE_TARGET','SAFETY_LIMIT','ALLOCATION_TARGET','DIAGNOSTIC_ALERT'),'Metric comparison is not implemented for this category')
 return selected

def verdict(value,metric):
 above=value>metric['activeValue']
 if metric['category']=='DIAGNOSTIC_ALERT':return 'ALERT' if above else 'BELOW_ALERT'
 if metric['category']=='ALLOCATION_TARGET':return 'ALLOCATION_EXCEEDED' if above else 'WITHIN_ALLOCATION'
 return 'FAIL' if above else 'WITHIN_RECORDED_LIMIT'

def rank(sorted_values,percent):
 return sorted_values[max(0,(len(sorted_values)*percent+99)//100-1)]

def summarize(metric,values,policy):
 require(metric in PERCENTILES or metric in MAXIMA,'Unsupported metric/reducer: '+metric)
 selected=definition(metric,policy)
 require(isinstance(values,list) and len(values)>0,'Empty or invalid raw series')
 for v in values:
  number(v,metric in GROWTH)
  if metric in COUNTS:require(type(v) is int,'Capacity count must be an integer')
 ordered=sorted(values);statistic=rank(ordered,PERCENTILES[metric]) if metric in PERCENTILES else ordered[-1]
 return {'metric':metric,'category':selected['category'],'count':len(values),'reducer':'P'+str(PERCENTILES[metric]) if metric in PERCENTILES else 'MAX','p50':rank(ordered,50),'p95':rank(ordered,95),'p99':rank(ordered,99),'min':ordered[0],'max':ordered[-1],'selected':statistic,'threshold':selected['activeValue'],'exceedanceCount':sum(v>selected['activeValue'] for v in values),'verdict':verdict(statistic,selected),'qualification':'INCOMPLETE'}

def cpu_per_tick(batches,policy):
 require(isinstance(batches,list) and batches,'Empty CPU batch list')
 for row in batches:
  number(row['cpuMicros']);require(type(row['ticks']) is int and row['ticks']>0,'Each measured CPU batch needs positive committed ticks')
 cpu=math.fsum(row['cpuMicros'] for row in batches);number(cpu)
 ticks=sum(row['ticks'] for row in batches);value=cpu/1000/ticks
 metric=definition('R16.meanProcessCpuMsPerTick',policy)
 return {'metric':metric['id'],'category':metric['category'],'reducer':'SUM_CPU_DIVIDED_BY_SUM_TICKS','batches':len(batches),'cpuMicros':cpu,'ticks':ticks,'selected':value,'threshold':metric['activeValue'],'verdict':verdict(value,metric),'qualification':'INCOMPLETE'}

def elapsed_ms(start_ns,end_ns):
 require(isinstance(start_ns,str) and isinstance(end_ns,str) and re.fullmatch(r'[0-9]+',start_ns) and re.fullmatch(r'[0-9]+',end_ns),'Nanosecond clocks must be exact unsigned decimal strings')
 start,end=int(start_ns),int(end_ns);require(0<=start<=end<2**64,'Reversed or out-of-range clock')
 return (end-start)/1_000_000

def coherent_peaks(snapshots,scope):
 require(isinstance(scope,str) and scope.strip(),'Missing explicit observed process scope')
 require(isinstance(snapshots,list) and snapshots,'Empty process snapshots')
 boundaries=[];processes={}
 for ordinal,snapshot in enumerate(snapshots):
  require(type(snapshot.get('ordinal')) is int and snapshot['ordinal']==ordinal,'Missing, reordered or duplicate observation boundary')
  members=snapshot.get('processes');require(isinstance(members,list) and members,'Missing observed current process set')
  identities=set();total=0;private_total=0;private_complete=True
  for process in members:
   require(type(process.get('pid')) is int and process['pid']>0 and isinstance(process.get('birth'),str) and process['birth'],'Invalid process identity')
   key=(process['pid'],process['birth']);require(key not in identities,'Duplicate process identity in boundary');identities.add(key)
   require('rssMiB' in process,'Missing current working set; a process lifetime peak is not a current sample')
   rss=number(process['rssMiB']);total+=rss
   row=processes.setdefault(key,{'pid':key[0],'birth':key[1],'samples':0,'maxRssMiB':0,'maxPrivateCommitMiB':None})
   row['samples']+=1;row['maxRssMiB']=max(row['maxRssMiB'],rss)
   if 'privateCommitMiB' in process:
    private=number(process['privateCommitMiB']);private_total+=private;row['maxPrivateCommitMiB']=max(row['maxPrivateCommitMiB'] or 0,private)
   else:private_complete=False
  number(total);number(private_total)
  boundaries.append({'ordinal':ordinal,'processCount':len(identities),'observedSumRssMiB':total,'observedSumPrivateCommitMiB':private_total if private_complete else None})
 peak=max(boundaries,key=lambda b:b['observedSumRssMiB'])
 return {'scope':scope,'boundaries':boundaries,'peakObservedSumMiB':peak['observedSumRssMiB'],'peakBoundaryOrdinal':peak['ordinal'],'perProcess':list(processes.values()),'qualification':'INCOMPLETE','limits':['Observed process membership does not prove the full delivery process tree.','Boundary working-set sum includes shared pages; it is not unique physical memory.','Discrete boundary sampling can miss between-sample peaks.']}

def evaluate_groups(groups,policy,gaps):
 require(isinstance(groups,list) and groups,'Missing independent observation groups')
 require(isinstance(gaps,list) and all(isinstance(v,str) and v for v in gaps),'Invalid evidence gaps')
 results=[];ids=set();keys=set()
 for group in groups:
  require(isinstance(group.get('id'),str) and group['id'] and group['id'] not in ids,'Duplicate or missing group id');ids.add(group['id'])
  require(isinstance(group.get('host'),str) and group['host'],'Missing host')
  number(group.get('dpi'));require(group['dpi']>0,'Invalid DPI')
  require(type(group.get('repetition')) is int and group['repetition']>=0 and type(group.get('observation')) is bool,'Missing repetition/observation selection')
  key=(group['host'],group['dpi'],group['repetition'],group['observation']);require(key not in keys,'Duplicate independent group');keys.add(key)
  require(isinstance(group.get('series'),dict) and group['series'],'No raw metric series')
  metrics=[summarize(k,v,policy) for k,v in group['series'].items()]
  results.append({k:group[k] for k in ['id','host','dpi','repetition','observation']}|{'metrics':metrics})
 return {'identity':'r16-raw-numeric-evaluation/2','groups':results,'numericFailures':[{'group':r['id'],'metric':m['metric']} for r in results for m in r['metrics'] if m['verdict']=='FAIL'],'diagnosticAlerts':[{'group':r['id'],'metric':m['metric'],'verdict':m['verdict']} for r in results for m in r['metrics'] if m['verdict'] in ('ALERT','ALLOCATION_EXCEEDED')],'gaps':list(dict.fromkeys(['NUMERIC_LAYER_ONLY',*gaps])),'qualification':'INCOMPLETE','formalAdmission':False}
