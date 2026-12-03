"""Post ordinary WM_CLOSE to a verified preview process; never targets other windows."""
import ctypes,json,sys,psutil,time
from ctypes import wintypes as w
title=sys.argv[3];assert title and len(title)<256
pid=int(sys.argv[1]);birth=float(sys.argv[2]);p=psutil.Process(pid)
assert p.create_time()==birth and p.name().lower()=='ai-game-player.exe'
args=p.cmdline();assert '--native-host-stdio' in args and '--native-host-owner' in args
u=ctypes.WinDLL('user32',use_last_error=True)
u.GetWindowThreadProcessId.argtypes=[w.HWND,ctypes.POINTER(w.DWORD)];u.GetWindowThreadProcessId.restype=w.DWORD
u.GetWindowTextW.argtypes=[w.HWND,w.LPWSTR,ctypes.c_int];u.GetWindowTextW.restype=ctypes.c_int
u.IsWindowVisible.argtypes=[w.HWND];u.IsWindowVisible.restype=w.BOOL
u.PostMessageW.argtypes=[w.HWND,w.UINT,w.WPARAM,w.LPARAM];u.PostMessageW.restype=w.BOOL
callback=ctypes.WINFUNCTYPE(w.BOOL,w.HWND,w.LPARAM);windows=[]
@callback
def enum(hwnd,_):
 owner=w.DWORD();u.GetWindowThreadProcessId(hwnd,ctypes.byref(owner))
 if owner.value==pid and u.IsWindowVisible(hwnd):
  text=ctypes.create_unicode_buffer(512);u.GetWindowTextW(hwnd,text,512)
  windows.append({'hwnd':hwnd,'title':text.value})
 return True
u.EnumWindows.argtypes=[callback,w.LPARAM];u.EnumWindows.restype=w.BOOL
deadline=time.monotonic()+5
while time.monotonic()<deadline:
 assert p.is_running() and p.create_time()==birth
 windows.clear();assert u.EnumWindows(enum,0)
 if any(row['title']==title for row in windows):break
 time.sleep(.05)
observed=list(windows);windows=[row['hwnd'] for row in windows if row['title']==title]
assert len(windows)==1,('OWNED_GAME_WINDOW',observed)
assert p.is_running() and p.create_time()==birth
assert u.PostMessageW(windows[0],0x10,0,0)
print(json.dumps({'pid':pid,'birth':birth,'window':windows[0],'message':'WM_CLOSE','observedWindows':observed}))
