"""Owned normal Player: posted input and actual composed client pixel only.
No physical keyboard/scanout/foreground-focus or replacement render path."""
import ctypes
from ctypes import wintypes
import json
import subprocess
import sys
import time
from pathlib import Path

binary, package, destination, configuration = sys.argv[1:5]
root = Path(destination); root.mkdir(parents=True, exist_ok=True)
config = json.loads(Path(configuration).read_text(encoding='utf-8'))
user = ctypes.WinDLL('user32', use_last_error=True)
gdi = ctypes.WinDLL('gdi32', use_last_error=True)
kernel = ctypes.WinDLL('kernel32', use_last_error=True)
kernel.GetProcessTimes.argtypes = [wintypes.HANDLE,*([ctypes.POINTER(wintypes.FILETIME)]*4)]
kernel.GetProcessTimes.restype = wintypes.BOOL
kernel.GetProcessId.argtypes = [wintypes.HANDLE]; kernel.GetProcessId.restype = wintypes.DWORD
callback = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
user.EnumWindows.argtypes = [callback, wintypes.LPARAM]
user.GetWindowThreadProcessId.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.DWORD)]
user.GetWindowTextW.argtypes = [wintypes.HWND, wintypes.LPWSTR, ctypes.c_int]
user.GetClientRect.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.RECT)]
user.ClientToScreen.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.POINT)]
user.SetWindowPos.argtypes = [wintypes.HWND,wintypes.HWND,ctypes.c_int,ctypes.c_int,ctypes.c_int,ctypes.c_int,wintypes.UINT]
user.WindowFromPoint.argtypes = [wintypes.POINT]; user.WindowFromPoint.restype = wintypes.HWND
user.PostMessageW.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]
user.MapVirtualKeyW.argtypes = [wintypes.UINT, wintypes.UINT]
user.GetDC.argtypes = [wintypes.HWND]; user.GetDC.restype = wintypes.HDC
user.ReleaseDC.argtypes = [wintypes.HWND, wintypes.HDC]
gdi.GetPixel.argtypes = [wintypes.HDC, ctypes.c_int, ctypes.c_int]; gdi.GetPixel.restype = wintypes.DWORD
child = None; hwnd = None; observer_costs = []; trace_rows = []; trace_offset = 0
report = {'status':'FAIL','scope':'NORMAL_SOURCE7_PARENT_INPUT_COMPANION_POSTED_KEYD_VERIFIED_COMPOSED_OWN_CLIENT_PIXEL',
          'physicalKeyboard':'NOT_RUN','photonLatency':'NOT_RUN','samples':[],'failures':[],'skips':[]}

def owned(hwnd):
    assert child.poll() is None, 'Owned Player exited'
    assert kernel.GetProcessId(child._handle)==child.pid, 'Original owned process handle changed'
    creation=wintypes.FILETIME(); exited=wintypes.FILETIME(); kernel_time=wintypes.FILETIME(); user_time=wintypes.FILETIME()
    assert kernel.GetProcessTimes(child._handle,ctypes.byref(creation),ctypes.byref(exited),ctypes.byref(kernel_time),ctypes.byref(user_time))
    birth=str(creation.dwHighDateTime<<32|creation.dwLowDateTime)
    assert exited.dwHighDateTime==0 and exited.dwLowDateTime==0, 'Original owned process exited'
    assert report.setdefault('birthFiletime100ns',birth)==birth, 'Owned process birth changed'
    pid = wintypes.DWORD(); user.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
    assert pid.value == child.pid, 'Owned window PID changed'

def window():
    matches = []
    @callback
    def visit(handle, _):
        pid = wintypes.DWORD(); user.GetWindowThreadProcessId(handle, ctypes.byref(pid))
        if pid.value == child.pid:
            title = ctypes.create_unicode_buffer(512); user.GetWindowTextW(handle,title,512)
            if config['title'] in title.value: matches.append(handle)
        return True
    user.EnumWindows(visit,0); return matches[0] if matches else None

def trace():
    global trace_offset
    with (root/'stderr.txt').open('r',encoding='utf-8') as source:
        source.seek(trace_offset)
        while True:
            position = source.tell(); line = source.readline()
            if not line or not line.endswith('\n'):
                trace_offset = position; break
            try: row = json.loads(line)
            except json.JSONDecodeError: continue
            if row.get('kind') == 'native-window-input-trace/1':
                assert len(trace_rows)<8192, 'Input observer trace capacity exceeded'
                trace_rows.append(row)
    return trace_rows

def wait(predicate, timeout):
    deadline = time.perf_counter()+timeout
    while time.perf_counter()<deadline:
        assert child.poll() is None, 'Player exited before observation'
        result = predicate()
        if result: return result
        time.sleep(.002)
    raise AssertionError('Owned composed pixel observation timed out')

def pixel():
    started=time.perf_counter(); owned(hwnd)
    rect=wintypes.RECT(); assert user.GetClientRect(hwnd,ctypes.byref(rect))
    assert rect.right==1280 and rect.bottom==720, 'Actual Player client must match frozen1280x720'
    x=round(config['pixelAnchor'][0]*rect.right/1280); y=round(config['pixelAnchor'][1]*rect.bottom/720)
    assert 0<=x<rect.right and 0<=y<rect.bottom
    point=wintypes.POINT(x,y); assert user.ClientToScreen(hwnd,ctypes.byref(point))
    # Reject occlusion before reading. Never sample another application's pixel.
    covering=user.WindowFromPoint(point); assert covering, 'Composed anchor unavailable'
    pid=wintypes.DWORD(); user.GetWindowThreadProcessId(covering,ctypes.byref(pid))
    assert pid.value==child.pid, 'Composed anchor occluded by a foreign window'
    dc=user.GetDC(None); assert dc
    try: value=gdi.GetPixel(dc,point.x,point.y)
    finally: user.ReleaseDC(None,dc)
    owned(hwnd)
    assert value!=0xffffffff, 'Composed pixel unavailable'
    r,g,b=value&255,(value>>8)&255,(value>>16)&255
    maximum=max(r,g,b); minimum=min(r,g,b); chroma=maximum-minimum; hue=0
    if chroma:
        if maximum==r: hue=60*((g-b)/chroma)
        elif maximum==g: hue=60*(2+(b-r)/chroma)
        else: hue=60*(4+(r-g)/chroma)
        hue%=360
    cost=(time.perf_counter()-started)*1000; observer_costs.append(cost)
    return {'rgb':[r,g,b],'hue':hue,'visible':maximum>40 and chroma/maximum>.2,'x':x,'y':y,'observerMs':cost}

def color(value):
    p=pixel()
    return p if p['visible'] and ((180<=p['hue']<=240) if value else (30<=p['hue']<=60)) else None

def post_key(down):
    owned(hwnd); scan=user.MapVirtualKeyW(0x44,0)
    assert user.PostMessageW(hwnd,0x100 if down else 0x101,0x44,1|scan<<16|(0 if down else 3<<30))

try:
    with (root/'stdout.txt').open('w',encoding='utf-8') as stdout,(root/'stderr.txt').open('w',encoding='utf-8') as stderr:
        started=time.perf_counter()
        # Input observation stays on the ordinary path with no GPU timer/smoke.
        # Actual source720,120transition and bounded trace checks remain below.
        child=subprocess.Popen([binary,'--package',package,'--native-window-input-trace'],stdout=stdout,stderr=stderr,cwd=root)
        report['pid']=child.pid; hwnd=wait(window,10); report['hwnd']=int(hwnd)
        owned(hwnd)
        assert user.SetWindowPos(hwnd,wintypes.HWND(-1),0,0,0,0,0x01|0x02|0x10)  # own topmost, no move/resize/activation
        wait(lambda:any(r.get('stage')=='present-submitted' for r in trace()),10)
        initial=wait(lambda:color(0),10); report['coldComposedReadyMs']=(time.perf_counter()-started)*1000; report['coldPixel']=initial
        wait(lambda:any(r.get('stage')=='present-submitted' and r.get('tick',0)>=720 for r in trace()),90)
        for index in range(120):
            value=1 if index%2==0 else 0; began=time.perf_counter(); post_key(value)
            observed=wait(lambda:color(value),2)
            report['samples'].append({'index':index,'value':value,'pixel':observed,'elapsedMs':(time.perf_counter()-began)*1000})
        close=time.perf_counter(); owned(hwnd); assert user.PostMessageW(hwnd,0x10,0,0)
        child.wait(timeout=3); report['closeMs']=(time.perf_counter()-close)*1000; assert child.returncode==0
    report['trace']=trace(); assert not any(r.get('stage')=='trace-truncated' for r in trace_rows)
    result=json.loads((root/'stdout.txt').read_text(encoding='utf-8'))
    assert result['kind']=='ai-game-player/native-close-probe' and result['ok']
    assert result['close']['status']=='completed' and result['close']['tick']>=720
    construction=result['controllerWindowConstruction']; assert construction['residentOutputsAfterClose']==0
    assert construction['presentation']['cadence']['lastFrameActors']==32
    assert construction['presentation']['outputs']==128
    presents=[r for r in trace_rows if r.get('stage')=='present-submitted']
    assert max(r['tick'] for r in presents)>=720
    report['actualSourceTicks']=result['close']['tick']; report['actualPresentations']=len(presents)
    report['processIdentity']={'pid':child.pid,'birthFiletime100ns':report['birthFiletime100ns']}
    durations=sorted(s['elapsedMs'] for s in report['samples']); report['inputP95Ms']=durations[113]; report['inputMaxMs']=durations[-1]
    report['observerCostsMs']=observer_costs; report['status']='PASS'
except Exception as error: report['failures'].append(str(error))
finally:
    if child and child.poll() is None: child.kill(); child.wait(timeout=3)
    (root/'result.json').write_text(json.dumps(report,indent=2)+'\n',encoding='utf-8')
print(json.dumps({k:v for k,v in report.items() if k not in ['trace','samples','observerCostsMs']}))
sys.exit(0 if report['status']=='PASS' else 1)
