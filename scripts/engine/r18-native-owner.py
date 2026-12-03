"""Query a live process creation FILETIME without float conversion."""
import ctypes
from ctypes import wintypes as w
import json
import importlib.util
import sys
import time
import types
from pathlib import Path

def native_module():
    path=Path(__file__).with_name('owned-process-native-snapshot-v2.py')
    spec=importlib.util.spec_from_file_location('r18_owner_snapshot',path)
    module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
    return module


def retirement_reader(owners):
    module=native_module()
    keys={(p['pid'],p['birth']) for p in owners}
    assert len(keys)==len(owners), 'DUPLICATE_RETIREMENT_IDENTITY'
    # Same raw query/layout/validation, independent exact identity selection.
    # No root is required after shutdown and no OpenProcess permission inference.
    def select(entries, *_):
        assert len({p['pid'] for p in entries})==len(entries),'DUPLICATE_SYSTEM_PID'
        return [p for p in entries if (p['pid'],p['birthFileTime100ns']) in keys],[],[]
    namespace={**module.namespace,'select_owners':select}
    exec(compile(module.source,str(Path(__file__).resolve()),'exec'),namespace)
    reader=module.NativeSnapshotReader(0,'0')
    reader.read=types.MethodType(namespace['read'],reader)
    return reader

def identity(pid, *, live_only=False):
    kernel = ctypes.WinDLL('kernel32', use_last_error=True)
    kernel.OpenProcess.argtypes = [w.DWORD, w.BOOL, w.DWORD]
    kernel.OpenProcess.restype = w.HANDLE
    kernel.GetProcessTimes.argtypes = [w.HANDLE] + [ctypes.POINTER(w.FILETIME)] * 4
    kernel.CloseHandle.argtypes = [w.HANDLE]
    kernel.GetExitCodeProcess.argtypes = [w.HANDLE,ctypes.POINTER(w.DWORD)]
    handle = kernel.OpenProcess(0x1000, False, pid)
    if not handle:
        if live_only and ctypes.get_last_error() in (87,1168):
            return None
        raise ctypes.WinError(ctypes.get_last_error())
    try:
        if live_only:
            code=w.DWORD()
            if not kernel.GetExitCodeProcess(handle,ctypes.byref(code)):
                raise ctypes.WinError(ctypes.get_last_error())
            if code.value != 259:
                return None
        times = [w.FILETIME() for _ in range(4)]
        if not kernel.GetProcessTimes(handle, *[ctypes.byref(t) for t in times]):
            raise ctypes.WinError(ctypes.get_last_error())
        return dict(pid=pid, birth=str(times[0].dwHighDateTime << 32 | times[0].dwLowDateTime))
    finally:
        kernel.CloseHandle(handle)

if __name__ == '__main__':
    if sys.argv[1] == 'snapshot':
        module=native_module()
        print(json.dumps(module.NativeSnapshotReader(int(sys.argv[2]),sys.argv[3]).read()))
    elif sys.argv[1] == 'retirement':
        owners=json.loads(Path(sys.argv[2]).read_text(encoding='utf8'));start=time.perf_counter()
        reader=retirement_reader(owners)
        while True:
            snapshot=reader.read()
            assert snapshot['status']=='MEASURED',snapshot
            alive=[dict(pid=p['pid'],birth=p['birthFileTime100ns']) for p in snapshot['observation']['processes']]
            if not alive or time.perf_counter()-start >= 15:break
            time.sleep(.1)
        print(json.dumps(dict(status='OBSERVED_OWNERS_RETIRED' if not alive else 'FAIL',
                              checked=len(owners),alive=alive,elapsedMs=(time.perf_counter()-start)*1000)))
        raise SystemExit(int(bool(alive)))
    else:
        print(json.dumps(identity(int(sys.argv[1]))))
