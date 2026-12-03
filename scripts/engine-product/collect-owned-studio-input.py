"""Observe only the identified child of an ordinary Studio toolbar launch."""
import json
from pathlib import Path
import sys

# Reuse the reviewed process-ownership, posted-key and composed-pixel functions
# verbatim. This is a distinct attached-window method, not the old trace test.
method = Path(__file__).resolve().parents[1] / 'engine/check-controller-input-pixel-window.py'
source = method.read_text(encoding='utf-8')
assert source.count('\ntry:\n    with ') == 1
pid_arg, birth_arg, destination, configuration = sys.argv[1:5]
sys.argv = [sys.argv[0], '', '', destination, configuration]
exec(compile(source.split('\ntry:\n    with ')[0], str(method), 'exec'))

kernel.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
kernel.OpenProcess.restype = wintypes.HANDLE
kernel.GetExitCodeProcess.argtypes = [wintypes.HANDLE, ctypes.POINTER(wintypes.DWORD)]
kernel.WaitForSingleObject.argtypes = [wintypes.HANDLE, wintypes.DWORD]
kernel.CloseHandle.argtypes = [wintypes.HANDLE]
user.IsWindowVisible.argtypes = [wintypes.HWND]
user.GetDpiForWindow.argtypes = [wintypes.HWND]
user.GetDpiForWindow.restype = wintypes.UINT

class OwnedChild:
    def __init__(self, pid):
        self.pid = pid
        self._handle = kernel.OpenProcess(0x1000 | 0x100000, False, pid)
        assert self._handle, 'Cannot retain identified Player handle'

    def poll(self):
        code = wintypes.DWORD()
        assert kernel.GetExitCodeProcess(self._handle, ctypes.byref(code))
        return None if code.value == 259 else code.value

def attached_window():
    matches = []
    @callback
    def visit(handle, _):
        pid = wintypes.DWORD(); user.GetWindowThreadProcessId(handle, ctypes.byref(pid))
        if pid.value == child.pid and user.IsWindowVisible(handle):
            title = ctypes.create_unicode_buffer(512); user.GetWindowTextW(handle, title, 512)
            if title.value == config['title']: matches.append(handle)
        return True
    user.EnumWindows(visit, 0)
    assert len(matches) <= 1, 'Ambiguous owned Player window'
    return matches[0] if matches else None

report.update(scope='ORDINARY_STUDIO_TOOLBAR_POSTED_OWNED_COMPOSED_PIXEL',
              actualPresentations=None, controllerConstruction='NOT_COLLECTED')
try:
    child = OwnedChild(int(pid_arg)); hwnd = wait(attached_window, 10); owned(hwnd)
    # psutil's epoch seconds and the retained Windows handle describe one birth.
    unix_birth = int(report['birthFiletime100ns']) / 10000000 - 11644473600
    assert abs(unix_birth-float(birth_arg)) < .00001, 'Owned process birth mismatch'
    assert user.GetDpiForWindow(hwnd) == 96, 'DPI_REQUIRED_96'
    assert user.SetWindowPos(hwnd, wintypes.HWND(-1), 0, 0, 0, 0, 0x01 | 0x02 | 0x10)
    report['pid'] = child.pid; report['hwnd'] = int(hwnd)
    wait(lambda: color(0), 10)
    for index in range(120):
        value = 1 if index % 2 == 0 else 0
        began = time.perf_counter(); post_key(value)
        observed = wait(lambda: color(value), 2)
        report['samples'].append(dict(index=index, value=value, pixel=observed, elapsedMs=(time.perf_counter()-began)*1000))
    close = time.perf_counter(); owned(hwnd)
    assert user.PostMessageW(hwnd, 0x10, 0, 0)
    assert kernel.WaitForSingleObject(child._handle, 5000) == 0, 'Player failed to retire'
    report['closeMs'] = (time.perf_counter()-close)*1000
    assert child.poll() == 0, 'Player exit failed'
    durations = sorted(s['elapsedMs'] for s in report['samples'])
    report.update(status='PASS', inputP95Ms=durations[113], inputMaxMs=durations[-1], observerCostsMs=observer_costs)
except Exception as error:
    report['failures'].append(str(error))
finally:
    if child:
        if hwnd and child.poll() is None:
            try: post_key(False)
            except Exception: pass
        kernel.CloseHandle(child._handle)
    (root/'result.json').write_text(json.dumps(report,indent=2)+'\n',encoding='utf-8')
print(json.dumps({k:v for k,v in report.items() if k not in ['samples','observerCostsMs']}))
sys.exit(0 if report['status']=='PASS' else 1)
