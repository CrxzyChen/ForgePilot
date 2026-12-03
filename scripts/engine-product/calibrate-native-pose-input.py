"""Actual composed geometry after posted IK input; calibration, not latency acceptance."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile
from PIL import ImageGrab

prepared_path=Path(sys.argv[1]).resolve()
prepared=json.loads(prepared_path.read_text(encoding='utf-8'))
assert prepared['identity']=='native-pose-input-companion/1'
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
for path,expected in prepared['hashes'].items():assert sha(path)==expected,path
out=Path(tempfile.mkdtemp(prefix='calibration-',dir=prepared_path.parent))
method=Path(__file__).resolve().parents[1]/'engine/check-controller-input-pixel-window.py'
source=method.read_text(encoding='utf-8');assert source.count('\ntry:\n    with ')==1
sys.argv=[sys.argv[0],prepared['binary'],prepared['package'],str(out),prepared['configuration']]
exec(compile(source.split('\ntry:\n    with ')[0],str(method),'exec'))
user.GetDpiForWindow.argtypes=[wintypes.HWND];user.GetDpiForWindow.restype=wintypes.UINT
report.update(scope='POSE_GEOMETRY_VISUAL_CALIBRATION_NOT_LATENCY',images=[],prepared=str(prepared_path),preparedSha256=sha(prepared_path))

def source_ready():
    # A quarantined failed world can keep its window open. Fail on its real
    # diagnostic rather than reporting only the eventual warmup timeout.
    with (root/'stderr.txt').open('rb') as stream:
        stream.seek(0,2);stream.seek(max(0,stream.tell()-16384))
        tail=stream.read().decode('utf-8',errors='replace')
    for line in tail.splitlines():
        try:row=json.loads(line)
        except json.JSONDecodeError:continue
        if row.get('kind')=='native-failure/1':raise AssertionError(json.dumps(row))
    return any(r.get('stage')=='present-submitted' and r.get('tick',0)>=720 for r in trace())

def capture(value,index):
    owned(hwnd);rect=wintypes.RECT();assert user.GetClientRect(hwnd,ctypes.byref(rect))
    assert (rect.right,rect.bottom)==(1280,720) and user.GetDpiForWindow(hwnd)==96
    origin=wintypes.POINT(0,0);assert user.ClientToScreen(hwnd,ctypes.byref(origin))
    for x in [1,640,1278]:
        for y in [1,360,718]:
            covering=user.WindowFromPoint(wintypes.POINT(origin.x+x,origin.y+y));pid=wintypes.DWORD()
            assert covering;user.GetWindowThreadProcessId(covering,ctypes.byref(pid));assert pid.value==child.pid,'Owned screenshot occluded'
    path=root/f'pose-{value}-{index}.png'
    ImageGrab.grab(bbox=(origin.x,origin.y,origin.x+1280,origin.y+720),all_screens=True).save(path)
    owned(hwnd);report['images'].append(dict(value=value,index=index,path=str(path),sha256=sha(path)))

try:
    with (root/'stdout.txt').open('w',encoding='utf-8') as so,(root/'stderr.txt').open('w',encoding='utf-8') as se:
        child=subprocess.Popen([binary,'--package',package,'--native-window-input-trace'],stdout=so,stderr=se,cwd=root)
        report['pid']=child.pid;hwnd=wait(window,10);owned(hwnd)
        assert user.SetWindowPos(hwnd,wintypes.HWND(-1),0,0,0,0,0x01|0x02|0x10)
        wait(source_ready,90)
        for value in [0,1,0,1]:
            post_key(value);time.sleep(.25)
            for index in range(3):capture(value,len(report['images']));time.sleep(.2)
        owned(hwnd);assert user.PostMessageW(hwnd,0x10,0,0);child.wait(timeout=5);assert child.returncode==0
    data=json.loads((root/'stdout.txt').read_text(encoding='utf-8'))
    assert data['kind']=='ai-game-player/native-close-probe' and data['ok']
    assert data['close']['status']=='completed' and data['close']['tick']>=720
    construction=data['controllerWindowConstruction'];assert construction['residentOutputsAfterClose']==0
    assert construction['presentation']['cadence']['lastFrameActors']==32 and construction['presentation']['outputs']==128
    report['construction']=construction;report['actualSourceTicks']=data['close']['tick'];report['status']='CAPTURED_NOT_QUALIFIED'
except Exception as error:report['failures'].append(str(error))
finally:
    if child and child.poll() is None:report['forced']=True;child.kill();child.wait(timeout=5)
    for path,expected in prepared['hashes'].items():assert sha(path)==expected,path
    (root/'result.json').write_text(json.dumps(report,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(out=str(root),status=report['status'],failures=report['failures'])))
sys.exit(0 if report['status']=='CAPTURED_NOT_QUALIFIED' else 1)
