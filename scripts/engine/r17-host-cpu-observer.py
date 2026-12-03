"""Read-only CPU/window observer for a declared owned test-process tree."""
import ctypes,json,sys,time,traceback
from ctypes import wintypes as w
k=ctypes.WinDLL('kernel32',use_last_error=True);u=ctypes.WinDLL('user32',use_last_error=True)
k.OpenProcess.argtypes=[w.DWORD,w.BOOL,w.DWORD];k.OpenProcess.restype=w.HANDLE
k.GetProcessTimes.argtypes=[w.HANDLE,*([ctypes.POINTER(w.FILETIME)]*4)];k.GetProcessTimes.restype=w.BOOL
k.CloseHandle.argtypes=[w.HANDLE];k.CloseHandle.restype=w.BOOL
enum=ctypes.WINFUNCTYPE(w.BOOL,w.HWND,w.LPARAM);u.EnumWindows.argtypes=[enum,w.LPARAM];u.EnumWindows.restype=w.BOOL
u.GetWindowThreadProcessId.argtypes=[w.HWND,ctypes.POINTER(w.DWORD)];u.GetWindowThreadProcessId.restype=w.DWORD
u.GetWindowTextW.argtypes=[w.HWND,w.LPWSTR,ctypes.c_int];u.GetWindowTextW.restype=ctypes.c_int
u.IsWindowVisible.argtypes=[w.HWND];u.IsWindowVisible.restype=w.BOOL
u.GetDpiForWindow.argtypes=[w.HWND];u.GetDpiForWindow.restype=w.UINT
u.GetClientRect.argtypes=[w.HWND,ctypes.POINTER(w.RECT)];u.GetClientRect.restype=w.BOOL
u.SetThreadDpiAwarenessContext.argtypes=[ctypes.c_void_p];u.SetThreadDpiAwarenessContext.restype=ctypes.c_void_p
handles=[];player=None
def cpu(handle):
 values=[w.FILETIME() for _ in range(4)];assert k.GetProcessTimes(handle,*[ctypes.byref(v) for v in values])
 nums=[(v.dwHighDateTime<<32)|v.dwLowDateTime for v in values]
 return {'creationFileTime100ns':str(nums[0]),'exitFileTime100ns':str(nums[1]),'cpu100ns':nums[2]+nums[3]}
def window():
 matches=[]
 @enum
 def visit(hwnd,_):
  pid=w.DWORD();u.GetWindowThreadProcessId(hwnd,ctypes.byref(pid))
  if pid.value==player['pid'] and u.IsWindowVisible(hwnd):
   title=ctypes.create_unicode_buffer(1024);u.GetWindowTextW(hwnd,title,1024)
   if title.value==player['title']:matches.append(hwnd)
  return True
 assert u.EnumWindows(visit,0) and len(matches)==1
 previous=u.SetThreadDpiAwarenessContext(ctypes.c_void_p(-4));assert previous
 try:
  rect=w.RECT();assert u.GetClientRect(matches[0],ctypes.byref(rect));dpi=u.GetDpiForWindow(matches[0]);size=[rect.right-rect.left,rect.bottom-rect.top]
  assert dpi==96 and size==[1280,720],(dpi,size)
  return {'pid':player['pid'],'title':player['title'],'dpi':dpi,'physicalClient':size,'logicalClient':[v*96/dpi for v in size]}
 finally:assert u.SetThreadDpiAwarenessContext(previous)
try:
 for line in sys.stdin:
  try:
   req=json.loads(line);op=req['op'];began=time.perf_counter_ns()
   if op=='bind':
    assert not handles;player=req['player']
    for p in req['processes']:
     h=k.OpenProcess(0x1000,False,p['pid']);assert h;v=cpu(h);assert v['exitFileTime100ns']=='0'
     assert abs(int(v['creationFileTime100ns'])-int(p['cimBirthFileTime100ns']))<10
     handles.append((p,h,v['creationFileTime100ns']))
    result={'bound':[{'process':p,'creationFileTime100ns':birth} for p,_,birth in handles],'window':window()}
   elif op=='snapshot':
    rows=[]
    for p,h,birth in handles:
     a=time.perf_counter_ns();v=cpu(h);b=time.perf_counter_ns();assert v['creationFileTime100ns']==birth and v['exitFileTime100ns']=='0'
     rows.append({'pid':p['pid'],'role':p['role'],'queryStartedNs':a,'queryEndedNs':b,**v})
    result={'processes':rows,'window':window()}
   elif op=='close':result={'closedHandles':len(handles)}
   else:raise AssertionError(op)
   print(json.dumps({'id':req['id'],'status':'PASS','startedNs':began,'endedNs':time.perf_counter_ns(),'data':result}),flush=True)
   if op=='close':break
  except Exception:
   print(json.dumps({'id':req.get('id'),'status':'FAIL','error':traceback.format_exc()}),flush=True);break
finally:
 for _,h,_ in handles:k.CloseHandle(h)
