"""Post messages only to the isolated Player PID; no physical input/latency claim."""
import ctypes
from ctypes import wintypes
import json
import time
DPI_READY = False

def activate_restored_ui(child, stderr):
    global DPI_READY
    user = ctypes.WinDLL('user32', use_last_error=True)
    user.SetProcessDpiAwarenessContext.argtypes = [ctypes.c_void_p]
    if not DPI_READY:
        assert user.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))
        DPI_READY = True
    callback = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
    user.EnumWindows.argtypes = [callback, wintypes.LPARAM]
    user.GetWindowThreadProcessId.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.DWORD)]
    user.GetWindowTextW.argtypes = [wintypes.HWND, ctypes.c_wchar_p, ctypes.c_int]
    user.PostMessageW.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]
    user.GetDpiForWindow.argtypes = [wintypes.HWND]
    def observations():
        rows = []
        for line in stderr.read_text(encoding='utf-8').splitlines():
            try:
                row = json.loads(line)
                if row.get('kind') == 'native-debug-observation/1': rows.append(row)
            except json.JSONDecodeError:
                pass
        return rows
    def wait(predicate):
        deadline = time.monotonic() + 15
        while time.monotonic() < deadline:
            assert child.poll() is None, 'Player exited before input verification'
            result = predicate()
            if result: return result
            time.sleep(.01)
        raise AssertionError('Player observation timeout')
    loaded = wait(lambda: next((r for r in observations() if any(p['status'] == 'loaded' for p in r['persistence'])), None))
    def window():
        handles = []
        @callback
        def visit(handle, _):
            pid = wintypes.DWORD()
            user.GetWindowThreadProcessId(handle, ctypes.byref(pid))
            title = ctypes.create_unicode_buffer(256)
            user.GetWindowTextW(handle, title, len(title))
            if pid.value == child.pid and title.value.startswith('R10 UI window'): handles.append(handle)
            return True
        user.EnumWindows(visit, 0)
        return handles[0] if handles else None
    hwnd = wait(window)
    def key(vk):
        scan = user.MapVirtualKeyW(vk, 0)
        assert user.PostMessageW(hwnd, 0x100, vk, 1 | (scan << 16))
        assert user.PostMessageW(hwnd, 0x101, vk, 1 | (scan << 16) | (3 << 30))
    key(0x75)
    paused = wait(lambda: next((r for r in reversed(observations()) if r['reason'] == 'control' and r['paused']), None))
    assert paused['presentation']['payload']['activeSceneId'] == 'fixture:second'
    key(0x09)
    key(0x0D)
    dpi = user.GetDpiForWindow(hwnd)
    scale = dpi / 96
    position = round(180 * scale) | (round(210 * scale) << 16)
    assert user.PostMessageW(hwnd, 0x200, 0, position)
    assert user.PostMessageW(hwnd, 0x201, 1, position)
    assert user.PostMessageW(hwnd, 0x202, 0, position)
    # Entry scene's old physical action must not enter the new scene's input stream.
    key(0x57)
    key(0x75)
    return {'scope': 'posted Win32 keyboard and pointer messages', 'loadedTick': loaded['tick'],
            'pausedTick': paused['tick'], 'osWindowDpi': dpi, 'pid': child.pid}
