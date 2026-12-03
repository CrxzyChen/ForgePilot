"""Real Winit window, explicit paused debug control and compact GPU publication.
Posted Win32 messages do not represent physical input or performance qualification.
"""
import ctypes,json,subprocess,sys,time
from ctypes import wintypes
from pathlib import Path
binary,package,destination=sys.argv[1:4]
root=Path(destination);root.mkdir(parents=True,exist_ok=True)
user=ctypes.WinDLL('user32',use_last_error=True)
callback=ctypes.WINFUNCTYPE(wintypes.BOOL,wintypes.HWND,wintypes.LPARAM)
user.EnumWindows.argtypes=[callback,wintypes.LPARAM]
user.GetWindowThreadProcessId.argtypes=[wintypes.HWND,ctypes.POINTER(wintypes.DWORD)]
user.GetWindowTextW.argtypes=[wintypes.HWND,wintypes.LPWSTR,ctypes.c_int]
user.PostMessageW.argtypes=[wintypes.HWND,wintypes.UINT,wintypes.WPARAM,wintypes.LPARAM]
user.MapVirtualKeyW.argtypes=[wintypes.UINT,wintypes.UINT]
child=None;report={'version':'controller-paused-window/1','status':'FAIL','failures':[],'skips':[],
 'scope':'Actual normal compiler/default Player window; paused compact GPU completion and idle stability. No frame/input-to-pixel/performance qualification.'}
def trace():
 rows=[]
 for line in (root/'stderr.txt').read_text(encoding='utf-8').splitlines():
  try: value=json.loads(line)
  except json.JSONDecodeError:continue
  if value.get('kind')=='native-window-input-trace/1':rows.append(value)
 return rows
def wait(predicate):
 until=time.perf_counter()+20
 while time.perf_counter()<until:
  assert child.poll() is None,'Player exited before observation'
  result=predicate()
  if result:return result
  time.sleep(.002)
 raise AssertionError('Paused publication timed out')
def find_window():
 matches=[]
 @callback
 def visit(hwnd,_):
  pid=wintypes.DWORD();user.GetWindowThreadProcessId(hwnd,ctypes.byref(pid))
  if pid.value==child.pid:
   title=ctypes.create_unicode_buffer(512);user.GetWindowTextW(hwnd,title,len(title))
   if 'Controller paused' in title.value:matches.append(hwnd)
  return True
 user.EnumWindows(visit,0)
 return matches[0] if matches else None
def presented(tick,previous=-1):
 return next((r for r in trace() if r['stage']=='present-submitted' and r['tick']==tick
  and r['details'].get('controller') and not r['details']['controller']['pending']
  and r['details']['controller']['work']['publications']>previous),None)
try:
 with (root/'stdout.txt').open('w',encoding='utf-8') as stdout,(root/'stderr.txt').open('w',encoding='utf-8') as stderr:
  child=subprocess.Popen([binary,'--package',package,'--native-debug-controls','--native-window-input-probe','--smoke','120','--smoke-tick','720'],stdout=stdout,stderr=stderr,cwd=root)
  hwnd=wait(find_window);first=wait(lambda:presented(0,0));rows=[first]
  for tick in range(1,5):
   scan=user.MapVirtualKeyW(0x76,0) # F7 performs one authoritative Tick, remaining paused.
   assert user.PostMessageW(hwnd,0x100,0x76,1|scan<<16)
   assert user.PostMessageW(hwnd,0x101,0x76,1|scan<<16|3<<30)
   # The authored camera selects cadence4. First three stepped frames may
   # correctly hold; the fourth must complete GPU publication while still paused.
   rows.append(wait(lambda:presented(tick,rows[0]['details']['controller']['work']['publications'] if tick==4 else -1)))
  before=[r for r in trace() if r['stage']=='present-submitted']
  time.sleep(.3)
  after=[r for r in trace() if r['stage']=='present-submitted']
  assert len(before)==len(after),'Idle paused window kept redrawing after candidate completion'
  assert user.PostMessageW(hwnd,0x10,0,0);child.wait(timeout=5);assert child.returncode==0
 report['trace']=trace();assert not any(r['stage']=='trace-truncated' for r in report['trace'])
 report['publications']=rows;report['idleRedraws']=len(after)-len(before)
 report['receipt']=json.loads((root/'stdout.txt').read_text(encoding='utf-8'))
 construction=report['receipt']['controllerWindowConstruction'];work=construction['presentation']['work']
 assert work['coldVertexUploads']==4 and work['coldDeltaUploads']==4 and work['coldAttributeUploads']==4
 assert work['hotVertexUploads']==0 and construction['residentOutputsAfterClose']==0
 assert construction['passes']['mainSubmissions']>0 and construction['passes']['shadowSubmissions']>0
 assert report['receipt']['close']['tick']==4
 report['status']='PASS'
except Exception as error:
 report['failures'].append(str(error))
 report['trace']=trace()
finally:
 if child and child.poll() is None:child.kill();child.wait(timeout=5)
 (root/'result.json').write_text(json.dumps(report,ensure_ascii=False)+'\n',encoding='utf-8')
print(json.dumps({k:v for k,v in report.items() if k not in ['trace','receipt','publications']}))
sys.exit(0 if report['status']=='PASS' else 1)
