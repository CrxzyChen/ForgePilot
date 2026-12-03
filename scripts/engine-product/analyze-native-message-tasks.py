import pathlib,json,collections,math,statistics,hashlib,sys,copy
folder=pathlib.Path(sys.argv[1]).resolve();read=lambda p:json.loads(p.read_text(encoding='utf8'));sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest();r=read(folder/'result.json');a=read(folder/'fence-callback-analysis.json');t=read(folder/'gpu-service-trace.json');seal=read(folder/'gpu-service-result.json');assert r['status']=='PASS' and seal['markers']['restoredMessageData'];reads=seal['markers']['messageReads'];assert 0<len(reads)<=1024 and all(not x['failed'] for x in reads)
for p,h in a['hashes'].items():assert sha(pathlib.Path(p))==h
allThread=[e for e in t['traceEvents'] if e.get('pid')==a['renderer']['pid'] and e.get('tid')==a['renderer']['tid']];windowStart=next(e['ts'] for e in allThread if e['name']=='n08-service-start');windowEnd=next(e['ts'] for e in allThread if e['name']=='n08-service-end');boundaryEvents=[e for e in allThread if e.get('ph') in ['B','E'] or (e.get('ph')=='X' and (e['ts']<windowStart or e['ts']+e.get('dur',0)>windowEnd))]
es=[e for e in t['traceEvents'] if e.get('pid')==a['renderer']['pid'] and e.get('tid')==a['renderer']['tid'] and windowStart<=e['ts'] and e['ts']+e.get('dur',0)<=windowEnd];marks={e['name']:e for e in es if e.get('name','').startswith('native-data-')};assert len(marks)==2*len(reads)
def union(rows):
 out=[]
 for lo,hi in sorted(rows):
  assert lo<=hi
  if out and lo<=out[-1][1]:out[-1][1]=max(hi,out[-1][1])
  else:out.append([lo,hi])
 return out
def overlap(rows,lo,hi):return sum(max(0,min(y,hi)-max(x,lo)) for x,y in rows)
def stats(xs):
 xs=sorted(xs);return dict(count=len(xs),totalMs=sum(xs),meanMs=statistics.mean(xs),p95Ms=xs[math.ceil(.95*len(xs))-1],maxMs=xs[-1]) if xs else dict(count=0,totalMs=0)
def gc(e):return e['name'] in ['MinorGC','MajorGC'] or e['name'].startswith('V8.GC') or (e['name']=='ThreadControllerImpl::RunTask' and any(x in e.get('args',{}).get('src_file','') for x in ['cppgc','v8/src/heap/']))
def validate_rows(rows,markers,restored):
 assert restored and 0<len(rows)<=1024 and len(markers)==len(rows)*2
 serials=[];offsets=[]
 for i,row in enumerate(rows):
  assert row['index']==i and not row['failed'] and row['kind']=='runtime-port' and isinstance(row['serial'],int)
  serials.append(row['serial'])
  lo=markers['native-data-start:'+str(i)]['ts'];hi=markers['native-data-end:'+str(i)]['ts']
  assert windowStart<=lo<=hi<=windowEnd
  assert abs((hi-lo)/1000-(row['end']-row['begin']))<.002
  offsets.extend([lo-row['begin']*1000,hi-row['end']*1000])
 assert serials==sorted(set(serials)) and max(offsets)-min(offsets)<=2
validate_rows(reads,marks,seal['markers']['restoredMessageData']);negative=[]
for name,edit in [('bad-duration',lambda rs,ms:rs[0].__setitem__('end',rs[0]['end']+10)),('duplicate-serial',lambda rs,ms:rs[1].__setitem__('serial',rs[0]['serial'])),('bad-clock',lambda rs,ms:ms['native-data-start:0'].__setitem__('ts',0)),('missing-read',lambda rs,ms:rs.pop())]:
 rs,ms=copy.deepcopy(reads),copy.deepcopy(marks);edit(rs,ms)
 try:validate_rows(rs,ms,True)
 except (AssertionError,KeyError):negative.append(name)
 else:raise AssertionError(name)
try:validate_rows(reads,marks,False)
except AssertionError:negative.append('descriptor-not-restored')
else:raise AssertionError('descriptor-not-restored')
gcs=union([[e['ts'],e['ts']+e.get('dur',0)] for e in es if e.get('ph')=='X' and gc(e)]);measured=[];offsets=[]
for i,row in enumerate(reads):
 assert i==row['index']
 lo=marks['native-data-start:'+str(i)]['ts'];hi=marks['native-data-end:'+str(i)]['ts'];assert lo<=hi
 offsets.extend([lo-row['begin']*1000,hi-row['end']*1000]);assert abs((hi-lo)/1000-(row['end']-row['begin']))<.002
 measured.append(dict(**row,ms=(hi-lo)/1000,gcMs=overlap(gcs,lo,hi)/1000))
assert max(offsets)-min(offsets)<=2
layoutNames=['Layout','PrePaint','Paint','Layerize','UpdateLayoutTree'];phase={n:stats([e['dur']/1000 for e in es if e['name']==n and e.get('ph')=='X']) for n in layoutNames};frames=phase['Layerize']['count'];assert frames>0
browser=union([[e['ts'],e['ts']+e.get('dur',0)] for e in es if e['name'] in layoutNames and e.get('ph')=='X']);browserMs=sum(hi-lo for lo,hi in browser)/1000
invalid=collections.Counter((e['name'],e.get('args',{}).get('data',{}).get('nodeName'),e.get('args',{}).get('data',{}).get('reason')) for e in es if 'InvalidationTracking' in e['name']);roots=collections.Counter()
for e in es:
 if e['name']=='Layout':
  for row in e.get('args',{}).get('endData',{}).get('layoutRoots',[]):roots[row.get('nodeName','unknown')]+=1
result=dict(identity='n08-native-message-tasks-analysis/1',status='MESSAGE_GETTER_GC_AND_BROWSER_PHASES_VALIDATED',qualification='NOT_RUN',windowMs=a['windowMs'],reads=measured,getter=stats([x['ms'] for x in measured]),getterExcludingGC=stats([x['ms']-x['gcMs'] for x in measured]),getterGCOverlapMs=sum(x['gcMs'] for x in measured),mainThreadGCUnionMs=sum(hi-lo for lo,hi in gcs)/1000,browserPhases=phase,browserPhaseUnionMs=browserMs,layerizeCount=frames,browserMsPerLayerize=browserMs/frames,layoutRoots=dict(roots),completeWindow=[windowStart,windowEnd],boundaryEventsExcluded=len(boundaryEvents),negativeControls=negative,invalidations=[dict(event=k[0],node=k[1],reason=k[2],count=v) for k,v in invalid.most_common()],limitations=['Only complete same-thread X spans inside explicit service markers are included; boundary and incomplete B/E spans excluded, never assumed zero.',
 'First data getter wall duration includes native allocation/decoding, getter entry/exit and scheduling/preemption; not all of this is proven deserializer self CPU.','GC subtracts only explicit same-thread GC spans including cppgc tasks; no backgroundGC or allocation estimate.','Browser phase union is nonadditive; normalized per observed Layerize event for the fixed neutral trace. Diagnostic instrumentation overhead retained.','Input P95 from this trace is not ordinary qualification.'],hashes={str(p):sha(p) for p in [folder/'result.json',folder/'fence-callback-analysis.json',folder/'gpu-service-trace.json',folder/'gpu-service-result.json',pathlib.Path(__file__).resolve()]})
p=folder/'native-message-tasks-analysis.json';assert not p.exists();p.write_text(json.dumps(result,indent=2)+'\n',encoding='utf8');print(json.dumps({k:v for k,v in result.items() if k not in ['reads','hashes','invalidations','limitations']}))
