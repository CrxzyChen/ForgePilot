"""Wait on a retained process handle; do no periodic sampling during the frame window."""
import ctypes
from ctypes import wintypes
import json
import sys

pid=int(sys.argv[1]);birth=float(sys.argv[2])
kernel=ctypes.WinDLL('kernel32',use_last_error=True)
kernel.OpenProcess.argtypes=[wintypes.DWORD,wintypes.BOOL,wintypes.DWORD];kernel.OpenProcess.restype=wintypes.HANDLE
kernel.GetProcessId.argtypes=[wintypes.HANDLE];kernel.GetProcessId.restype=wintypes.DWORD
kernel.GetProcessTimes.argtypes=[wintypes.HANDLE,*([ctypes.POINTER(wintypes.FILETIME)]*4)]
kernel.WaitForSingleObject.argtypes=[wintypes.HANDLE,wintypes.DWORD]
kernel.GetExitCodeProcess.argtypes=[wintypes.HANDLE,ctypes.POINTER(wintypes.DWORD)]
kernel.CloseHandle.argtypes=[wintypes.HANDLE]
handle=kernel.OpenProcess(0x1000|0x100000,False,pid);assert handle
try:
    assert kernel.GetProcessId(handle)==pid
    creation=wintypes.FILETIME();ended=wintypes.FILETIME();cpu=wintypes.FILETIME();user=wintypes.FILETIME()
    assert kernel.GetProcessTimes(handle,ctypes.byref(creation),ctypes.byref(ended),ctypes.byref(cpu),ctypes.byref(user))
    original=(creation.dwHighDateTime<<32)|creation.dwLowDateTime
    assert abs(original/10000000-11644473600-birth)<.00001,'Owner process birth mismatch'
    for _ in range(6):
        waited=kernel.WaitForSingleObject(handle,30000)
        if waited==0:break
        assert waited==258,'Native observation wait failed'
    else:raise AssertionError('Native observation process timeout')
    code=wintypes.DWORD();assert kernel.GetExitCodeProcess(handle,ctypes.byref(code));assert code.value==0,code.value
    print(json.dumps(dict(status='RETIRED',pid=pid,birthFiletime100ns=str(original),exit=code.value)))
finally:kernel.CloseHandle(handle)
