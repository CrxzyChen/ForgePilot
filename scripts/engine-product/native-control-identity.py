"""Additional control identity binding; launcher roots are never VM budgets."""
import ctypes
from ctypes import wintypes as w
import os
from pathlib import Path


def process_image(pid, expected_birth):
    """Read image and birth from the same limited-query handle, then close it.

    Win32 contracts: QueryFullProcessImageNameW (flags=0) and GetProcessTimes.
    https://learn.microsoft.com/windows/win32/api/winbase/nf-winbase-queryfullprocessimagenamew
    https://learn.microsoft.com/windows/win32/api/processthreadsapi/nf-processthreadsapi-getprocesstimes
    """
    kernel = ctypes.WinDLL('kernel32', use_last_error=True)
    kernel.OpenProcess.argtypes = [w.DWORD, w.BOOL, w.DWORD]
    kernel.OpenProcess.restype = w.HANDLE
    kernel.CloseHandle.argtypes = [w.HANDLE]
    kernel.CloseHandle.restype = w.BOOL
    kernel.GetProcessTimes.argtypes = [w.HANDLE, *([ctypes.POINTER(w.FILETIME)] * 4)]
    kernel.GetProcessTimes.restype = w.BOOL
    kernel.QueryFullProcessImageNameW.argtypes = [w.HANDLE, w.DWORD, w.LPWSTR, ctypes.POINTER(w.DWORD)]
    kernel.QueryFullProcessImageNameW.restype = w.BOOL
    handle = kernel.OpenProcess(0x1000, False, pid)
    if not handle:
        raise OSError(ctypes.get_last_error(), 'CONTROL_PROCESS_OPEN')
    try:
        times = [w.FILETIME() for _ in range(4)]
        if not kernel.GetProcessTimes(handle, *[ctypes.byref(t) for t in times]):
            raise OSError(ctypes.get_last_error(), 'CONTROL_PROCESS_TIMES')
        birth = str(times[0].dwHighDateTime << 32 | times[0].dwLowDateTime)
        if birth != str(expected_birth):
            raise ValueError('CONTROL_PROCESS_BIRTH_CHANGED')
        size = w.DWORD(32768)
        buffer = ctypes.create_unicode_buffer(size.value)
        if not kernel.QueryFullProcessImageNameW(handle, 0, buffer, ctypes.byref(size)):
            raise OSError(ctypes.get_last_error(), 'CONTROL_PROCESS_IMAGE')
        return dict(pid=pid, birth=birth, image=buffer.value)
    finally:
        kernel.CloseHandle(handle)


class NativeControlIdentity:
    def __init__(self, runtime, query=process_image):
        self.runtime = str(Path(runtime).resolve())
        self.query = query
        self.bindings = {}

    def observe(self, roots, live, slot):
        for launcher_key, launch in roots.items():
            parent = live.get(launcher_key)
            if parent is None:
                continue
            if parent['pid'] != launch['pid'] or parent['birthFileTime100ns'] != launch['birth']:
                raise ValueError('CONTROL_LAUNCHER_IDENTITY')
            children = [(key, p) for key, p in live.items()
                        if p['parent'] == parent['pid'] and p['name'].lower() == Path(self.runtime).name.lower()]
            if len(children) > 1:
                raise ValueError('CONTROL_CHILD_AMBIGUOUS')
            if not children:
                continue
            key, child = children[0]
            birth = child['birthFileTime100ns']
            if int(birth) < int(parent['birthFileTime100ns']):
                raise ValueError('CONTROL_CHILD_PREDATES_PARENT')
            prior = self.bindings.get(launcher_key)
            if prior is not None:
                if key != prior['controlKey']:
                    raise ValueError('CONTROL_CHILD_REPLACED')
                continue
            image = self.query(child['pid'], birth)
            if image['pid'] != child['pid'] or image['birth'] != birth:
                raise ValueError('CONTROL_IMAGE_IDENTITY')
            if os.path.normcase(os.path.realpath(image['image'])) != os.path.normcase(os.path.realpath(self.runtime)):
                raise ValueError('CONTROL_CHILD_WRONG_IMAGE')
            project = Path(launch['cwd'])
            if not project.is_absolute() or project.name != 'mcp' or project.parent.name not in ('2d', '3d', 'mixed'):
                raise ValueError('CONTROL_PROJECT_CWD')
            self.bindings[launcher_key] = dict(
                identity='native-control-process-binding/1', launcherKey=launcher_key,
                launcherPid=parent['pid'], launcherBirth=parent['birthFileTime100ns'],
                controlKey=key, controlPid=child['pid'], controlBirth=birth,
                parentPid=child['parent'], image=image['image'], expectedRuntime=self.runtime,
                firstObservedSlot=slot, projectRoot=str(project), preset=project.parent.name,
                source='BIRTH_CHECKED_NATIVE_CHILD_AND_IMAGE', syntheticSpawnEvent=False)

    def complete(self, roots, owners):
        if len(roots) != 3 or set(self.bindings) != set(roots):
            raise ValueError('CONTROL_CHILD_COVERAGE')
        result = []
        for binding in self.bindings.values():
            owner = owners.get(binding['controlKey'])
            if owner is None or owner['pid'] != binding['controlPid'] or owner['birth'] != binding['controlBirth'] or owner['parent'] != binding['launcherPid']:
                raise ValueError('CONTROL_CHILD_OWNER_MISMATCH')
            result.append(dict(**owner, binding=binding))
        if {c['binding']['preset'] for c in result} != {'2d', '3d', 'mixed'}:
            raise ValueError('CONTROL_PRESET_COVERAGE')
        return result
