"""Synthetic input to a uniquely owned Player HWND; never changes global foreground."""
import ctypes,json,sys,psutil,os,time
from ctypes import wintypes as w
owner,op,title=sys.argv[1:4];assert op in ['focus','down','up','blur']
rows=[]
for p in psutil.Process(os.getppid()).children(recursive=True):
 try:
  args=p.cmdline()
  if p.name().lower()=='ai-game-player.exe' and '--native-host-owner' in args and args[args.index('--native-host-owner')+1]==owner:rows.append(p)
 except (psutil.NoSuchProcess,psutil.AccessDenied):pass
assert len(rows)==1
p=rows[0];pid=p.pid;birth=p.create_time()
u=ctypes.WinDLL('user32',use_last_error=True)
u.GetWindowThreadProcessId.argtypes=[w.HWND,ctypes.POINTER(w.DWORD)];u.GetWindowThreadProcessId.restype=w.DWORD
u.GetWindowTextW.argtypes=[w.HWND,w.LPWSTR,ctypes.c_int];u.GetWindowTextW.restype=ctypes.c_int
u.PostMessageW.argtypes=[w.HWND,w.UINT,w.WPARAM,w.LPARAM];u.PostMessageW.restype=w.BOOL
callback=ctypes.WINFUNCTYPE(w.BOOL,w.HWND,w.LPARAM);windows=[]
@callback
def enum(hwnd,_):
 identity=w.DWORD();u.GetWindowThreadProcessId(hwnd,ctypes.byref(identity))
 if identity.value==pid:
  text=ctypes.create_unicode_buffer(512);u.GetWindowTextW(hwnd,text,512)
  if text.value==title:windows.append(hwnd)
 return True
u.EnumWindows.argtypes=[callback,w.LPARAM];u.EnumWindows.restype=w.BOOL
for attempt in range(100):
 assert p.is_running() and p.create_time()==birth
 windows.clear();assert u.EnumWindows(enum,0)
 if windows:break
 time.sleep(.05)
assert len(windows)==1
messages={'focus':[(0x86,1,0),(0x7,0,0)],'down':[(0x100,0x4e,0x00310001)],'up':[(0x101,0x4e,0xc0310001)],'blur':[(0x8,0,0),(0x86,0,0)]}[op]
for message,a,b in messages:assert u.PostMessageW(windows[0],message,a,b)
print(json.dumps({'pid':pid,'birth':birth,'owner':owner,'operation':op,'messages':messages,'scope':'owned synthetic window messages, not physical input latency'}))
