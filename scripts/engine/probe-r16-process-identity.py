"""Real PID/birth admission with limited query rights,without VM accounting."""
import argparse
import ctypes
from ctypes import wintypes as w
import json
import time

parser = argparse.ArgumentParser()
parser.add_argument('pid', type=int)
parser.add_argument('birth')
args = parser.parse_args()
result = {'identity': 'r16-process-identity/1', 'status': 'NOT_RUN',
          'pid': args.pid, 'expectedBirth': args.birth, 'actualBirth': None,
          'beforeUnixNs': str(time.time_ns()), 'error': None,
          'scope': 'OS PID,birth and non-exited state only. No memory,ancestry or performance claim.'}
handle = None
kernel = ctypes.WinDLL('kernel32', use_last_error=True)
kernel.OpenProcess.argtypes = [w.DWORD, w.BOOL, w.DWORD]
kernel.OpenProcess.restype = w.HANDLE
kernel.GetProcessTimes.argtypes = [w.HANDLE, *([ctypes.POINTER(w.FILETIME)] * 4)]
kernel.GetProcessTimes.restype = w.BOOL
kernel.CloseHandle.argtypes = [w.HANDLE]
try:
    assert 0 < args.pid <= 0xffffffff, 'INVALID_PID'
    assert args.birth.isascii() and args.birth.isdigit() and str(int(args.birth)) == args.birth, 'INVALID_BIRTH'
    handle = kernel.OpenProcess(0x1000, False, args.pid)
    assert handle, f'PROCESS_QUERY_UNAVAILABLE:{ctypes.get_last_error()}'
    values = [w.FILETIME() for _ in range(4)]
    assert kernel.GetProcessTimes(handle, *(ctypes.byref(v) for v in values)), f'PROCESS_TIMES_UNAVAILABLE:{ctypes.get_last_error()}'
    actual = str((values[0].dwHighDateTime << 32) | values[0].dwLowDateTime)
    result['actualBirth'] = actual
    assert actual == args.birth, 'PROCESS_BIRTH_MISMATCH'
    assert (values[1].dwHighDateTime | values[1].dwLowDateTime) == 0, 'PROCESS_ALREADY_EXITED'
    result['status'] = 'IDENTITY_VERIFIED'
except Exception as error:
    result['error'] = str(error)
finally:
    if handle:
        kernel.CloseHandle(handle)
result['afterUnixNs'] = str(time.time_ns())
print(json.dumps(result))
raise SystemExit(result['status'] != 'IDENTITY_VERIFIED')
