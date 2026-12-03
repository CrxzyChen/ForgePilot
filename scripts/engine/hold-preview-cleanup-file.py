"""Test-only Windows file holder, never loaded by the product."""
import ctypes
import json
import sys
import time
from pathlib import Path

target, state, release, duration = sys.argv[1:]
kernel = ctypes.WinDLL('kernel32', use_last_error=True)
kernel.CreateFileW.restype = ctypes.c_void_p
kernel.CreateFileW.argtypes = [ctypes.c_wchar_p, ctypes.c_ulong, ctypes.c_ulong,
                             ctypes.c_void_p, ctypes.c_ulong, ctypes.c_ulong, ctypes.c_void_p]
kernel.CloseHandle.argtypes = [ctypes.c_void_p]
# Allow reads/writes but intentionally withhold FILE_SHARE_DELETE.
handle = kernel.CreateFileW(target, 0x80000000, 3, None, 3, 0, None)
if handle in [None, ctypes.c_void_p(-1).value]:
    raise ctypes.WinError(ctypes.get_last_error())
try:
    pending = Path(state + '.pending')
    pending.write_text(json.dumps({'locked': target, 'shareDelete': False}), encoding='utf8')
    pending.replace(state)
    start = time.monotonic()
    while not Path(release).exists() and time.monotonic() - start < float(duration):
        time.sleep(0.005)
finally:
    assert kernel.CloseHandle(handle)
