"""Read-only terminal PID absence check; never use an RSS observer after exit."""
import ctypes
from ctypes import wintypes as w
import json
import sys
import time

pid = int(sys.argv[1])
birth = sys.argv[2]
assert 0 < pid <= 0xffffffff and birth.isascii() and birth.isdigit()
result = {'version': 'r16-process-absence/1', 'status': 'NOT_RUN',
          'rootPid': pid, 'expectedBirth': birth, 'rootBirth': None,
          'processes': [], 'beforeUnixNs': str(time.time_ns())}
k = ctypes.WinDLL('kernel32', use_last_error=True)


class Entry(ctypes.Structure):
    _fields_ = [('size', w.DWORD), ('usage', w.DWORD), ('pid', w.DWORD),
                ('heap', ctypes.c_size_t), ('module', w.DWORD), ('threads', w.DWORD),
                ('parent', w.DWORD), ('priority', w.LONG), ('flags', w.DWORD),
                ('name', w.WCHAR * 260)]


k.CreateToolhelp32Snapshot.argtypes = [w.DWORD, w.DWORD]
k.CreateToolhelp32Snapshot.restype = w.HANDLE
k.Process32FirstW.argtypes = [w.HANDLE, ctypes.POINTER(Entry)]
k.Process32NextW.argtypes = [w.HANDLE, ctypes.POINTER(Entry)]
k.CloseHandle.argtypes = [w.HANDLE]
snapshot = None
try:
    snapshot = k.CreateToolhelp32Snapshot(2, 0)
    assert snapshot not in (None, ctypes.c_void_p(-1).value), 'SNAPSHOT_UNAVAILABLE'
    entry = Entry()
    entry.size = ctypes.sizeof(entry)
    more = k.Process32FirstW(snapshot, ctypes.byref(entry))
    assert more, 'SNAPSHOT_ENUMERATION_UNAVAILABLE'
    found = False
    while more:
        found |= entry.pid == pid
        more = k.Process32NextW(snapshot, ctypes.byref(entry))
    assert ctypes.get_last_error() == 18, 'SNAPSHOT_ENUMERATION_INCOMPLETE'
    # A reused PID is conservatively rejected as present, never called absent.
    assert not found, 'PID_PRESENT_OR_REUSED'
    result['status'] = 'ABSENT'
except Exception as error:
    result['error'] = str(error)
finally:
    if snapshot not in (None, ctypes.c_void_p(-1).value):
        k.CloseHandle(snapshot)
result['afterUnixNs'] = str(time.time_ns())
print(json.dumps(result))
raise SystemExit(result['status'] != 'ABSENT')
