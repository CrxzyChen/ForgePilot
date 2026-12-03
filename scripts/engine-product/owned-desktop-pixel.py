"""Bounded, read-only pixel probe for one owned visible Electron window."""
import base64,ctypes,io,json,os,sys,time
from ctypes import wintypes as w
import psutil
from PIL import Image
pid=int(sys.argv[1]);expected=os.path.normcase(os.path.realpath(sys.argv[2]));process=psutil.Process(pid);birth=process.create_time();assert os.path.normcase(os.path.realpath(process.exe()))==expected
u=ctypes.WinDLL('user32',use_last_error=True);g=ctypes.WinDLL('gdi32',use_last_error=True)
u.SetProcessDpiAwarenessContext.argtypes=[ctypes.c_void_p];u.SetProcessDpiAwarenessContext.restype=w.BOOL;u.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))
u.GetWindowThreadProcessId.argtypes=[w.HWND,ctypes.POINTER(w.DWORD)];u.GetWindowThreadProcessId.restype=w.DWORD
u.IsWindowVisible.argtypes=[w.HWND];u.IsWindowVisible.restype=w.BOOL
u.GetClientRect.argtypes=[w.HWND,ctypes.POINTER(w.RECT)];u.GetClientRect.restype=w.BOOL
u.ClientToScreen.argtypes=[w.HWND,ctypes.POINTER(w.POINT)];u.ClientToScreen.restype=w.BOOL
u.WindowFromPoint.argtypes=[w.POINT];u.WindowFromPoint.restype=w.HWND
u.GetAncestor.argtypes=[w.HWND,w.UINT];u.GetAncestor.restype=w.HWND
u.GetForegroundWindow.restype=w.HWND
u.GetDC.argtypes=[w.HWND];u.GetDC.restype=w.HDC
u.ReleaseDC.argtypes=[w.HWND,w.HDC];u.ReleaseDC.restype=ctypes.c_int
g.GetPixel.argtypes=[w.HDC,ctypes.c_int,ctypes.c_int];g.GetPixel.restype=w.DWORD
callback_type=ctypes.WINFUNCTYPE(w.BOOL,w.HWND,w.LPARAM);windows=[]
@callback_type
def enum(hwnd,_):
 owner=w.DWORD();u.GetWindowThreadProcessId(hwnd,ctypes.byref(owner))
 if owner.value==pid and u.IsWindowVisible(hwnd):windows.append(hwnd)
 return True
u.EnumWindows.argtypes=[callback_type,w.LPARAM];u.EnumWindows.restype=w.BOOL;assert u.EnumWindows(enum,0)
assert len(windows)==1,('OWNED_VISIBLE_WINDOW',windows);hwnd=windows[0]
print(json.dumps({'ready':True,'pid':pid,'birth':birth,'hwnd':hwnd,'helperPid':os.getpid(),'helperBirth':psutil.Process().create_time()}),flush=True)
for sequence,line in enumerate(sys.stdin,1):
 assert sequence<=16000 and len(line.encode())<=512
 r=json.loads(line);assert set(r)=={'id','x','y','width','height'} and r['id']==sequence
 assert r['width']==r['height']==1 and all(type(r[k]) is int for k in ['x','y'])
 assert process.is_running() and process.create_time()==birth and u.IsWindowVisible(hwnd)
 rect=w.RECT();assert u.GetClientRect(hwnd,ctypes.byref(rect));assert 0<=r['x']<rect.right and 0<=r['y']<rect.bottom
 assert (rect.right,rect.bottom)==(2000,1200),('CLIENT_GEOMETRY',rect.right,rect.bottom)
 point=w.POINT(r['x'],r['y']);assert u.ClientToScreen(hwnd,ctypes.byref(point))
 at=u.WindowFromPoint(point);assert at and u.GetAncestor(at,2)==hwnd,('PIXEL_OCCLUDED',at,hwnd)
 started=time.perf_counter_ns();dc=u.GetDC(None);assert dc
 try:value=g.GetPixel(dc,point.x,point.y)
 finally:assert u.ReleaseDC(None,dc)
 assert value!=0xffffffff
 rgb=(value&255,(value>>8)&255,(value>>16)&255);buffer=io.BytesIO();Image.new('RGB',(1,1),rgb).save(buffer,format='PNG');png=buffer.getvalue();assert 0<len(png)<=65536
 print(json.dumps({'id':sequence,'data':base64.b64encode(png).decode(),'desktop':{'pid':pid,'birth':birth,'hwnd':hwnd,'foreground':u.GetForegroundWindow(),'screen':[point.x,point.y],'rgb':rgb,'readNs':str(time.perf_counter_ns()-started)}}),flush=True)
