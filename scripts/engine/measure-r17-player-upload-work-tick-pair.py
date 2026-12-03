"""Fixed ordinary-window paired diagnostic; no numeric qualification inference."""
import ctypes,hashlib,json,math,os,queue,shutil,subprocess,sys,tempfile,threading,time,traceback
from ctypes import wintypes as w
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2];PROFILE=Path(sys.argv[1]).resolve()
def read(p):return json.loads(Path(p).read_text(encoding='utf8'))
def sha(p):
 with Path(p).open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def write(p,v):Path(p).write_text(json.dumps(v,indent=2)+'\n',encoding='utf8')
work_path=ROOT/'docs/testing/R17-UPLOAD-WORK-TICK-PAIR-v1.json';work=read(work_path)
assert PROFILE in [(ROOT/p).resolve() for p in work['profiles']]
profile=read(PROFILE);profile['wallClockParentIdentity']=profile['identity'];profile['identity']='r17-upload-work-tick-'+profile['preset']['id']+'/1';profile['workTicks']=work['ticks'];profile['workMethod']=work['method'];profile.pop('intervalMs');fixture_path=ROOT/profile['fixture'];fixture=read(fixture_path)
base=ROOT/'artifacts/engine-functional/r17-upload-work-tick-pair';base.mkdir(exist_ok=True)
out=Path(tempfile.mkdtemp(prefix='matrix-',dir=base));binary=ROOT/profile['binary']
inputs=[PROFILE,work_path,ROOT/profile['contract'],ROOT/'docs/testing/R17-PLAYER-UPLOAD-OBSERVER-PAIR-v5.json',ROOT/'docs/testing/R17-PLAYER-UPLOAD-OBSERVER-PAIR-ROUTING-v1.json',Path(__file__),fixture_path,binary,ROOT/'scripts/engine/reference-machine.ts',*[p for p in (ROOT/'crates').rglob('*.rs')]]
hashes={**fixture['hashes'],**{str(p.resolve()):sha(p) for p in inputs}}
for p,h in hashes.items():assert sha(p)==h,p
hardware=json.loads(subprocess.check_output(['node','--input-type=module','-e',"import {referenceMachine} from './scripts/engine/reference-machine.ts'; console.log(JSON.stringify({hardware:referenceMachine(),versions:process.versions}));"],cwd=ROOT,text=True,encoding='utf8'))
tool_identity={'python':{'executable':sys.executable,'version':sys.version,'sha256':sha(sys.executable)},'node':{'executable':shutil.which('node'),'version':subprocess.check_output(['node','--version'],text=True).strip(),'sha256':sha(shutil.which('node'))}}
expected_resources=profile['readiness']['resources']
assert expected_resources==fixture['expectedResources']
for resource in expected_resources:assert sha(Path(fixture['root'])/resource['path'])==resource['sha256']
write(out/'preactor.json',{'actorsStarted':0,'toolIdentity':tool_identity,'expectedResources':expected_resources,'expectedController':fixture['expectedController'],'profile':profile,'hashes':hashes,'hardware':hardware,'buildMode':'debug','qualification':'NOT_RUN'})
kernel=ctypes.WinDLL('kernel32',use_last_error=True)
kernel.OpenProcess.argtypes=[w.DWORD,w.BOOL,w.DWORD];kernel.OpenProcess.restype=w.HANDLE
kernel.GetProcessTimes.argtypes=[w.HANDLE,*([ctypes.POINTER(w.FILETIME)]*4)];kernel.GetProcessTimes.restype=w.BOOL
kernel.CloseHandle.argtypes=[w.HANDLE];kernel.CloseHandle.restype=w.BOOL
def cpu(handle):
 values=[w.FILETIME() for _ in range(4)]
 if not kernel.GetProcessTimes(handle,*[ctypes.byref(v) for v in values]):raise ctypes.WinError(ctypes.get_last_error())
 numbers=[(v.dwHighDateTime<<32)|v.dwLowDateTime for v in values]
 return {'creationFileTime100ns':str(numbers[0]),'cpu100ns':numbers[2]+numbers[3]}
def stats(values):
 s=sorted(values);return {'n':len(s),'p50':s[math.ceil(len(s)*.5)-1],'p95':s[math.ceil(len(s)*.95)-1],'max':s[-1]} if s else None
user=ctypes.WinDLL('user32',use_last_error=True)
ENUM=ctypes.WINFUNCTYPE(w.BOOL,w.HWND,w.LPARAM)
user.EnumWindows.argtypes=[ENUM,w.LPARAM];user.EnumWindows.restype=w.BOOL
user.GetWindowThreadProcessId.argtypes=[w.HWND,ctypes.POINTER(w.DWORD)];user.GetWindowThreadProcessId.restype=w.DWORD
user.GetWindowTextW.argtypes=[w.HWND,w.LPWSTR,ctypes.c_int];user.GetWindowTextW.restype=ctypes.c_int
user.GetClassNameW.argtypes=[w.HWND,w.LPWSTR,ctypes.c_int];user.GetClassNameW.restype=ctypes.c_int
user.IsWindowVisible.argtypes=[w.HWND];user.IsWindowVisible.restype=w.BOOL
user.GetDpiForWindow.argtypes=[w.HWND];user.GetDpiForWindow.restype=w.UINT
user.GetClientRect.argtypes=[w.HWND,ctypes.POINTER(w.RECT)];user.GetClientRect.restype=w.BOOL
user.SetThreadDpiAwarenessContext.argtypes=[ctypes.c_void_p];user.SetThreadDpiAwarenessContext.restype=ctypes.c_void_p
def geometry(pid,handle,birth):
 assert cpu(handle)['creationFileTime100ns']==birth
 windows=[];candidates=[]
 @ENUM
 def visit(hwnd,_):
  owner=w.DWORD();user.GetWindowThreadProcessId(hwnd,ctypes.byref(owner))
  if owner.value==pid and user.IsWindowVisible(hwnd):
   title=ctypes.create_unicode_buffer(1024);name=ctypes.create_unicode_buffer(256)
   user.GetWindowTextW(hwnd,title,1024);user.GetClassNameW(hwnd,name,256)
   candidates.append({'title':title.value,'class':name.value})
   if title.value==profile['readiness']['windowTitle']:windows.append(hwnd)
  return True
 assert user.EnumWindows(visit,0);assert len(windows)==1,candidates
 previous=user.SetThreadDpiAwarenessContext(ctypes.c_void_p(-4));assert previous
 try:
  hwnd=windows[0];rect=w.RECT();assert user.GetClientRect(hwnd,ctypes.byref(rect))
  dpi=user.GetDpiForWindow(hwnd);assert dpi>0
  physical=[rect.right-rect.left,rect.bottom-rect.top]
  result={'ownedVisibleCandidates':candidates,'selectedTitle':profile['readiness']['windowTitle'],'pid':pid,'creationFileTime100ns':birth,'dpi':dpi,'physicalClient':physical,'logicalClient':[v*96/dpi for v in physical],'observerDpiContext':'PER_MONITOR_AWARE_V2','observedNs':time.perf_counter_ns()}
  assert dpi==profile['readiness']['expectedDpi'] and physical==profile['readiness']['physicalClient'] and result['logicalClient']==profile['readiness']['logicalClient'],result
  return result
 finally:assert user.SetThreadDpiAwarenessContext(previous)
def ready(data):
 assert data['format']=='native-player-renderer-resources/3'
 sources={(r['kind'],s['path'],s['sha256'],r['payloadBytes']) for r in data['records'] for s in r['sources']}
 return (data['complete'] and data['droppedRecords']==0 and not data['sourceAliasesTruncated'] and data['drawItemsTruncated']==0
  and isinstance(data['sourceSession'],str) and bool(data['sourceSession']) and isinstance(data['sourceGeneration'],int) and data['sourceGeneration']>0 and isinstance(data['sourceTick'],int) and data['sourceTick']>0 and data['frame']>0
  and all((r['kind'],r['path'],r['sha256'],r['payloadBytes']) in sources for r in expected_resources)
  and all(data['dynamicPayloadBytes'][key]>0 for key in profile['readiness']['dynamicPayloads']))
rows=[]
def cell(rep,mode):
 directory=out/f'{rep}-{mode}';directory.mkdir();protocol='native-player-control/14'
 args=[str(binary),'--package',fixture['package'],'--observe-player-resource-decode','native-player-live-decode/1','--native-window-input-trace','--player-control-stdio',protocol]
 env={**os.environ};env.pop('AIGAME_PLAYER_SMOKE_DEVICE_LOSS_AT_FRAME',None)
 child=subprocess.Popen(args,cwd=ROOT,env=env,stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE,creationflags=subprocess.CREATE_NO_WINDOW)
 handle=kernel.OpenProcess(0x1000,False,child.pid);assert handle
 replies=queue.Queue();traces=[];errors=[];wire=[];birth=cpu(handle)['creationFileTime100ns']
 boundary_queue=queue.Queue();boundary_ticks=set(range(work['ticks']['warmStart'],work['ticks']['measureEnd']+1,work['ticks']['intervalTicks']));boundaries=[]
 row={'repetition':rep,'mode':mode,'pid':child.pid,'creationFileTime100ns':birth,'args':args,'status':'FAIL','slots':[],'forcedCleanup':False}
 def drain(stream,name):
  size=0
  try:
   with (directory/name).open('wb') as log:
    while line:=stream.readline(profile['limits']['lineBytes']+1):
     received=time.perf_counter_ns();size+=len(line);assert len(line)<=profile['limits']['lineBytes'] and size<=profile['limits']['wireBytesPerStream']
     log.write(line)
     try:value=json.loads(line)
     except (ValueError,UnicodeDecodeError):continue
     if name=='stdout.jsonl':
      wire.append({'receivedNs':received,'bytes':len(line),'value':value})
      if value.get('protocol')==protocol:replies.put((received,len(line),value))
     elif value.get('kind')=='native-window-input-trace/1':
      trace={'receivedNs':received,**value};traces.append(trace)
      if value['stage']=='inputs-committed' and value['tick'] in boundary_ticks:
       began=time.perf_counter_ns();process=cpu(handle);ended=time.perf_counter_ns();assert process['creationFileTime100ns']==birth
       event={'tick':value['tick'],'traceSequence':value['sequence'],'nativeAtMicros':value['atMicros'],'receivedNs':received,'cpuQueryStartedNs':began,'cpuQueryEndedNs':ended,'process':process}
       boundaries.append(event);boundary_queue.put(event)
  except Exception:errors.append(traceback.format_exc())
  finally:
   if name=='stdout.jsonl':replies.put(None)
 threads=[threading.Thread(target=drain,args=(child.stdout,'stdout.jsonl')),threading.Thread(target=drain,args=(child.stderr,'stderr.jsonl'))]
 for t in threads:t.start()
 def receive():
  v=replies.get(timeout=10);assert v is not None,'Player exited before reply';return v
 def call(op,request_id):
  request={'protocol':protocol,'requestId':request_id,'owner':row['owner'],'operation':{'op':op}}
  began=time.perf_counter_ns();child.stdin.write((json.dumps(request)+'\n').encode());child.stdin.flush();received,size,v=receive()
  assert v['requestId']==request_id and v['owner']==row['owner']
  return {'request':request,'startedNs':began,'receivedNs':received,'latencyMs':(received-began)/1e6,'replyBytes':size,'reply':v}
 started=time.perf_counter_ns();observer_started=time.process_time_ns()
 try:
  _,_,attached=receive();assert attached['status']=='ATTACHED';row['owner']=attached['owner']
  readiness_start=time.perf_counter_ns();row['readiness']=[];last_ready=None;established=False
  for attempt in range(profile['readiness']['maxAttempts']):
   assert (time.perf_counter_ns()-readiness_start)/1e9<profile['readiness']['deadlineSeconds'],'readiness deadline exceeded'
   observation=call(profile['readiness']['operation'],f'ready:{attempt}');row['readiness'].append(observation)
   assert observation['reply']['status']=='RENDERER_OBSERVED',observation['reply']
   data=observation['reply']['data'];assert observation['replyBytes']<=540672
   semantic_ready=ready(data);observation['semanticReady']=semantic_ready
   if semantic_ready and last_ready is not None and data['sourceTick']>last_ready['sourceTick'] and data['frame']>last_ready['frame'] and data['deviceGeneration']==last_ready['deviceGeneration'] and data['sourceSession']==last_ready['sourceSession'] and data['sourceGeneration']==last_ready['sourceGeneration']:
    established=True;break
   last_ready=data if semantic_ready else None
   time.sleep(profile['readiness']['pollIntervalMs']/1000)
  assert established,'semantic readiness not established'
  row['controllerReady']=call('read-controller-gpu','ready:controller-gpu')
  observation=row['controllerReady'];assert observation['reply']['status']=='CONTROLLER_GPU_OBSERVED',observation['reply']
  controller=observation['reply']['data'];expected=fixture['expectedController']
  assert controller['format']=='native-player-controller-gpu/1' and controller['resources']==expected['resources']
  assert controller['source']['session']==data['sourceSession'] and controller['source']['scene']==expected['sceneId'] and controller['source']['revision']
  assert controller['source']['tick']>=data['sourceTick'] and controller['deviceGeneration']==data['deviceGeneration']
  updated=controller['updatedInstances'];assert 0<len(updated)<=32 and len(set(updated))==len(updated) and set(updated)<=set(expected['instances'])
  assert controller['partDeformations']==len(updated)*4
  assert [p['stage'] for p in controller['passes']]==['morph-skin','validate-pack']
  for p in controller['passes']:
   assert int(p['rawEnd'])>=int(p['rawStart']) and abs(p['durationMs']-(int(p['rawEnd'])-int(p['rawStart']))*controller['timestampPeriodNs']/1e6)<1e-9
  assert int(controller['passes'][0]['rawEnd'])<=int(controller['passes'][1]['rawStart'])
  assert len(json.dumps(controller,separators=(',',':')).encode())<=16384 and observation['replyBytes']<=540672
  row['coldReadinessMs']=(time.perf_counter_ns()-readiness_start)/1e6
  assert row['coldReadinessMs']<=profile['readiness']['deadlineSeconds']*1000
  row['windowBefore']=geometry(child.pid,handle,birth)
  committed=[t for t in traces if t['stage']=='inputs-committed'];assert committed and committed[-1]['tick']<work['ticks']['warmStart'],'readiness missed frozen warm-start Tick'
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
  row['windowAfter']=geometry(child.pid,handle,birth)
  row['endpointGpu']=call('read-renderer-gpu','endpoint-gpu');row['close']=call('request-close','close');closed=row['close']['reply'];assert closed['status']=='CLOSED' and closed['data']['teardownComplete']
  child.stdin.close();assert child.wait(timeout=20)==0
  for t in threads:t.join(timeout=5);assert not t.is_alive()
  assert not errors,errors
  if mode=='off':assert not any(v['value'].get('status','').endswith('UPLOADS_OBSERVED') for v in wire)
  ending=[t for t in traces if t['stage']=='window-loop-ended'];assert len(ending)==1;row['endTrace']=ending[0]
  assert ending[0]['details']['failure'] is None
  assert ending[0]['details']['completeFrameTimings'] is None;row['completeFrameTiming']='NOT_RUN';row['completeGpuFrameTiming']='NOT_RUN'
  dimensions={(t['details']['width'],t['details']['height']) for t in traces if t['stage']=='present-submitted'};assert len(dimensions)==1;row['physicalDimensions']=list(next(iter(dimensions)))
  assert not any(t['stage']=='trace-truncated' for t in traces)
  measured=row['slots'][8:];assert len(measured)==100
  commits=[t for t in traces if t['stage']=='inputs-committed'];assert [t['tick'] for t in commits]==list(range(1,commits[-1]['tick']+1))
  left,right=boundaries[8],boundaries[-1];assert [left['tick'],right['tick']]==[128,728]
  presented=[t for t in traces if t['stage']=='present-submitted' and left['receivedNs']<t['receivedNs']<=right['receivedNs']]
  row['summary']={'measuredTicks':600,'tickRange':[128,728],'slotCpuMs':stats([s['playerCpuMs'] for s in measured]),'slotElapsedMs':stats([s['intervalMs'] for s in measured]),'triggerDelayMs':stats([s['triggerDelayMs'] for s in measured]),'measuredCpuMs':(right['process']['cpu100ns']-left['process']['cpu100ns'])/10000,'measuredElapsedMs':(right['cpuQueryEndedNs']-left['cpuQueryEndedNs'])/1e6,'nativeElapsedMs':(right['nativeAtMicros']-left['nativeAtMicros'])/1000,'cpuQueryWidthMs':stats([(b['cpuQueryEndedNs']-b['cpuQueryStartedNs'])/1e6 for b in boundaries[8:]]),'receiptToCpuQueryMs':stats([(b['cpuQueryStartedNs']-b['receivedNs'])/1e6 for b in boundaries[8:]]),'requestLatency':{op:stats([s['request']['latencyMs'] for s in measured if s['request'] and s['request']['request']['operation']['op']==op]) for op in profile['operations']},'presentations':len(presented),'distinctPresentedTicks':len({t['tick'] for t in presented}),'replyBytes':sum(s['request']['replyBytes'] for s in measured if s['request']),'recordedEvents':sum(len(s['request']['reply']['data']['events']) for s in measured if s['request'])}
  if mode=='uploads':assert all(v['n']==20 for v in row['summary']['requestLatency'].values())
  row['status']='PASS'
 except Exception:row['error']=traceback.format_exc()
 finally:
  if child.poll() is None:child.kill();child.wait(timeout=10);row['forcedCleanup']=True
  for t in threads:t.join(timeout=5)
  kernel.CloseHandle(handle);row['exitCode']=child.returncode;row['readerErrors']=errors;row['observerCpuMs']=(time.process_time_ns()-observer_started)/1e6;row['elapsedMs']=(time.perf_counter_ns()-started)/1e6
  write(directory/'wire.json',wire);write(directory/'trace.json',traces);write(directory/'result.json',row)
 rows.append(row);print(json.dumps({'cell':f'{rep}-{mode}','status':row['status'],'summary':row.get('summary'),'error':row.get('error')}),flush=True)
 return row['status']=='PASS'
print(json.dumps({'started':str(out),'cells':6}),flush=True)
ok=True
for rep,order in enumerate(profile['orders'],1):
 for mode in order:
  if not cell(rep,mode):ok=False;break
 if not ok:break
changed=[p for p,h in hashes.items() if sha(p)!=h]
changed.extend(v['executable'] for v in tool_identity.values() if sha(v['executable'])!=v['sha256'])
comparisons=[]
if ok:
 for rep in range(1,4):
  pair={r['mode']:r for r in rows if r['repetition']==rep};off=pair['off']['summary'];on=pair['uploads']['summary']
  comparisons.append({'repetition':rep,'playerCpuDifferenceMs':on['measuredCpuMs']-off['measuredCpuMs'],'elapsedDifferenceMs':on['measuredElapsedMs']-off['measuredElapsedMs'],'cpuPerElapsedRatioDifference':on['measuredCpuMs']/on['measuredElapsedMs']-off['measuredCpuMs']/off['measuredElapsedMs'],'meaning':'SAME_COMMITTED_TICK_RANGE_EXTERNAL_CPU_BOUNDARIES_NOT_PURE_CAUSAL_COST'})
artifacts={str(p):sha(p) for p in out.rglob('*') if p.is_file()}
record={'identity':profile['identity'],'status':'PASS' if ok and not changed else 'FAIL','functionalCollection':'PASS' if ok and not changed else 'FAIL','workloadCapacity':'NOT_QUALIFIED','performanceQualification':'NOT_RUN','diagnostic':'MEASURED' if ok else 'INCOMPLETE','hashes':hashes,'changedInputs':changed,'artifacts':artifacts,'cells':[{'repetition':r['repetition'],'mode':r['mode'],'status':r['status'],'summary':r.get('summary')} for r in rows],'comparisons':comparisons,'qualification':'NOT_RUN','formalAdmission':False}
write(out/'result.json',record);print(json.dumps({'path':str(out/'result.json'),'status':record['status'],'cells':len(rows),'comparisons':comparisons}),flush=True);sys.exit(record['status']!='PASS')
