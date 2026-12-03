"""Start only a newly owned Windows test child after its observer is ready."""
import _winapi
import ctypes
from ctypes import wintypes as w
import msvcrt
import os
from pathlib import Path
import subprocess
import time


class SuspendedOwnedProcess:
    def __init__(self, command, directory, environment, log):
        self.process_handle = self.thread_handle = None
        self.resumed = False
        self.command = list(map(str, command))
        kernel = ctypes.WinDLL('kernel32', use_last_error=True)
        self._resume = kernel.ResumeThread
        self._resume.argtypes = [w.HANDLE]
        self._resume.restype = w.DWORD
        get_times = kernel.GetProcessTimes
        get_times.argtypes = [w.HANDLE] + [ctypes.POINTER(w.FILETIME)] * 4
        get_times.restype = w.BOOL
        startup = subprocess.STARTUPINFO()
        startup.dwFlags |= subprocess.STARTF_USESTDHANDLES
        with Path(log).open('wb') as output, open(os.devnull, 'rb') as input_stream:
            output_handle = msvcrt.get_osfhandle(output.fileno())
            input_handle = msvcrt.get_osfhandle(input_stream.fileno())
            startup.hStdOutput = startup.hStdError = output_handle
            startup.hStdInput = input_handle
            startup.lpAttributeList = {'handle_list': [output_handle, input_handle]}
            os.set_handle_inheritable(output_handle, True)
            os.set_handle_inheritable(input_handle, True)
            try:
                self.created_before_ns = time.perf_counter_ns()
                hp, ht, self.pid, self.thread_id = _winapi.CreateProcess(
                    self.command[0], subprocess.list2cmdline(self.command), None, None,
                    True, 0x00000004 | subprocess.CREATE_NO_WINDOW,
                    environment, str(directory), startup)
                self.created_after_ns = time.perf_counter_ns()
                self.process_handle, self.thread_handle = hp, ht
            finally:
                os.set_handle_inheritable(output_handle, False)
                os.set_handle_inheritable(input_handle, False)
        try:
            created, exited, kernel_time, user = (w.FILETIME() for _ in range(4))
            if not get_times(hp, ctypes.byref(created), ctypes.byref(exited),
                             ctypes.byref(kernel_time), ctypes.byref(user)):
                raise ctypes.WinError(ctypes.get_last_error())
            self.birth = str((created.dwHighDateTime << 32) | created.dwLowDateTime)
            assert int(self.birth) > 0
        except BaseException:
            self.close()
            raise

    def poll(self):
        if _winapi.WaitForSingleObject(self.process_handle, 0) == _winapi.WAIT_TIMEOUT:
            return None
        return _winapi.GetExitCodeProcess(self.process_handle)

    def resume(self):
        assert not self.resumed and self.poll() is None, 'OWNED_CHILD_NOT_SUSPENDED'
        self.resume_before_ns = time.perf_counter_ns()
        previous = self._resume(self.thread_handle)
        self.resume_after_ns = time.perf_counter_ns()
        assert previous == 1, f'UNEXPECTED_SUSPEND_COUNT:{previous}'
        self.resumed = True
        _winapi.CloseHandle(self.thread_handle)
        self.thread_handle = None

    def wait(self, seconds):
        if _winapi.WaitForSingleObject(self.process_handle, int(seconds * 1000)) == _winapi.WAIT_TIMEOUT:
            raise TimeoutError('OWNED_CHILD_WAIT_TIMEOUT')
        return self.poll()

    def close(self):
        if self.process_handle is not None:
            if self.poll() is None:
                # This exact live handle belongs to the child created above.
                # An unresumed child cannot have descendants.
                if self.resumed:
                    subprocess.run(['taskkill', '/PID', str(self.pid), '/T', '/F'],
                                   capture_output=True, creationflags=subprocess.CREATE_NO_WINDOW)
                else:
                    _winapi.TerminateProcess(self.process_handle, 1)
                self.wait(10)
            _winapi.CloseHandle(self.process_handle)
            self.process_handle = None
        if self.thread_handle is not None:
            _winapi.CloseHandle(self.thread_handle)
            self.thread_handle = None

    def __enter__(self):
        return self

    def __exit__(self, *_):
        self.close()
