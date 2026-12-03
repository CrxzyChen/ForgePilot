"""Independent bounded Windows QPC/UTC brackets for endpoint measurement."""
import ctypes
from ctypes import wintypes
import json
import sys
import threading
import time

kernel = ctypes.WinDLL('kernel32', use_last_error=True)
kernel.QueryPerformanceCounter.argtypes = [ctypes.POINTER(ctypes.c_longlong)]
kernel.QueryPerformanceFrequency.argtypes = [ctypes.POINTER(ctypes.c_longlong)]
kernel.GetSystemTimePreciseAsFileTime.argtypes = [ctypes.POINTER(wintypes.FILETIME)]
kernel.GetSystemTimePreciseAsFileTime.restype = None
frequency = ctypes.c_longlong()
assert kernel.QueryPerformanceFrequency(ctypes.byref(frequency))
done = threading.Event()


def utc_ns():
    # Explicit high-resolution UTC rather than the Python version's clock API.
    # FILETIME is 100ns since1601; Unix begins11644473600seconds later.
    value = wintypes.FILETIME()
    kernel.GetSystemTimePreciseAsFileTime(ctypes.byref(value))
    return (((value.dwHighDateTime << 32) | value.dwLowDateTime) - 116444736000000000) * 100


def stop():
    assert sys.stdin.readline().strip() == 'stop'
    done.set()


threading.Thread(target=stop, daemon=True).start()
deadline = time.monotonic() + 40
while True:
    counter = ctypes.c_longlong()
    before = utc_ns()
    assert kernel.QueryPerformanceCounter(ctypes.byref(counter))
    after = utc_ns()
    print(json.dumps({'unixBeforeNs': str(before), 'unixAfterNs': str(after),
                      'qpc100ns': counter.value * 10_000_000 // frequency.value,
                      'utcApi': 'GetSystemTimePreciseAsFileTime'}), flush=True)
    if done.is_set():
        break
    assert time.monotonic() < deadline, 'CLOCK_BRIDGE_TIMEOUT'
    done.wait(.25)
