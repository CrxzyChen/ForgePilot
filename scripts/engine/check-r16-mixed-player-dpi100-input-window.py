"""Place only the newly owned test window on an already96DPI attached monitor."""
from pathlib import Path
source = Path('scripts/engine/check-r16-mixed-player-input-window.py').read_text(encoding='utf8')
definitions, body = source.split('\ntry:\n', 1)
exec(compile(definitions, 'scripts/engine/check-r16-mixed-player-input-window.py', 'exec'))

class MonitorInfo(ctypes.Structure):
    _fields_ = [('cbSize', wintypes.DWORD), ('monitor', wintypes.RECT), ('work', wintypes.RECT),
                ('flags', wintypes.DWORD), ('device', wintypes.WCHAR * 32)]

user.GetMonitorInfoW.argtypes = [wintypes.HANDLE, ctypes.POINTER(MonitorInfo)]
shcore = ctypes.WinDLL('shcore')
shcore.GetDpiForMonitor.argtypes = [wintypes.HANDLE, ctypes.c_int, ctypes.POINTER(wintypes.UINT), ctypes.POINTER(wintypes.UINT)]
monitor_callback = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HANDLE, wintypes.HDC, ctypes.POINTER(wintypes.RECT), wintypes.LPARAM)
user.EnumDisplayMonitors.argtypes = [wintypes.HDC, ctypes.POINTER(wintypes.RECT), monitor_callback, wintypes.LPARAM]
monitors = []

@monitor_callback
def visit_monitor(handle, dc, rect, data):
    info = MonitorInfo()
    info.cbSize = ctypes.sizeof(info)
    if not user.GetMonitorInfoW(handle, ctypes.byref(info)): return False
    x, y = wintypes.UINT(), wintypes.UINT()
    hr = shcore.GetDpiForMonitor(handle, 0, ctypes.byref(x), ctypes.byref(y))
    monitors.append({'device': info.device, 'primary': bool(info.flags & 1),
                     'monitorPhysical': [info.monitor.left, info.monitor.top, info.monitor.right, info.monitor.bottom],
                     'workPhysical': [info.work.left, info.work.top, info.work.right, info.work.bottom],
                     'effectiveDpiHR': hr, 'effectiveDpi': [x.value, y.value]})
    return True

assert user.EnumDisplayMonitors(None, None, visit_monitor, 0)
matches = [m for m in monitors if m['effectiveDpiHR'] == 0 and m['effectiveDpi'] == [96,96]]
assert len(matches) == 1, json.dumps(monitors)
selected = matches[0]
left, top, right, bottom = selected['workPhysical']
assert right-left >= 1344 and bottom-top >= 800
report['monitorSelection'] = {'readOnlyDisplayConfiguration': True, 'inventory': monitors, 'selected': selected}
report['scope'] = 'Current Release mixed UI200/audio32 unchanged complete posted input journey on actual attached96DPI monitor; no system setting change, no200%DPI/performance/physical input acceptance'
original_wait = wait

def wait(predicate, timeout=8):
    result = original_wait(predicate, timeout)
    if predicate is window:
        # Discovery has proved this is our Player window. Verify again before moving it.
        pid = wintypes.DWORD()
        user.GetWindowThreadProcessId(result, ctypes.byref(pid))
        assert child.poll() is None and pid.value == child.pid
        assert kernel.GetProcessId(child._handle) == child.pid
        assert user.SetWindowPos(result, wintypes.HWND(-1), left+16, top+16, 0, 0, 0x01 | 0x10)
        def ready():
            rect = wintypes.RECT()
            assert user.GetClientRect(result, ctypes.byref(rect))
            return user.GetDpiForWindow(result) == 96 and [rect.right,rect.bottom] == [1280,720]
        original_wait(ready, 8)
        rect = wintypes.RECT()
        assert user.GetWindowRect(result, ctypes.byref(rect))
        assert left <= rect.left < rect.right <= right and top <= rect.top < rect.bottom <= bottom
        report['monitorSelection']['initialOuterPhysical'] = [rect.left,rect.top,rect.right,rect.bottom]
        report['monitorSelection']['verifiedWindowDpi'] = user.GetDpiForWindow(result)
        # Posted-message focus fixture: winit requires active AND focused before
        # KILLFOCUS can emit Focused(false). No global foreground API is used.
        setup = [{'message': 0x86, 'wparam': 1, 'lparam': 0},
                 {'message': 0x7, 'wparam': 0, 'lparam': 0}]
        for event in setup:
            assert user.PostMessageW(result, event['message'], event['wparam'], event['lparam'])
        report['syntheticInitialFocusSetup'] = setup
    return result

# The complete original journey, including all failure/cleanup paths, stays byte-exact.
exec(compile('try:\n' + body, 'scripts/engine/check-r16-mixed-player-input-window.py', 'exec'))
