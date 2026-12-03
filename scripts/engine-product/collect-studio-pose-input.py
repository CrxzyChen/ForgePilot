"""Reuse the native pose observer on the identified ordinary Studio child."""
import json
from pathlib import Path
import sys

prepared_arg,pid_arg,birth_arg,destination_arg,warmup_arg=sys.argv[1:6]
assert int(warmup_arg)>=720
native_method=Path(__file__).with_name('collect-native-pose-input.py')
native_source=native_method.read_text(encoding='utf-8')
assert native_source.count('\ntry:\n    with ')==1
prefix=native_source.split('\ntry:\n    with ')[0]
allocation="out=Path(tempfile.mkdtemp(prefix='pose-input-',dir=prepared_path.parent))"
assert prefix.count(allocation)==1
prefix=prefix.replace(allocation,'out=Path(destination_arg).resolve();out.mkdir(parents=True,exist_ok=True)')
sys.argv=[sys.argv[0],prepared_arg]
exec(compile(prefix,str(native_method),'exec'))
assert root.is_relative_to(base/'artifacts/engine-product/N08')
(root/'native-collector-source.py').write_text(native_source,encoding='utf-8')
report['methodHashes'][str(native_method)]=sha(native_method)
report['methodHashes'][str(base/'docs/development/contracts/N08-STUDIO-POSE-INPUT.json')]=sha(base/'docs/development/contracts/N08-STUDIO-POSE-INPUT.json')
report.update(scope='ORDINARY_STUDIO_IK_GEOMETRY_POSTED_COMPOSED_INPUT',actualSourceTicks=int(warmup_arg),controllerConstruction='NOT_COLLECTED')
kernel.OpenProcess.argtypes=[wintypes.DWORD,wintypes.BOOL,wintypes.DWORD];kernel.OpenProcess.restype=wintypes.HANDLE
kernel.GetExitCodeProcess.argtypes=[wintypes.HANDLE,ctypes.POINTER(wintypes.DWORD)]
kernel.WaitForSingleObject.argtypes=[wintypes.HANDLE,wintypes.DWORD]
kernel.CloseHandle.argtypes=[wintypes.HANDLE]
user.IsWindowVisible.argtypes=[wintypes.HWND]

class OwnedChild:
    def __init__(self,pid):
        self.pid=pid;self._handle=kernel.OpenProcess(0x1000|0x100000,False,pid);assert self._handle
    def poll(self):
        code=wintypes.DWORD();assert kernel.GetExitCodeProcess(self._handle,ctypes.byref(code))
        return None if code.value==259 else code.value
    @property
    def returncode(self):return self.poll()
    def wait(self,timeout):
        assert kernel.WaitForSingleObject(self._handle,int(timeout*1000))==0,'Owned Player failed to retire'
        return self.poll()

try:
    child=OwnedChild(int(pid_arg));hwnd=wait(window,10);owned(hwnd)
    birth=int(report['birthFiletime100ns'])/10000000-11644473600
    assert abs(birth-float(birth_arg))<.00001,'Owned process birth mismatch'
    assert user.IsWindowVisible(hwnd)
    report['pid']=child.pid;report['hwnd']=int(hwnd)
    assert user.SetWindowPos(hwnd,wintypes.HWND(-1),0,0,0,0,0x01|0x02|0x10)
    bind_posted_input_focus()
    open_observer()
    first='        for value in [0,1]:held(value)\n'
    last="    data=json.loads((root/'stdout.txt').read_text(encoding='utf-8'))"
    assert native_source.count(first)==native_source.count(last)==1
    sample_body=native_source.split(first)[1].split(last)[0]
    sample_body=first+sample_body
    assert all(not line.strip() or line.startswith('        ') for line in sample_body.splitlines())
    sample_body='\n'.join(line[8:] for line in sample_body.splitlines())
    (root/'shared-sampling-loop.py').write_text(sample_body,encoding='utf-8')
    exec(compile(sample_body,str(native_method)+':shared-sampling-loop','exec'))
    values=sorted(s['elapsedMs'] for s in report['samples']);assert len(values)==120
    report.update(status='MEASURED',inputP95Ms=values[113],inputMaxMs=values[-1],observerCostsMs=observer_costs,
                  qualification='PASS_IK_POSE_INPUT' if values[113]<=100 else 'FAIL_IK_POSE_INPUT')
except Exception as error:report['failures'].append(str(error))
finally:
    if previous_bitmap:gdi.SelectObject(memory_dc,previous_bitmap)
    if bitmap:gdi.DeleteObject(bitmap)
    if memory_dc:gdi.DeleteDC(memory_dc)
    if screen_dc:user.ReleaseDC(None,screen_dc)
    if child:
        if child.poll() is None:
            try:owned(hwnd);assert user.PostMessageW(hwnd,0x10,0,0);child.wait(timeout=5)
            except Exception as error:report['closeError']=str(error)
        kernel.CloseHandle(child._handle)
    for path,expected in prepared['hashes'].items():assert sha(path)==expected,path
    (root/'result.json').write_text(json.dumps(report,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(out=str(root),status=report['status'],qualification=report['qualification'],inputP95Ms=report.get('inputP95Ms'),failures=report['failures'])))
sys.exit(0 if report['qualification']=='PASS_IK_POSE_INPUT' else 1)
