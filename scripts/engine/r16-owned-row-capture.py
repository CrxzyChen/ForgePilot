"""Bounded desktop RGB capture of one caller-owned HWND; JSON lines, no input."""
import base64
import ctypes
from ctypes import wintypes as w
import hashlib
import json
import struct
import sys
import time
import zlib

u = ctypes.WinDLL('user32', use_last_error=True)
g = ctypes.WinDLL('gdi32', use_last_error=True)
k = ctypes.WinDLL('kernel32', use_last_error=True)
u.SetProcessDpiAwarenessContext.argtypes = [w.HANDLE]
assert u.SetProcessDpiAwarenessContext(w.HANDLE(-4))
u.GetWindowThreadProcessId.argtypes = [w.HWND, ctypes.POINTER(w.DWORD)]
u.GetClientRect.argtypes = [w.HWND, ctypes.POINTER(w.RECT)]
u.ClientToScreen.argtypes = [w.HWND, ctypes.POINTER(w.POINT)]
u.WindowFromPoint.argtypes = [w.POINT]
u.WindowFromPoint.restype = w.HWND
u.GetDC.argtypes = [w.HWND]
u.GetDC.restype = w.HDC
u.ReleaseDC.argtypes = [w.HWND, w.HDC]
g.CreateCompatibleDC.argtypes = [w.HDC]
g.CreateCompatibleDC.restype = w.HDC
g.CreateCompatibleBitmap.argtypes = [w.HDC, ctypes.c_int, ctypes.c_int]
g.CreateCompatibleBitmap.restype = w.HBITMAP
g.SelectObject.argtypes = [w.HDC, w.HANDLE]
g.SelectObject.restype = w.HANDLE
g.BitBlt.argtypes = [w.HDC, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, w.HDC, ctypes.c_int, ctypes.c_int, w.DWORD]
g.GetDIBits.argtypes = [w.HDC, w.HBITMAP, w.UINT, w.UINT, ctypes.c_void_p, ctypes.c_void_p, w.UINT]
g.DeleteObject.argtypes = [w.HANDLE]
g.DeleteDC.argtypes = [w.HDC]
k.OpenProcess.argtypes = [w.DWORD, w.BOOL, w.DWORD]
k.OpenProcess.restype = w.HANDLE
k.GetProcessTimes.argtypes = [w.HANDLE, *([ctypes.POINTER(w.FILETIME)] * 4)]
k.CloseHandle.argtypes = [w.HANDLE]
hwnd, pid, birth = map(int, sys.argv[1:4])
owner = k.OpenProcess(0x1000, False, pid)
assert owner, 'OWNER_PROCESS_UNAVAILABLE'


def owned():
    actual = w.DWORD()
    u.GetWindowThreadProcessId(hwnd, ctypes.byref(actual))
    assert actual.value == pid, 'HWND_OWNER_CHANGED'
    created, ended, kernel, user = (w.FILETIME() for _ in range(4))
    assert k.GetProcessTimes(owner, ctypes.byref(created), ctypes.byref(ended), ctypes.byref(kernel), ctypes.byref(user))
    assert created.dwHighDateTime << 32 | created.dwLowDateTime == birth, 'OWNER_BIRTH_CHANGED'
    assert ended.dwHighDateTime == ended.dwLowDateTime == 0, 'OWNER_EXITED'


def chunk(kind, value):
    return struct.pack('>I', len(value)) + kind + value + struct.pack('>I', zlib.crc32(kind + value) & 0xffffffff)


def capture(request):
    start = time.perf_counter_ns()
    assert set(request) == {'id', 'rect'} and type(request['id']) is int
    rect = request['rect']
    assert set(rect) == {'x', 'y', 'width', 'height'}
    assert all(type(n) is int for n in rect.values())
    x, y, width, height = (rect[n] for n in ['x', 'y', 'width', 'height'])
    assert x >= 0 and y >= 0 and 1 <= width <= 400 and 1 <= height <= 48, 'CAPTURE_LIMIT'
    owned()
    client = w.RECT()
    assert u.GetClientRect(hwnd, ctypes.byref(client))
    assert x + width <= client.right and y + height <= client.bottom, 'CLIENT_CROP_BOUNDS'
    origin = w.POINT(x, y)
    assert u.ClientToScreen(hwnd, ctypes.byref(origin))
    checks = 0
    # Same visibility grid as the existing owned Player RGB observer.
    for dx in sorted(set([0, width - 1, *range(0, width, 16)])):
        for dy in sorted(set([0, height - 1, *range(0, height, 4)])):
            actual = w.DWORD()
            u.GetWindowThreadProcessId(u.WindowFromPoint(w.POINT(origin.x + dx, origin.y + dy)), ctypes.byref(actual))
            assert actual.value == pid, 'OWNED_RGB_REGION_OCCLUDED'
            checks += 1
    screen = u.GetDC(None)
    memory = g.CreateCompatibleDC(screen)
    bitmap = g.CreateCompatibleBitmap(screen, width, height)
    previous = None
    try:
        assert screen and memory and bitmap, 'GDI_ALLOCATION'
        previous = g.SelectObject(memory, bitmap)
        assert previous
        assert g.BitBlt(memory, 0, 0, width, height, screen, origin.x, origin.y, 0x00cc0020)
        assert g.SelectObject(memory, previous)
        info = ctypes.create_string_buffer(struct.pack('<IiiHHIIiiII', 40, width, -height, 1, 32, 0, width * height * 4, 0, 0, 0, 0))
        data = ctypes.create_string_buffer(width * height * 4)
        assert g.GetDIBits(screen, bitmap, 0, height, data, info, 0) == height
        bgra = data.raw
        rgb = bytearray(width * height * 3)
        rgb[0::3], rgb[1::3], rgb[2::3] = bgra[2::4], bgra[1::4], bgra[0::4]
    finally:
        if previous and memory:
            g.SelectObject(memory, previous)
        if bitmap:
            assert g.DeleteObject(bitmap)
        if memory:
            assert g.DeleteDC(memory)
        if screen:
            assert u.ReleaseDC(None, screen)
    owned()
    rows = b''.join(b'\0' + rgb[i * width * 3:(i + 1) * width * 3] for i in range(height))
    png = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', width, height, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(rows)) + chunk(b'IEND', b'')
    return {'id': request['id'], 'png': base64.b64encode(png).decode('ascii'), 'rect': rect,
            'rgbSha256': hashlib.sha256(rgb).hexdigest(), 'pngSha256': hashlib.sha256(png).hexdigest(),
            'startedNs': str(start), 'completedNs': str(time.perf_counter_ns()),
            'screenOrigin': [origin.x, origin.y], 'client': [client.right, client.bottom], 'visibilityChecks': checks}


try:
    owned()
    print(json.dumps({'ready': True, 'pid': pid, 'birth': str(birth), 'hwnd': str(hwnd)}), flush=True)
    for line in sys.stdin:
        assert len(line) <= 4096, 'REQUEST_SIZE_LIMIT'
        print(json.dumps(capture(json.loads(line))), flush=True)
finally:
    k.CloseHandle(owner)
