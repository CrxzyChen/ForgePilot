"""Original latency journey; move only the owned window to actual192DPI."""
from pathlib import Path
source = Path('scripts/engine/measure-r16-player-input-latency.py').read_text(encoding='utf8')
definitions, body = source.split('\ntry:\n', 1)
exec(compile(definitions, 'scripts/engine/measure-r16-player-input-latency.py', 'exec'))
user, wintypes, kernel = u, w, k
user.GetWindowRect.argtypes = [w.HWND, ctypes.POINTER(w.RECT)]
monitor_source = Path('scripts/engine/check-r16-mixed-player-dpi150-input-window.py').read_text(encoding='utf8')
monitor_definitions = 'class MonitorInfo' + monitor_source.split('class MonitorInfo', 1)[1].split('matches = ', 1)[0]
exec(compile(monitor_definitions, 'scripts/engine/check-r16-mixed-player-dpi150-input-window.py', 'exec'))
matches = [m for m in monitors if m['effectiveDpiHR'] == 0 and m['effectiveDpi'] == [192, 192]]
assert len(matches) == 1, json.dumps(monitors)
selected = matches[0]
left, top, right, bottom = selected['workPhysical']
assert right-left >= 1440 and bottom-top >= 1320, 'Owned UI panel must fit'
report['monitorSelection'] = {'readOnlyDisplayConfiguration': True, 'inventory': monitors, 'selected': selected, 'wholeDecoratedWindowFit': False, 'panelVisibilityVerifiedByOriginalCapture': True}
report['scope'] = 'Actual192DPI Release posted input to verified composed RGB upper bounds; original20actions and100msbudget. Owned panel visible; whole decorated window fit not claimed. No physical input-to-photon or full R16 qualification.'
original_wait = wait

def wait(predicate, timeout=8):
    result = original_wait(predicate, timeout)
    if predicate is window:
        pid = wintypes.DWORD()
        user.GetWindowThreadProcessId(result, ctypes.byref(pid))
        assert child.poll() is None and pid.value == child.pid
        assert kernel.GetProcessId(child._handle) == child.pid
        assert user.SetWindowPos(result, wintypes.HWND(-1), left+8, top, 0, 0, 0x01 | 0x10)
        original_wait(lambda: user.GetDpiForWindow(result) == 192, 8)
        rect, outer = wintypes.RECT(), wintypes.RECT()
        assert user.GetClientRect(result, ctypes.byref(rect))
        assert user.GetWindowRect(result, ctypes.byref(outer))
        if [rect.right, rect.bottom] != [2560, 1440]:
            width = 2560 + outer.right-outer.left-rect.right
            height = 1440 + outer.bottom-outer.top-rect.bottom
            assert user.SetWindowPos(result, wintypes.HWND(-1), left+8, top, width, height, 0x10)
        def ready():
            assert user.GetClientRect(result, ctypes.byref(rect))
            return user.GetDpiForWindow(result) == 192 and [rect.right, rect.bottom] == [2560, 1440]
        original_wait(ready, 8)
        assert user.GetWindowRect(result, ctypes.byref(outer))
        report['monitorSelection']['initialOuterPhysical'] = [outer.left, outer.top, outer.right, outer.bottom]
        report['monitorSelection']['verifiedWindowDpi'] = user.GetDpiForWindow(result)
        origin = wintypes.POINT(0, 0)
        assert user.ClientToScreen(result, ctypes.byref(origin))
        panel = [origin.x+80, origin.y+80, origin.x+1360, origin.y+1240]
        assert left <= panel[0] < panel[2] <= right and top <= panel[1] < panel[3] <= bottom
        report['monitorSelection']['initialClientOriginPhysical'] = [origin.x, origin.y]
        report['monitorSelection']['initialPanelPhysical'] = panel
    return result

exec(compile('try:\n' + body, 'scripts/engine/measure-r16-player-input-latency.py', 'exec'))
