"""A bounded fault fixture: deny sharing of one already-owned source file."""
import ctypes
import json
import os
import sys
import time
from ctypes import wintypes
from pathlib import Path

target = Path(sys.argv[1]).resolve(strict=True)
assert target.is_file()
kernel = ctypes.WinDLL('kernel32', use_last_error=True)
kernel.CreateFileW.argtypes = [wintypes.LPCWSTR, wintypes.DWORD, wintypes.DWORD, ctypes.c_void_p, wintypes.DWORD, wintypes.DWORD, wintypes.HANDLE]
kernel.CreateFileW.restype = wintypes.HANDLE
kernel.CloseHandle.argtypes = [wintypes.HANDLE]
kernel.CloseHandle.restype = wintypes.BOOL
if len(sys.argv) == 4:
    trigger, receipt = map(Path, sys.argv[2:])
    print(json.dumps({'waiting': True, 'pid': os.getpid()}), flush=True)
    deadline = time.monotonic() + 15
    while not trigger.exists():
        if time.monotonic() >= deadline:
            raise TimeoutError('first source replacement was not observed')
        time.sleep(0.01)
handle = kernel.CreateFileW(str(target), 0x80000000, 0, None, 3, 0x80, None)
assert handle not in (None, ctypes.c_void_p(-1).value), ctypes.get_last_error()
try:
    ready = json.dumps({'identity': 'r17-owned-file-lock/1', 'pid': os.getpid(), 'path': str(target), 'ready': True})
    if len(sys.argv) == 4:
        temporary = receipt.with_suffix('.tmp')
        temporary.write_text(ready, encoding='utf-8')
        temporary.replace(receipt)
    print(ready, flush=True)
    request = json.loads(sys.stdin.readline())
    assert request == {'command': 'release'}
finally:
    assert kernel.CloseHandle(handle)
