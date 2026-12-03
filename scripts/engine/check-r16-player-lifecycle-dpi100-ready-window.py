"""Original96DPI lifecycle after observable initial client-size readiness."""
from pathlib import Path

original = Path(__file__).with_name('check-r16-player-lifecycle-window.py')
prefix, body = original.read_text(encoding='utf8').split('\ntry:\n', 1)
exec(compile(prefix, str(original), 'exec'))
inventory_path = Path(__file__).with_name('check-r16-mixed-player-dpi150-input-window.py')
inventory_source = inventory_path.read_text(encoding='utf8')
inventory_code = 'class MonitorInfo' + inventory_source.split('class MonitorInfo', 1)[1].split('matches = ', 1)[0]
exec(compile(inventory_code, str(inventory_path), 'exec'))
assert callable(inventory), 'Original audio inventory helper must remain callable'
matches = [m for m in monitors if m['effectiveDpiHR'] == 0 and m['effectiveDpi'] == [96, 96]]
assert len(matches) == 1, json.dumps(monitors)
selected = matches[0]
left, top, right, bottom = selected['workPhysical']
assert right - left >= 1344 and bottom - top >= 800
report['monitorSelection'] = {'readOnlyDisplayConfiguration': True, 'inventory': monitors, 'selected': selected}
report['initialGeometryObservations'] = []
original_wait = wait


def wait(predicate, timeout=8):
    result = original_wait(predicate, timeout)
    if predicate is window:
        pid = wintypes.DWORD()
        user.GetWindowThreadProcessId(result, ctypes.byref(pid))
        assert child.poll() is None and pid.value == child.pid
        assert kernel.GetProcessId(child._handle) == child.pid

        def geometry(phase):
            user.GetWindowThreadProcessId(result, ctypes.byref(pid))
            assert child.poll() is None and pid.value == child.pid
            client = wintypes.RECT()
            assert user.GetClientRect(result, ctypes.byref(client))
            value = {'phase': phase, 'dpi': user.GetDpiForWindow(result),
                     'clientPhysical': [client.right, client.bottom]}
            previous = report['initialGeometryObservations'][-1:]
            if not previous or previous[0] != value:
                report['initialGeometryObservations'].append(value)
            return value

        report['monitorSelection']['initialWindowDpi'] = geometry('discovered')['dpi']
        assert user.SetWindowPos(result, wintypes.HWND(-1), left+16, top+16, 0, 0, 0x01 | 0x10)

        def ready():
            value = geometry('waiting')
            return value['dpi'] == 96 and value['clientPhysical'] == [1280, 720]

        original_wait(ready, 8)
        rect = wintypes.RECT()
        assert user.GetWindowRect(result, ctypes.byref(rect))
        assert left <= rect.left < rect.right <= right and top <= rect.top < rect.bottom <= bottom
        report['monitorSelection']['initialOuterPhysical'] = [rect.left, rect.top, rect.right, rect.bottom]
        report['monitorSelection']['verifiedWindowDpi'] = user.GetDpiForWindow(result)
    return result


before = 'assert user.SetWindowPos(hwnd, wintypes.HWND(-1), 16, 16, 0, 0, 0x01 | 0x10)'
after = 'assert user.SetWindowPos(hwnd, wintypes.HWND(-1), 0, 0, 0, 0, 0x01 | 0x02 | 0x10)'
assert body.count(before) == 1
body = body.replace(before, after)
report['geometrySpecialization'] = {before: after}
report['scope'] = 'Original30cycle96DPI lifecycle with initial client-size readiness; no requested size change, OS settings change, forcedGC, or lifecycle budget relaxation. FixedDPI only.'
exec(compile('try:\n' + body, str(original), 'exec'))
