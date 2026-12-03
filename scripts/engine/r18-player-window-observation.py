"""Place/read/capture one PID+birth-bound Player window; never change displays."""
import ctypes
from ctypes import wintypes as w
import json
from pathlib import Path
import struct
import sys
import time
import zlib
import psutil

pid, birth, mode = int(sys.argv[1]), float(sys.argv[2]), sys.argv[3]
expected_title = sys.argv[sys.argv.index('--title')+1]
assert expected_title
user, gdi = ctypes.WinDLL('user32', use_last_error=True), ctypes.WinDLL('gdi32', use_last_error=True)
user.SetProcessDpiAwarenessContext.argtypes = [w.HANDLE]
user.SetProcessDpiAwarenessContext(w.HANDLE(-4))
callback = ctypes.WINFUNCTYPE(w.BOOL, w.HWND, w.LPARAM)
user.EnumWindows.argtypes = [callback, w.LPARAM]
user.GetWindowThreadProcessId.argtypes = [w.HWND, ctypes.POINTER(w.DWORD)]
user.IsWindowVisible.argtypes = [w.HWND]
user.IsIconic.argtypes = [w.HWND]
user.GetWindowTextW.argtypes = [w.HWND, w.LPWSTR, ctypes.c_int]
user.GetClassNameW.argtypes = [w.HWND, w.LPWSTR, ctypes.c_int]
user.GetClientRect.argtypes = [w.HWND, ctypes.POINTER(w.RECT)]
user.GetWindowRect.argtypes = [w.HWND, ctypes.POINTER(w.RECT)]
user.GetDpiForWindow.argtypes = [w.HWND]
user.ClientToScreen.argtypes = [w.HWND, ctypes.POINTER(w.POINT)]
user.SetWindowPos.argtypes = [w.HWND, w.HWND, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, w.UINT]
user.WindowFromPoint.argtypes = [w.POINT]
user.WindowFromPoint.restype = w.HWND


def owned():
    process = psutil.Process(pid)
    assert process.create_time() == birth and process.is_running(), 'Owned process identity changed'


owned()
matches = []
owned_windows = []


@callback
def visit(handle, _):
    owner = w.DWORD()
    user.GetWindowThreadProcessId(handle, ctypes.byref(owner))
    if owner.value == pid:
        visible = bool(user.IsWindowVisible(handle))
        title, name = ctypes.create_unicode_buffer(1024), ctypes.create_unicode_buffer(256)
        user.GetWindowTextW(handle, title, 1024); user.GetClassNameW(handle, name, 256)
        owned_windows.append(dict(hwnd=handle, visible=visible, iconic=bool(user.IsIconic(handle)), title=title.value, windowClass=name.value))
        if visible and title.value == expected_title:
            matches.append(handle)
    return True


discovery_started = time.monotonic()
discovery_counts = []
while True:
    matches.clear()
    owned_windows.clear()
    owned()
    assert user.EnumWindows(visit, 0)
    discovery_counts.append(len(matches))
    if matches or mode != 'place' or time.monotonic()-discovery_started >= 10:
        break
    time.sleep(0.05)
assert len(matches) == 1, json.dumps(dict(error='Expected exactly one visible owned Player window', counts=discovery_counts, ownedWindows=owned_windows))
hwnd = matches[0]
assert not user.IsIconic(hwnd)

if mode == 'place':
    class MonitorInfo(ctypes.Structure):
        _fields_ = [('cbSize', w.DWORD), ('monitor', w.RECT), ('work', w.RECT), ('flags', w.DWORD), ('device', w.WCHAR * 32)]
    monitors = []
    mc = ctypes.WINFUNCTYPE(w.BOOL, w.HANDLE, w.HDC, ctypes.POINTER(w.RECT), w.LPARAM)
    user.EnumDisplayMonitors.argtypes = [w.HDC, ctypes.POINTER(w.RECT), mc, w.LPARAM]
    user.GetMonitorInfoW.argtypes = [w.HANDLE, ctypes.POINTER(MonitorInfo)]
    shcore = ctypes.WinDLL('shcore')
    shcore.GetDpiForMonitor.argtypes = [w.HANDLE, ctypes.c_int, ctypes.POINTER(w.UINT), ctypes.POINTER(w.UINT)]

    @mc
    def monitor(handle, _dc, _rect, _data):
        info = MonitorInfo(); info.cbSize = ctypes.sizeof(info)
        assert user.GetMonitorInfoW(handle, ctypes.byref(info))
        x, y = w.UINT(), w.UINT()
        hr = shcore.GetDpiForMonitor(handle, 0, ctypes.byref(x), ctypes.byref(y))
        if hr == 0 and x.value == y.value == 96 and info.work.right-info.work.left >= 1320 and info.work.bottom-info.work.top >= 780:
            monitors.append((info.work.left, info.work.top))
        return True

    assert user.EnumDisplayMonitors(None, None, monitor, 0)
    assert monitors, 'Actual 96DPI display unavailable'
    left, top = monitors[0]
    assert user.SetWindowPos(hwnd, None, left+10, top+10, 0, 0, 0x01 | 0x04 | 0x10)
    deadline = time.monotonic()+5
    while user.GetDpiForWindow(hwnd) != 96 and time.monotonic() < deadline:
        time.sleep(0.05)
    assert user.GetDpiForWindow(hwnd) == 96

if mode in ['place', 'resize']:
    width, height = map(int, sys.argv[4:6])
    assert (width, height) in [(1280, 720), (1281, 721)]
    client, outer = w.RECT(), w.RECT()
    assert user.GetClientRect(hwnd, ctypes.byref(client)) and user.GetWindowRect(hwnd, ctypes.byref(outer))
    assert user.SetWindowPos(hwnd, None, 0, 0, width+outer.right-outer.left-client.right, height+outer.bottom-outer.top-client.bottom, 0x02 | 0x04 | 0x10)
    time.sleep(0.2)
elif mode not in ['read', 'capture']:
    raise AssertionError('Unknown window observation mode')

client, origin = w.RECT(), w.POINT()
assert user.GetClientRect(hwnd, ctypes.byref(client)) and user.ClientToScreen(hwnd, ctypes.byref(origin))
result = dict(pid=pid, birth=birth, hwnd=hwnd, width=client.right, height=client.bottom, dpi=user.GetDpiForWindow(hwnd), visible=True)
result['selectedTitle'] = expected_title
result['ownedVisibleCandidates'] = [row for row in owned_windows if row['visible']]
if mode == 'place':
    result['discovery'] = dict(waitMs=(time.monotonic()-discovery_started)*1000, counts=discovery_counts)
if mode == 'capture':
    # Same composed-pixel capture method as the accepted owned R16 window helper.
    # Refuse occluded capture instead of reading arbitrary desktop contents.
    width, height = client.right, client.bottom
    for x in [0, width//2, width-1]:
        for y in [0, height//2, height-1]:
            owner = w.DWORD()
            user.GetWindowThreadProcessId(user.WindowFromPoint(w.POINT(origin.x+x, origin.y+y)), ctypes.byref(owner))
            assert owner.value == pid, 'Owned capture rectangle occluded'
    user.GetDC.argtypes = [w.HWND]; user.GetDC.restype = w.HDC
    user.ReleaseDC.argtypes = [w.HWND, w.HDC]
    gdi.CreateCompatibleDC.argtypes = [w.HDC]; gdi.CreateCompatibleDC.restype = w.HDC
    gdi.CreateCompatibleBitmap.argtypes = [w.HDC, ctypes.c_int, ctypes.c_int]; gdi.CreateCompatibleBitmap.restype = w.HBITMAP
    gdi.SelectObject.argtypes = [w.HDC, w.HANDLE]; gdi.SelectObject.restype = w.HANDLE
    gdi.BitBlt.argtypes = [w.HDC, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, w.HDC, ctypes.c_int, ctypes.c_int, w.DWORD]
    gdi.GetDIBits.argtypes = [w.HDC, w.HBITMAP, w.UINT, w.UINT, ctypes.c_void_p, ctypes.c_void_p, w.UINT]
    gdi.DeleteObject.argtypes = [w.HANDLE]; gdi.DeleteDC.argtypes = [w.HDC]
    dc = user.GetDC(None); memory = gdi.CreateCompatibleDC(dc); bitmap = gdi.CreateCompatibleBitmap(dc, width, height)
    assert dc and memory and bitmap
    previous = gdi.SelectObject(memory, bitmap)
    try:
        assert gdi.BitBlt(memory, 0, 0, width, height, dc, origin.x, origin.y, 0x00cc0020)
        gdi.SelectObject(memory, previous)
        info = ctypes.create_string_buffer(struct.pack('<IiiHHIIiiII', 40, width, -height, 1, 32, 0, width*height*4, 0, 0, 0, 0))
        pixels = ctypes.create_string_buffer(width*height*4)
        assert gdi.GetDIBits(dc, bitmap, 0, height, pixels, info, 0) == height
        rgb = bytearray(width*height*3)
        rgb[0::3], rgb[1::3], rgb[2::3] = pixels.raw[2::4], pixels.raw[1::4], pixels.raw[0::4]
        scan = b''.join(b'\0'+rgb[y*width*3:(y+1)*width*3] for y in range(height))
        def chunk(kind, data):
            return struct.pack('>I', len(data))+kind+data+struct.pack('>I', zlib.crc32(kind+data) & 0xffffffff)
        png = b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR', struct.pack('>IIBBBBB', width, height, 8, 2, 0, 0, 0))+chunk(b'IDAT', zlib.compress(scan))+chunk(b'IEND', b'')
        Path(sys.argv[4]).write_bytes(png)
        result['capture'] = str(Path(sys.argv[4]).resolve())
    finally:
        gdi.SelectObject(memory, previous); gdi.DeleteObject(bitmap); gdi.DeleteDC(memory); user.ReleaseDC(None, dc)
owned()
print(json.dumps(result))
