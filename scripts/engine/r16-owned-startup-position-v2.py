"""Launch one owned, suspended Player with a declared first-window position."""
import ctypes
from ctypes import wintypes as W
import hashlib
import json
import msvcrt
import os
from pathlib import Path
import subprocess
import sys
import threading
import time

ROOT = Path(__file__).resolve().parents[2]
K = ctypes.WinDLL('kernel32', use_last_error=True)
U = ctypes.WinDLL('user32', use_last_error=True)
S = ctypes.WinDLL('shcore', use_last_error=True)


class Startup(ctypes.Structure):
    _fields_ = [('cb', W.DWORD), ('lpReserved', W.LPWSTR), ('lpDesktop', W.LPWSTR),
                ('lpTitle', W.LPWSTR), ('dwX', W.DWORD), ('dwY', W.DWORD),
                ('dwXSize', W.DWORD), ('dwYSize', W.DWORD), ('dwXCountChars', W.DWORD),
                ('dwYCountChars', W.DWORD), ('dwFillAttribute', W.DWORD), ('dwFlags', W.DWORD),
                ('wShowWindow', W.WORD), ('cbReserved2', W.WORD), ('lpReserved2', ctypes.c_void_p),
                ('hStdInput', W.HANDLE), ('hStdOutput', W.HANDLE), ('hStdError', W.HANDLE)]


class ProcessInfo(ctypes.Structure):
    _fields_ = [('process', W.HANDLE), ('thread', W.HANDLE), ('pid', W.DWORD), ('tid', W.DWORD)]


class MonitorInfo(ctypes.Structure):
    _fields_ = [('cbSize', W.DWORD), ('monitor', W.RECT), ('work', W.RECT),
                ('flags', W.DWORD), ('device', W.WCHAR * 32)]


def signatures():
    K.CreateProcessW.argtypes = [W.LPCWSTR, W.LPWSTR, ctypes.c_void_p, ctypes.c_void_p,
                                W.BOOL, W.DWORD, ctypes.c_void_p, W.LPCWSTR,
                                ctypes.POINTER(Startup), ctypes.POINTER(ProcessInfo)]
    K.CreateProcessW.restype = W.BOOL
    K.GetProcessTimes.argtypes = [W.HANDLE] + [ctypes.POINTER(W.FILETIME)] * 4
    K.GetProcessTimes.restype = W.BOOL
    K.GetProcessId.argtypes = [W.HANDLE]; K.GetProcessId.restype = W.DWORD
    K.GetExitCodeProcess.argtypes = [W.HANDLE, ctypes.POINTER(W.DWORD)]; K.GetExitCodeProcess.restype = W.BOOL
    K.WaitForSingleObject.argtypes = [W.HANDLE, W.DWORD]; K.WaitForSingleObject.restype = W.DWORD
    K.ResumeThread.argtypes = [W.HANDLE]; K.ResumeThread.restype = W.DWORD
    K.CloseHandle.argtypes = [W.HANDLE]; K.CloseHandle.restype = W.BOOL
    K.SetHandleInformation.argtypes = [W.HANDLE, W.DWORD, W.DWORD]; K.SetHandleInformation.restype = W.BOOL
    K.TerminateProcess.argtypes = [W.HANDLE, W.UINT]; K.TerminateProcess.restype = W.BOOL
    U.SetProcessDpiAwarenessContext.argtypes = [ctypes.c_void_p]; U.SetProcessDpiAwarenessContext.restype = W.BOOL
    U.GetMonitorInfoW.argtypes = [W.HANDLE, ctypes.POINTER(MonitorInfo)]; U.GetMonitorInfoW.restype = W.BOOL
    S.GetDpiForMonitor.argtypes = [W.HANDLE, ctypes.c_int, ctypes.POINTER(W.UINT), ctypes.POINTER(W.UINT)]
    S.GetDpiForMonitor.restype = ctypes.c_long


def check(value):
    if not value:
        raise ctypes.WinError(ctypes.get_last_error())
    return value


def digest(path):
    with Path(path).open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def creation_time(handle):
    values = [W.FILETIME() for _ in range(4)]
    check(K.GetProcessTimes(handle, *(ctypes.byref(v) for v in values)))
    return str((values[0].dwHighDateTime << 32) | values[0].dwLowDateTime)


def monitors():
    # Only this diagnostic process's coordinate interpretation is selected.
    check(U.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4)))
    rows = []
    callback_type = ctypes.WINFUNCTYPE(W.BOOL, W.HANDLE, W.HDC, ctypes.POINTER(W.RECT), W.LPARAM)
    U.EnumDisplayMonitors.argtypes = [W.HDC, ctypes.POINTER(W.RECT), callback_type, W.LPARAM]
    U.EnumDisplayMonitors.restype = W.BOOL
    @callback_type
    def visit(handle, dc, rectangle, data):
        info = MonitorInfo(); info.cbSize = ctypes.sizeof(info)
        check(U.GetMonitorInfoW(handle, ctypes.byref(info)))
        x, y = W.UINT(), W.UINT()
        hr = S.GetDpiForMonitor(handle, 0, ctypes.byref(x), ctypes.byref(y))
        rows.append(dict(device=info.device, primary=bool(info.flags & 1),
                         dpiResult=hr, dpi=[x.value, y.value],
                         work=[info.work.left, info.work.top, info.work.right, info.work.bottom]))
        return True
    check(U.EnumDisplayMonitors(None, None, visit, 0))
    return rows


def main():
    assert len(sys.argv) == 2
    request_path = Path(sys.argv[1]).resolve()
    request = json.loads(request_path.read_text(encoding='utf8'))
    assert request['identity'] == 'r16-owned-player-startup-position/1'
    assert request['mode'] in ('files', 'relay')
    assert request['sampledFrames'] in (24, 1320)
    assert type(request['observed']) is bool
    assert os.environ.get('AI_GAME_PLAYER_OBSERVE_UI_WORK') == ('1' if request['observed'] else None)
    binary = Path(request['binary']).resolve(); package = Path(request['package']).resolve()
    assert binary == ROOT / 'target/release/ai-game-player.exe'
    for path, expected in request['inputs'].items():
        assert digest(path) == expected, path
    assert digest(binary) == request['binarySha256'] and digest(package) == request['packageSha256']
    destination = Path(request['output']).resolve()
    assert destination.is_relative_to(ROOT / 'artifacts/engine-functional')
    assert destination.exists() and not any(destination.iterdir()), 'ONE_SHOT_OUTPUT_NOT_EMPTY'
    signatures()
    inventory = monitors()
    matched = [r for r in inventory if r['dpiResult'] == 0 and r['dpi'] == [144, 144]]
    assert len(matched) == 1, inventory
    selected = matched[0]
    left, top, right, bottom = selected['work']
    assert right - left >= 1984 and bottom - top >= 1160
    assert left + 16 >= 0 and top + 16 >= 0, 'UNSUPPORTED_NEGATIVE_STARTUP_POSITION'
    arguments = [str(binary), '--package', str(package), '--native-window-input-trace',
                 '--native-audio-cursor-trace', '--profile-frames', str(request['sampledFrames'])]
    record = dict(identity=request['identity'], status='PREPARED', request=str(request_path),
                  requestSha256=digest(request_path), brokerPid=os.getpid(),
                  nativeArguments=arguments, inventory=inventory, selectedMonitor=selected,
                  startupPosition=[left + 16, top + 16], actualShowMode='SW_SHOWNOACTIVATE',
                  observed=request['observed'], outputMode=request['mode'])
    state_path = destination / 'launch.json'
    def save():
        temporary = destination / 'launch.pending.json'
        temporary.write_text(json.dumps(record, indent=2) + '\n', encoding='utf8')
        temporary.replace(state_path)
    save()
    owned = ProcessInfo(); streams = []; nul = None
    terminated = threading.Event()
    birth = None
    try:
        if request['mode'] == 'files':
            streams = [(destination / n).open('xb', buffering=0) for n in ('stdout.txt', 'stderr.txt')]
            out_handle, error_handle = [msvcrt.get_osfhandle(f.fileno()) for f in streams]
        else:
            out_handle = msvcrt.get_osfhandle(sys.stdout.fileno())
            error_handle = msvcrt.get_osfhandle(sys.stderr.fileno())
        nul = open('NUL', 'rb', buffering=0)
        in_handle = msvcrt.get_osfhandle(nul.fileno())
        for handle in (out_handle, error_handle, in_handle):
            check(K.SetHandleInformation(handle, 1, 1))
        startup = Startup(); startup.cb = ctypes.sizeof(startup)
        startup.dwFlags = 0x100 | 0x4 | 0x1  # stdio, first-window position, show mode
        startup.dwX, startup.dwY = left + 16, top + 16
        startup.wShowWindow = 4
        startup.hStdInput, startup.hStdOutput, startup.hStdError = in_handle, out_handle, error_handle
        # CREATE_SUSPENDED permits ownership binding before any renderer work.
        command = ctypes.create_unicode_buffer(subprocess.list2cmdline(arguments))
        check(K.CreateProcessW(str(binary), command, None, None, True, 0x08000000 | 0x4,
                               None, str(ROOT), ctypes.byref(startup), ctypes.byref(owned)))
        birth = creation_time(owned.process)
        assert K.GetProcessId(owned.process) == owned.pid
        record.update(status='CREATED_SUSPENDED', playerPid=owned.pid, birthFileTime100ns=birth,
                      startUtcTicks=str(int(birth) + 504911232000000000))
        save()
        # Publish immutable ownership once; readers never hold the mutable state target.
        created_pending = destination / 'created.pending.json'
        created_pending.write_text(json.dumps(record, indent=2) + '\n', encoding='utf8')
        created_pending.rename(destination / 'created.json')
        def terminate(reason):
            assert K.GetProcessId(owned.process) == owned.pid and creation_time(owned.process) == birth
            if K.WaitForSingleObject(owned.process, 0) == 0x102:
                record['terminationReason'] = reason
                check(K.TerminateProcess(owned.process, 71))
                terminated.set()
        if request['mode'] == 'relay':
            message = json.loads(sys.stdin.readline())
            assert message == dict(command='resume', pid=owned.pid, birthFileTime100ns=birth)
            def control():
                try:
                    for line in sys.stdin:
                        message = json.loads(line)
                        assert message == dict(command='terminate', pid=owned.pid, birthFileTime100ns=birth)
                        terminate('OWNED_CONTROLLER_TERMINATE'); return
                    terminate('OWNED_CONTROLLER_STDIN_CLOSED')
                except Exception:
                    terminate('INVALID_OWNED_CONTROL_REQUEST')
            threading.Thread(target=control, daemon=True).start()
        assert K.ResumeThread(owned.thread) == 1
        record['status'] = 'RUNNING'; save()
        result = K.WaitForSingleObject(owned.process, 180000)
        if result == 0x102:
            terminate('FIXED180SECOND_TIMEOUT')
            assert K.WaitForSingleObject(owned.process, 10000) == 0
        else:
            assert result == 0
        exit_code = W.DWORD(); check(K.GetExitCodeProcess(owned.process, ctypes.byref(exit_code)))
        assert creation_time(owned.process) == birth and K.GetProcessId(owned.process) == owned.pid
        record.update(status='EXITED', nativeExitCode=exit_code.value, nativeProcessSignaled=True,
                      afterExitBirthFileTime100ns=creation_time(owned.process),
                      exitUnixMs=time.time_ns() // 1000000, controlledTermination=terminated.is_set())
        for path, expected in request['inputs'].items(): assert digest(path) == expected, path
        save()
        return 0 if exit_code.value == 0 else 1
    finally:
        if owned.process:
            if birth and K.WaitForSingleObject(owned.process, 0) == 0x102:
                assert K.GetProcessId(owned.process) == owned.pid and creation_time(owned.process) == birth
                check(K.TerminateProcess(owned.process, 72))
                assert K.WaitForSingleObject(owned.process, 10000) == 0
            K.CloseHandle(owned.process)
        if owned.thread: K.CloseHandle(owned.thread)
        for stream in streams: stream.close()
        if nul: nul.close()


if __name__ == '__main__': sys.exit(main())
