"""Freeze a new measurement epoch without changing the recorded v2 actor."""
import json
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
profile=json.loads((ROOT/'docs/testing/R17-PLAYER-UPLOAD-OBSERVER-PAIR-v2.json').read_text(encoding='utf8'))
profile['identity']='r17-player-upload-observer-pair/3'
profile['priorEpoch']='artifacts/engine-functional/r17-player-upload-observer-pair/analysis-gt8eanyh/audit.json'
profile['readiness']={'operation':'read-renderer-resources','maxAttempts':100,'deadlineSeconds':30,'pollIntervalMs':100,'successiveReadySnapshots':2,'expectedDpi':96,'physicalClient':[1280,720],'logicalClient':[1280,720], 'models':{'assets/r15-cube.obj':2176,**{f'assets/r15-part-{i}.glb':23056 for i in range(4)}}}
profile['method'][1]='Three separate processes per mode, sequential cells in frozen order. Both modes first use identical bounded resource readiness observation. Require two successive complete post-submission renderer resource snapshots with matching owned source session, advancing source Tick and frame, same device generation, all five exact fixture path/hash allocations and their declared payload sizes, and positive selected-animation output payload. Retry only missing semantic readiness, at most100 attempts/30seconds with100ms between attempts; protocol errors fail. Readiness is not a latency, stability or GPU-completion predicate and does not prove all128 skin outputs independent or warmed. Retain every readiness request. Only then begin fixed108 wall-clock slots, first8 warm, next100 measured. Off makes no upload request; uploads cycles five operations with at most one pending. Late slots execute and retain lateness, never drop or reschedule.'
profile['method'].append('Before actors bind Python and Node executable/version/hash, the profile, actor, fixture and native source/binary identities. At readiness and after sampling read only the owned PID/birth window under observer-thread per-monitor-v2 DPI context, restore that context, record GetDpiForWindow and physical/logical client extent. Require frozen96dpi/1280x720 and unchanged geometry; never move/resize a window or alter display settings. Record cold-readiness time separately. v2 startup-contaminated samples remain intact; no retrospective reclassification.')
profile['routingCorrection']='v3 retains the supported v2 control14 routing and common observers; only the predeclared semantic readiness and metadata completeness change. Full CPU/GPU frame timing remains NOT_RUN.'
destination=ROOT/'docs/testing/R17-PLAYER-UPLOAD-OBSERVER-PAIR-v3.json'
assert not destination.exists()
destination.write_text(json.dumps(profile,indent=2)+'\n',encoding='utf8')
source=(ROOT/'scripts/engine/measure-r17-player-upload-observer-pair.py').read_text(encoding='utf8')
source=source.replace('PAIR-v2.json','PAIR-v3.json')
source=source.replace('import ctypes,hashlib,json,math,os,queue,subprocess,sys,tempfile,threading,time,traceback','import ctypes,hashlib,json,math,os,queue,shutil,subprocess,sys,tempfile,threading,time,traceback')
source=source.replace("write(out/'preactor.json',", "tool_identity={'python':{'executable':sys.executable,'version':sys.version,'sha256':sha(sys.executable)},'node':{'executable':shutil.which('node'),'version':subprocess.check_output(['node','--version'],text=True).strip(),'sha256':sha(shutil.which('node'))}}\nexpected_models={p:{'sha256':sha(Path(fixture['root'])/p),'payloadBytes':b} for p,b in profile['readiness']['models'].items()}\nwrite(out/'preactor.json',")
source=source.replace("'actorsStarted':0,", "'actorsStarted':0,'toolIdentity':tool_identity,'expectedModels':expected_models,")
needle="rows=[]\n"
addition='''user=ctypes.WinDLL('user32',use_last_error=True)
ENUM=ctypes.WINFUNCTYPE(w.BOOL,w.HWND,w.LPARAM)
user.EnumWindows.argtypes=[ENUM,w.LPARAM];user.EnumWindows.restype=w.BOOL
user.GetWindowThreadProcessId.argtypes=[w.HWND,ctypes.POINTER(w.DWORD)];user.GetWindowThreadProcessId.restype=w.DWORD
user.IsWindowVisible.argtypes=[w.HWND];user.IsWindowVisible.restype=w.BOOL
user.GetDpiForWindow.argtypes=[w.HWND];user.GetDpiForWindow.restype=w.UINT
user.GetClientRect.argtypes=[w.HWND,ctypes.POINTER(w.RECT)];user.GetClientRect.restype=w.BOOL
user.SetThreadDpiAwarenessContext.argtypes=[ctypes.c_void_p];user.SetThreadDpiAwarenessContext.restype=ctypes.c_void_p
def geometry(pid,handle,birth):
 assert cpu(handle)['creationFileTime100ns']==birth
 windows=[]
 @ENUM
 def visit(hwnd,_):
  owner=w.DWORD();user.GetWindowThreadProcessId(hwnd,ctypes.byref(owner))
  if owner.value==pid and user.IsWindowVisible(hwnd):windows.append(hwnd)
  return True
 assert user.EnumWindows(visit,0);assert len(windows)==1,windows
 previous=user.SetThreadDpiAwarenessContext(ctypes.c_void_p(-4));assert previous
 try:
  hwnd=windows[0];rect=w.RECT();assert user.GetClientRect(hwnd,ctypes.byref(rect))
  dpi=user.GetDpiForWindow(hwnd);assert dpi>0
  physical=[rect.right-rect.left,rect.bottom-rect.top]
  result={'pid':pid,'creationFileTime100ns':birth,'dpi':dpi,'physicalClient':physical,'logicalClient':[v*96/dpi for v in physical],'observerDpiContext':'PER_MONITOR_AWARE_V2','observedNs':time.perf_counter_ns()}
  assert dpi==profile['readiness']['expectedDpi'] and physical==profile['readiness']['physicalClient'] and result['logicalClient']==profile['readiness']['logicalClient'],result
  return result
 finally:assert user.SetThreadDpiAwarenessContext(previous)
def ready(data,owner):
 assert data['format']=='native-player-renderer-resources/3'
 sources={s['path']:(s['sha256'],r['payloadBytes']) for r in data['records'] if r['kind']=='mesh-static-payload' for s in r['sources']}
 return (data['complete'] and data['droppedRecords']==0 and not data['sourceAliasesTruncated'] and data['drawItemsTruncated']==0
  and data['sourceSession']==owner and isinstance(data['sourceTick'],int) and data['sourceTick']>0 and data['frame']>0
  and all(sources.get(p)==(v['sha256'],v['payloadBytes']) for p,v in expected_models.items())
  and data['dynamicPayloadBytes']['selectedAnimationOutputs']>0)
rows=[]
'''
assert needle in source;source=source.replace(needle,addition,1)
needle="  origin=time.perf_counter_ns();previous_cpu=cpu(handle);previous_time=origin"
addition='''  readiness_start=time.perf_counter_ns();row['readiness']=[];last_ready=None;established=False
  for attempt in range(profile['readiness']['maxAttempts']):
   assert (time.perf_counter_ns()-readiness_start)/1e9<profile['readiness']['deadlineSeconds'],'readiness deadline exceeded'
   observation=call(profile['readiness']['operation'],f'ready:{attempt}');row['readiness'].append(observation)
   assert observation['reply']['status']=='RENDERER_OBSERVED',observation['reply']
   data=observation['reply']['data'];assert observation['replyBytes']<=540672
   semantic_ready=ready(data,row['owner']);observation['semanticReady']=semantic_ready
   if semantic_ready and last_ready is not None and data['sourceTick']>last_ready['sourceTick'] and data['frame']>last_ready['frame'] and data['deviceGeneration']==last_ready['deviceGeneration']:
    established=True;break
   last_ready=data if semantic_ready else None
   time.sleep(profile['readiness']['pollIntervalMs']/1000)
  assert established,'semantic readiness not established'
  row['coldReadinessMs']=(time.perf_counter_ns()-readiness_start)/1e6
  assert row['coldReadinessMs']<=profile['readiness']['deadlineSeconds']*1000
  row['windowBefore']=geometry(child.pid,handle,birth)
  origin=time.perf_counter_ns();row['measurementOriginNs']=origin;previous_cpu=cpu(handle);previous_time=origin'''
assert needle in source;source=source.replace(needle,addition,1)
source=source.replace("  row['endpointGpu']=", "  row['windowAfter']=geometry(child.pid,handle,birth)\n  row['endpointGpu']=",1)
source=source.replace("changed=[p for p,h in hashes.items() if sha(p)!=h]", "changed=[p for p,h in hashes.items() if sha(p)!=h]\nchanged.extend(v['executable'] for v in tool_identity.values() if sha(v['executable'])!=v['sha256'])")
destination=ROOT/'scripts/engine/measure-r17-player-upload-ready-pair.py'
assert not destination.exists();destination.write_text(source,encoding='utf8')
print(json.dumps({'profile':profile['identity'],'actor':str(destination)}))
