"""Ordinary Player window: 120 warm + 600 measured presentations and 120
posted KeyD transitions. Desktop pixels, not physical keyboard/photon latency.
No diagnostic pause, tick hold or alternate render path is enabled."""
import ctypes
from ctypes import wintypes
import json
import subprocess
import sys
import time
from pathlib import Path

binary, package, destination = sys.argv[1:]
root=Path(destination);root.mkdir(parents=True,exist_ok=True)
user=ctypes.WinDLL('user32',use_last_error=True);gdi=ctypes.WinDLL('gdi32',use_last_error=True)
callback=ctypes.WINFUNCTYPE(wintypes.BOOL,wintypes.HWND,wintypes.LPARAM)
user.EnumWindows.argtypes=[callback,wintypes.LPARAM]
user.GetWindowThreadProcessId.argtypes=[wintypes.HWND,ctypes.POINTER(wintypes.DWORD)]
user.GetWindowTextW.argtypes=[wintypes.HWND,wintypes.LPWSTR,ctypes.c_int]
user.GetClientRect.argtypes=[wintypes.HWND,ctypes.POINTER(wintypes.RECT)]
user.ClientToScreen.argtypes=[wintypes.HWND,ctypes.POINTER(wintypes.POINT)]
user.PostMessageW.argtypes=[wintypes.HWND,wintypes.UINT,wintypes.WPARAM,wintypes.LPARAM]
user.MapVirtualKeyW.argtypes=[wintypes.UINT,wintypes.UINT]
user.GetDC.argtypes=[wintypes.HWND];user.GetDC.restype=wintypes.HDC
user.ReleaseDC.argtypes=[wintypes.HWND,wintypes.HDC]
gdi.GetPixel.argtypes=[wintypes.HDC,ctypes.c_int,ctypes.c_int];gdi.GetPixel.restype=wintypes.DWORD
child=None
report={'status':'FAIL','scope':'ORDINARY_REAL_WINDOW_RELEASE_POSTED_INPUT_COMPOSED_PIXELS','physicalInput':'NOT_RUN','photonLatency':'NOT_RUN','gpuTimestampMs':'NOT_RUN','samples':[],'failures':[],'skips':[]}
pixel_costs=[]

def trace():
    rows=[]
    for line in (root/'stderr.txt').read_text(encoding='utf-8').splitlines():
        try:r=json.loads(line)
        except json.JSONDecodeError:continue
        if r.get('kind')=='native-window-input-trace/1':rows.append(r)
    return rows
def wait(predicate,timeout=15):
    end=time.perf_counter()+timeout
    while time.perf_counter()<end:
        assert child.poll() is None,'Window exited early'
        value=predicate()
        if value:return value
        time.sleep(.002)
    raise AssertionError('Observation timeout')
def window():
    matches=[]
    @callback
    def visit(hwnd,_):
        pid=wintypes.DWORD();user.GetWindowThreadProcessId(hwnd,ctypes.byref(pid))
        if pid.value==child.pid:
            title=ctypes.create_unicode_buffer(512);user.GetWindowTextW(hwnd,title,512)
            if 'Neutral R12 window' in title.value:matches.append(hwnd)
        return True
    user.EnumWindows(visit,0);return matches[0] if matches else None
def pixel(hwnd):
    started=time.perf_counter()
    rect=wintypes.RECT();assert user.GetClientRect(hwnd,ctypes.byref(rect))
    point=wintypes.POINT(rect.right//2,rect.bottom//2);assert user.ClientToScreen(hwnd,ctypes.byref(point))
    dc=user.GetDC(None);assert dc
    try:value=gdi.GetPixel(dc,point.x,point.y)
    finally:user.ReleaseDC(None,dc)
    assert value!=0xffffffff
    pixel_costs.append((time.perf_counter()-started)*1000)
    return [value&255,(value>>8)&255,(value>>16)&255]
def color(hwnd,blue):
    r,g,b=pixel(hwnd)
    return b>r*1.5 and b>100 if blue else r>140 and g>80 and r>g and g>b*1.2
def memory():
    command=f'$p=Get-Process -Id {child.pid}; @{{rssBytes=$p.WorkingSet64;peakRssBytes=$p.PeakWorkingSet64;cpuMs=$p.TotalProcessorTime.TotalMilliseconds}}|ConvertTo-Json -Compress'
    return json.loads(subprocess.check_output(['powershell.exe','-NoProfile','-NonInteractive','-Command',command],text=True))
try:
    with (root/'stdout.txt').open('w',encoding='utf-8') as stdout,(root/'stderr.txt').open('w',encoding='utf-8') as stderr:
        started=time.perf_counter()
        child=subprocess.Popen([binary,'--package',package,'--native-window-input-trace','--profile-frames','720'],stdout=stdout,stderr=stderr,cwd=root)
        hwnd=wait(window)
        wait(lambda:any(r['stage']=='present-submitted' for r in trace()))
        report['processToFirstPresentMs']=(time.perf_counter()-started)*1000
        wait(lambda:color(hwnd,False))
        wait(lambda:sum(r['stage']=='present-submitted' for r in trace())>=120)
        report['warmMemory']=memory()
        wait(lambda:sum(r['stage']=='present-submitted' for r in trace())>=680)
        report['hotMemory']=memory()
        child.wait(timeout=20);report['exitCode']=child.returncode;assert child.returncode==0
    diagnostics=[]
    for line in (root/'stderr.txt').read_text(encoding='utf-8').splitlines():
        try:diagnostics.append(json.loads(line))
        except json.JSONDecodeError:continue
    report['diagnostics']=[r for r in diagnostics if r.get('kind')!='native-window-input-trace/1']
    assert not any(r.get('status')=='failed' for r in report['diagnostics']),report['diagnostics']
    assert not any(r.get('failure') for r in report['diagnostics']),report['diagnostics']
    rows=trace();report['trace']=rows
    assert not any(r['stage']=='trace-truncated' for r in rows)
    presents=[r for r in rows if r['stage']=='present-submitted'];assert len(presents)>=720
    report['presentGapsMs']=[(b['atMicros']-a['atMicros'])/1000 for a,b in zip(presents[120:719],presents[121:720])]
    outputs=[json.loads(line) for line in (root/'stdout.txt').read_text(encoding='utf-8').splitlines() if line.startswith('{')]
    smoke=next(r for r in outputs if r.get('kind')=='ai-game-player/window-smoke')
    report['player']=smoke
    assert smoke['framesPresented']==720
    assert smoke['staticMeshResources']['residentMeshes']==4
    assert smoke['staticMeshResources']['residentStandaloneTextures']==8
    assert smoke['staticMeshResources']['work']['read_attempts']==4
    assert smoke['staticMeshResources']['textureWork']['read_attempts']==8
    measured=smoke['frameTimings'][120:720];assert len(measured)==600
    gpu=smoke['gpuFrameTimings'];assert gpu['status']=='MEASURED',gpu
    assert gpu['readback']=='AFTER_WINDOW_LOOP'
    assert len(gpu['samples'])==720
    gpu_measured=gpu['samples'][120:720];assert len(gpu_measured)==600
    assert [r['frame'] for r in gpu_measured]==list(range(121,721))
    gpu_timings=sorted(r['renderPassMs'] for r in gpu_measured)
    assert all(0<=r['renderPassMs'] for r in gpu_measured)
    report['gpuTimestampMs']={'scope':gpu['scope'],'p95Ms':gpu_timings[569],'samples':600}
    timings=sorted(r['hostRenderMs'] for r in measured);report['frameHandlerP95Ms']=timings[569]
    gaps=sorted(report['presentGapsMs']);report['presentGapP95Ms']=gaps[int(len(gaps)*.95)-1]
    assert report['frameHandlerP95Ms']<=16.7,report['frameHandlerP95Ms']
    assert report['hotMemory']['peakRssBytes']<=1024*1024*1024
    assert report['hotMemory']['rssBytes']-report['warmMemory']['rssBytes']<=16*1024*1024
    # Input has its own ordinary, unbounded run. Waiting for desktop visibility
    # must not make the 720-frame profiler close before 120 observations finish.
    # Both runs use the same package, device policy and normal scheduling path.
    frame_root=root
    root=frame_root/'input';root.mkdir()
    with (root/'stdout.txt').open('w',encoding='utf-8') as stdout,(root/'stderr.txt').open('w',encoding='utf-8') as stderr:
        child=subprocess.Popen([binary,'--package',package,'--native-window-input-trace'],stdout=stdout,stderr=stderr,cwd=root)
        hwnd=wait(window);wait(lambda:color(hwnd,False))
        wait(lambda:sum(r['stage']=='present-submitted' for r in trace())>=120)
        for _ in range(60):
            for down in [True,False]:
                start=time.perf_counter();injected=time.time_ns();scan=user.MapVirtualKeyW(0x44,0)
                assert user.PostMessageW(hwnd,0x100 if down else 0x101,0x44,1|scan<<16|(0 if down else 3<<30))
                wait(lambda:color(hwnd,down),2)
                report['samples'].append({'sequence':len(report['samples'])+1,'pressed':down,'injectedUnixNs':str(injected),'postedToPixelMs':(time.perf_counter()-start)*1000})
        closing=time.perf_counter();assert user.PostMessageW(hwnd,0x10,0,0)
        child.wait(timeout=2);report['closeMs']=(time.perf_counter()-closing)*1000
        assert child.returncode==0;assert report['closeMs']<=2000
    report['inputTrace']=trace()
    received=[r for r in report['inputTrace'] if r['stage']=='key-received' and 'KeyD' in r['details'].get('physicalKey','')]
    for sample,key in zip(report['samples'],received):
        sample['postedToKeyReceivedMs']=(int(key['clockBridge']['unixAfterNs'])-int(sample['injectedUnixNs']))/1e6
        presented=next(r for r in report['inputTrace'] if r['stage']=='present-submitted' and r['details']['appliedInputs']>=sample['sequence'])
        sample['postedToPresentSubmissionMs']=(int(presented['clockBridge']['unixAfterNs'])-int(sample['injectedUnixNs']))/1e6
    report['pixelObserverCostsMs']=pixel_costs
    report['pixelObserverP95Ms']=sorted(pixel_costs)[int(len(pixel_costs)*.95)-1]
    assert not any(r['stage']=='trace-truncated' for r in report['inputTrace'])
    assert any(r['stage']=='window-loop-ended' and r['details'].get('failure') is None for r in report['inputTrace'])
    root=frame_root
    inputs=sorted(r['postedToPixelMs'] for r in report['samples']);assert len(inputs)==120;report['inputP95Ms']=inputs[113]
    assert report['inputP95Ms']<=100,report['inputP95Ms']
    report['status']='PASS'
except Exception as error:
    report['failures'].append(repr(error))
finally:
    if child and child.poll() is None:child.kill();child.wait(timeout=3)
    if root.name=='input':root=root.parent
    (root/'result.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps({k:v for k,v in report.items() if k not in ['trace','inputTrace','samples','player','presentGapsMs','pixelObserverCostsMs']}))
sys.exit(0 if report['status']=='PASS' else 1)
