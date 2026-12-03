"""Causal IK geometry latency with held-input negative controls on an owned window."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile

prepared_path=Path(sys.argv[1]).resolve();prepared=json.loads(prepared_path.read_text(encoding='utf-8'))
assert prepared['identity']=='native-pose-input-companion/1'
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
for path,expected in prepared['hashes'].items():assert sha(path)==expected,path
base=Path(__file__).resolve().parents[2]
landmark_path=base/'docs/development/contracts/N08-POSE-INPUT-LANDMARKS.json'
landmarks=json.loads(landmark_path.read_text(encoding='utf-8'))
assert sha(base/landmarks['calibration'])==landmarks['calibrationSha256']
out=Path(tempfile.mkdtemp(prefix='pose-input-',dir=prepared_path.parent))
method=base/'scripts/engine/check-controller-input-pixel-window.py'
source=method.read_text(encoding='utf-8');assert source.count('\ntry:\n    with ')==1
sys.argv=[sys.argv[0],prepared['binary'],prepared['package'],str(out),prepared['configuration']]
exec(compile(source.split('\ntry:\n    with ')[0],str(method),'exec'))
user.GetDpiForWindow.argtypes=[wintypes.HWND];user.GetDpiForWindow.restype=wintypes.UINT
user.GetForegroundWindow.restype=wintypes.HWND
def focus_reference():
    handle=user.GetForegroundWindow();pid=wintypes.DWORD()
    if handle:user.GetWindowThreadProcessId(handle,ctypes.byref(pid))
    return dict(hwnd=int(handle or 0),pid=pid.value)

measurement_focus=None

def bind_posted_input_focus():
    global measurement_focus
    current=focus_reference()
    measurement_focus=current['hwnd']==int(hwnd)
    report['focusBoundary']=dict(version='posted-pose-focus/2',foreground=current,target=int(hwnd),expectedTargetFocused=measurement_focus)

def check_sample_focus():
    if measurement_focus is not None:
        current=focus_reference()
        if (current['hwnd']==int(hwnd))!=measurement_focus:
            report['focusInterruption']=dict(at=time.perf_counter(),foreground=current)
            raise AssertionError('POSE_INPUT_FOCUS_CHANGED_DURING_MEASUREMENT')

report.update(scope='ORDINARY_NATIVE_IK_GEOMETRY_POSTED_COMPOSED_INPUT',holds=[],
              prepared=str(prepared_path),preparedSha256=sha(prepared_path),
              methodHashes={str(p):sha(p) for p in [Path(__file__).resolve(),method,landmark_path,base/'docs/development/contracts/N08-POSE-INPUT-BATCHED-OBSERVER.json']},
              qualification='NOT_RUN')
report['methodHashes'][str(base/'docs/development/contracts/N08-POSE-INPUT-FOCUS-STABILITY.json')]=sha(base/'docs/development/contracts/N08-POSE-INPUT-FOCUS-STABILITY.json')
(root/'collector.py').write_bytes(Path(__file__).read_bytes())

class Header(ctypes.Structure):
    _fields_=[('size',wintypes.DWORD),('width',wintypes.LONG),('height',wintypes.LONG),
              ('planes',wintypes.WORD),('bits',wintypes.WORD),('compression',wintypes.DWORD),
              ('imageSize',wintypes.DWORD),('xppm',wintypes.LONG),('yppm',wintypes.LONG),
              ('used',wintypes.DWORD),('important',wintypes.DWORD)]
class BitmapInfo(ctypes.Structure):
    _fields_=[('header',Header),('colors',wintypes.DWORD*1)]
gdi.CreateCompatibleDC.argtypes=[wintypes.HDC];gdi.CreateCompatibleDC.restype=wintypes.HDC
gdi.CreateDIBSection.argtypes=[wintypes.HDC,ctypes.POINTER(BitmapInfo),wintypes.UINT,ctypes.POINTER(ctypes.c_void_p),wintypes.HANDLE,wintypes.DWORD]
gdi.CreateDIBSection.restype=wintypes.HANDLE
gdi.SelectObject.argtypes=[wintypes.HDC,wintypes.HANDLE];gdi.SelectObject.restype=wintypes.HANDLE
gdi.BitBlt.argtypes=[wintypes.HDC,ctypes.c_int,ctypes.c_int,ctypes.c_int,ctypes.c_int,wintypes.HDC,ctypes.c_int,ctypes.c_int,wintypes.DWORD]
gdi.DeleteObject.argtypes=[wintypes.HANDLE];gdi.DeleteDC.argtypes=[wintypes.HDC]
all_points=[p for group in landmarks['points'] for p in group]
left=min(p[0] for p in all_points);top=min(p[1] for p in all_points)
width=max(p[0] for p in all_points)-left+1;height=max(p[1] for p in all_points)-top+1
screen_dc=memory_dc=bitmap=previous_bitmap=None;bits=ctypes.c_void_p()

def open_observer():
    global screen_dc,memory_dc,bitmap,previous_bitmap
    screen_dc=user.GetDC(None);assert screen_dc
    memory_dc=gdi.CreateCompatibleDC(screen_dc);assert memory_dc
    info=BitmapInfo();info.header=Header(ctypes.sizeof(Header),width,-height,1,32,0,width*height*4,0,0,0,0)
    bitmap=gdi.CreateDIBSection(screen_dc,ctypes.byref(info),0,ctypes.byref(bits),None,0);assert bitmap and bits.value
    previous_bitmap=gdi.SelectObject(memory_dc,bitmap);assert previous_bitmap

def pose():
    started=time.perf_counter();owned(hwnd);check_sample_focus()
    rect=wintypes.RECT();assert user.GetClientRect(hwnd,ctypes.byref(rect))
    assert (rect.right,rect.bottom)==(1280,720) and user.GetDpiForWindow(hwnd)==96
    origin=wintypes.POINT(0,0);assert user.ClientToScreen(hwnd,ctypes.byref(origin))
    points=[];pixels=[]
    for group in landmarks['points']:
        for x,y in group:
            point=wintypes.POINT(origin.x+x,origin.y+y);covering=user.WindowFromPoint(point)
            assert covering;pid=wintypes.DWORD();user.GetWindowThreadProcessId(covering,ctypes.byref(pid))
            assert pid.value==child.pid,'Pose landmark occluded by foreign window'
            points.append(point)
    assert gdi.BitBlt(memory_dc,0,0,width,height,screen_dc,origin.x+left,origin.y+top,0x00CC0020|0x40000000)
    # Finish batched GDI writes before direct CPU access to the DIB memory.
    assert gdi.GdiFlush()
    raw=ctypes.string_at(bits,width*height*4)
    for x,y in all_points:
        offset=((y-top)*width+x-left)*4;b,g,r=raw[offset:offset+3];pixels.append([r,g,b])
    foreground=[r>25 and b>40 and g<r*.5 and g<b*.5 for r,g,b in pixels]
    split=len(landmarks['points'][0]);score0=sum(foreground[:split])+sum(not b for b in foreground[split:]);score1=len(foreground)-score0
    state=0 if score0>=landmarks['requiredCorrect'] else 1 if score1>=landmarks['requiredCorrect'] else None
    cost=(time.perf_counter()-started)*1000;observer_costs.append(cost)
    return dict(state=state,score0=score0,score1=score1,pixels=pixels,observerMs=cost)

def match(value):
    observed=pose();return observed if observed['state']==value else None

def held(value):
    post_key(value);time.sleep(.3)
    began=time.perf_counter();row=dict(value=value,observations=0,correct=0,unclassified=0,opposite=[])
    report['holds'].append(row)
    while time.perf_counter()-began<4:
        observed=pose();row['observations']+=1
        if observed['state']==value:row['correct']+=1
        elif observed['state'] is None:row['unclassified']+=1
        elif len(row['opposite'])<8:row['opposite'].append(observed)
        time.sleep(.01)
    assert row['observations']>=100 and row['correct']/row['observations']>=.9 and not row['opposite'], 'HELD_POSE_NOT_DISTINCT:'+json.dumps(row)

try:
    with (root/'stdout.txt').open('w',encoding='utf-8') as so,(root/'stderr.txt').open('w',encoding='utf-8') as se:
        child=subprocess.Popen([binary,'--package',package,'--native-window-input-trace'],stdout=so,stderr=se,cwd=root)
        report['pid']=child.pid;hwnd=wait(window,10);owned(hwnd)
        assert user.SetWindowPos(hwnd,wintypes.HWND(-1),0,0,0,0,0x01|0x02|0x10)
        open_observer()
        wait(lambda:any(r.get('stage')=='present-submitted' and r.get('tick',0)>=720 for r in trace()),90)
        bind_posted_input_focus()
        for value in [0,1]:held(value)
        post_key(False);wait(lambda:match(0),2)
        for index in range(120):
            value=1 if index%2==0 else 0;wait(lambda:match(1-value),2)
            began=time.perf_counter();post_key(value);observed=wait(lambda:match(value),2)
            report['samples'].append(dict(index=index,value=value,elapsedMs=(time.perf_counter()-began)*1000,pose=observed))
        close=time.perf_counter();owned(hwnd);assert user.PostMessageW(hwnd,0x10,0,0)
        child.wait(timeout=5);assert child.returncode==0;report['closeMs']=(time.perf_counter()-close)*1000
    data=json.loads((root/'stdout.txt').read_text(encoding='utf-8'))
    assert data['kind']=='ai-game-player/native-close-probe' and data['ok']
    assert data['close']['status']=='completed' and data['close']['tick']>=720
    construction=data['controllerWindowConstruction'];assert construction['residentOutputsAfterClose']==0
    assert construction['presentation']['cadence']['lastFrameActors']==32 and construction['presentation']['outputs']==128
    report['construction']=construction;report['actualSourceTicks']=data['close']['tick']
    values=sorted(s['elapsedMs'] for s in report['samples']);assert len(values)==120
    report.update(status='MEASURED',inputP95Ms=values[113],inputMaxMs=values[-1],observerCostsMs=observer_costs,
                  qualification='PASS_IK_POSE_INPUT' if values[113]<=100 else 'FAIL_IK_POSE_INPUT')
except Exception as error:report['failures'].append(str(error))
finally:
    if previous_bitmap:gdi.SelectObject(memory_dc,previous_bitmap)
    if bitmap:gdi.DeleteObject(bitmap)
    if memory_dc:gdi.DeleteDC(memory_dc)
    if screen_dc:user.ReleaseDC(None,screen_dc)
    if child and child.poll() is None:
        try:owned(hwnd);assert user.PostMessageW(hwnd,0x10,0,0);child.wait(timeout=5)
        except Exception:report['forced']=True;child.kill();child.wait(timeout=5)
    for path,expected in prepared['hashes'].items():assert sha(path)==expected,path
    (root/'result.json').write_text(json.dumps(report,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(out=str(root),status=report['status'],qualification=report['qualification'],inputP95Ms=report.get('inputP95Ms'),failures=report['failures'])))
sys.exit(0 if report['qualification']=='PASS_IK_POSE_INPUT' else 1)
