"""Dedicated real Winit/wgpu window. Posted Win32 input, with visible pixel
observations; not a physical keyboard, compositor scan-out or photon measurement."""
import ctypes
from ctypes import wintypes
import json
import subprocess
import sys
import time
from pathlib import Path

binary, package, destination, mode = sys.argv[1:5]
options = json.loads(Path(sys.argv[5]).read_text(encoding='utf-8')) if len(sys.argv)>5 else {}
root = Path(destination)
root.mkdir(parents=True, exist_ok=True)
user = ctypes.WinDLL('user32', use_last_error=True)
gdi = ctypes.WinDLL('gdi32', use_last_error=True)
callback = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
user.EnumWindows.argtypes = [callback, wintypes.LPARAM]
user.GetWindowThreadProcessId.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.DWORD)]
user.GetWindowTextW.argtypes = [wintypes.HWND, wintypes.LPWSTR, ctypes.c_int]
user.GetClientRect.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.RECT)]
user.ClientToScreen.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.POINT)]
user.PostMessageW.argtypes = [wintypes.HWND,wintypes.UINT,wintypes.WPARAM,wintypes.LPARAM]
user.MapVirtualKeyW.argtypes = [wintypes.UINT,wintypes.UINT]
user.GetDC.argtypes = [wintypes.HWND]
user.GetDC.restype = wintypes.HDC
user.ReleaseDC.argtypes = [wintypes.HWND,wintypes.HDC]
gdi.GetPixel.argtypes = [wintypes.HDC,ctypes.c_int,ctypes.c_int]
gdi.GetPixel.restype = wintypes.DWORD
child = None
report = {'status':'FAIL','mode':mode,'scope':'REAL_WINDOW_POSTED_INPUT_AND_CLIENT_PIXEL_OBSERVATION',
          'hardwareInput':'NOT_RUN','scanOutLatency':'NOT_RUN','samples':[], 'failures':[], 'skips':[]}

def trace():
    result=[]
    for line in (root/'stderr.txt').read_text(encoding='utf-8').splitlines():
        try: row=json.loads(line)
        except json.JSONDecodeError: continue
        if row.get('kind')=='native-window-input-trace/1': result.append(row)
    return result

def wait(predicate, timeout=20):
    deadline=time.perf_counter()+timeout
    while time.perf_counter()<deadline:
        assert child.poll() is None, 'Player exited before observation'
        value=predicate()
        if value: return value
        time.sleep(.002)
    raise AssertionError('Window observation timed out')

def find_window():
    matches=[]
    @callback
    def visit(hwnd,_):
        pid=wintypes.DWORD()
        user.GetWindowThreadProcessId(hwnd,ctypes.byref(pid))
        if pid.value==child.pid:
            title=ctypes.create_unicode_buffer(512)
            user.GetWindowTextW(hwnd,title,len(title))
            if options.get('title','Neutral R11 window') in title.value: matches.append(hwnd)
        return True
    user.EnumWindows(visit,0)
    return matches[0] if matches else None

def post_key(hwnd,key,down):
    scan=user.MapVirtualKeyW(key,0)
    assert user.PostMessageW(hwnd,0x100 if down else 0x101,key,1 | scan<<16 | (0 if down else 3<<30))

def tap(hwnd,key):
    post_key(hwnd,key,True);post_key(hwnd,key,False)

def pixel(hwnd):
    rect=wintypes.RECT()
    assert user.GetClientRect(hwnd,ctypes.byref(rect))
    point=wintypes.POINT(rect.right//2,rect.bottom//2)
    assert user.ClientToScreen(hwnd,ctypes.byref(point))
    # A DirectX flip surface can leave its GDI client DC stale. Observe the
    # composed desktop at this test window's client coordinates instead.
    dc=user.GetDC(None)
    assert dc
    try: value=gdi.GetPixel(dc,point.x,point.y)
    finally: user.ReleaseDC(None,dc)
    assert value!=0xffffffff,'Client pixels unavailable'
    return [value&255,(value>>8)&255,(value>>16)&255]

def color(hwnd,blue):
    r,g,b=pixel(hwnd)
    if options.get('markerDimension')=='3d':
        # R14's native shaded cube has the existing .22 ambient lighting.
        # Distinct hues remain observable; the flat 2D fixture keeps its original
        # absolute brightness rule below. Input/close timing budgets are unchanged.
        return b>r*1.5 and b>100 if blue else r>90 and g>60 and r>g and g>b*1.2
    return b>r*1.5 and b>100 if blue else r>140 and g>80 and r>g and g>b*1.2

try:
    args=[binary,'--package',package,'--native-debug-controls','--native-window-input-probe','--smoke','120','--smoke-tick','720']
    if mode=='slow': args+=['--native-window-input-hold']
    with (root/'stdout.txt').open('w',encoding='utf-8') as stdout,(root/'stderr.txt').open('w',encoding='utf-8') as stderr:
        child=subprocess.Popen(args,stdout=stdout,stderr=stderr,cwd=root)
        hwnd=wait(find_window)
        wait(lambda:any(r['stage']=='present-submitted' for r in trace()))
        wait(lambda:color(hwnd,False))
        report['initialPixel']=pixel(hwnd)
        tap(hwnd,0x75)  # F6 resumes the initially paused diagnostic window.
        if mode=='normal':
            for i in range(60):
                for down in [True,False]:
                    start=time.perf_counter();post_key(hwnd,0x44,down)
                    wait(lambda:color(hwnd,down),timeout=2)
                    elapsed=(time.perf_counter()-start)*1000
                    report['samples'].append({'sequence':len(report['samples'])+1,'pressed':down,'postedToObservedPixelMs':elapsed})
            durations=sorted(row['postedToObservedPixelMs'] for row in report['samples'])
            report['p95Ms']=durations[113];report['maxMs']=durations[-1]
            assert report['p95Ms']<=100,report['p95Ms']
            # The automated window starts inactive. Establish the posted active
            # focus state first: Winit emits Focused(false) only for a transition.
            # These messages do not request OS foreground focus.
            assert user.PostMessageW(hwnd,0x86,1,0)  # WM_NCACTIVATE
            assert user.PostMessageW(hwnd,0x7,0,0)   # WM_SETFOCUS
            post_key(hwnd,0x44,True);wait(lambda:color(hwnd,True),timeout=2)
            assert user.PostMessageW(hwnd,0x8,0,0)
            assert user.PostMessageW(hwnd,0x86,0,0)
            wait(lambda:color(hwnd,False),timeout=2)
            report['focusRelease']='PASS'
        else:
            held=wait(lambda:next((r for r in trace() if r['stage']=='hold-started'),None))
            start=time.perf_counter();post_key(hwnd,0x44,True)
            received=wait(lambda:next((r for r in trace() if r['stage']=='key-received' and r['atMicros']>held['atMicros'] and 'KeyD' in r['details'].get('physicalKey','')),None),timeout=.5)
            elapsed=(time.perf_counter()-start)*1000
            report['inputServiceMs']=elapsed
            assert elapsed<=100,elapsed
            assert not any(r['stage']=='hold-finished' for r in trace()),'Input observation happened after the blocked worker returned'
        close=time.perf_counter();assert user.PostMessageW(hwnd,0x10,0,0)
        child.wait(timeout=2)
        report['closeMs']=(time.perf_counter()-close)*1000
        assert report['closeMs']<=2000
        report['exitCode']=child.returncode
        assert child.returncode==0,child.returncode
    rows=trace();report['trace']=rows
    assert rows and not any(r['stage']=='trace-truncated' for r in rows)
    assert any(r['stage']=='present-submitted' for r in rows)
    assert any(r['stage']=='window-loop-ended' for r in rows)
    report['status']='PASS'
except Exception as error:
    report['failures'].append(str(error))
    if child and child.poll() is None:
        try:
            report['lastPixel']=pixel(hwnd)
            tap(hwnd,0x75)
            time.sleep(.05)
        except Exception as diagnostic:
            report['diagnosticError']=str(diagnostic)
finally:
    if child and child.poll() is None: child.kill();child.wait(timeout=3)
    (root/'result.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps({k:v for k,v in report.items() if k not in ['trace','samples']}))
sys.exit(0 if report['status']=='PASS' else 1)
