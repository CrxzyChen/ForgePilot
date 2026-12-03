"""Diagnostic extension: read command lines only through validated owned handles.

The original v2 memory reader and its admission/assertions remain unchanged.
Command-line failures are separate NOT_RUN metadata, never zero memory values.
This extension is not an ordinary lifecycle/RSS qualification observer.
"""
import ctypes
from ctypes import wintypes as w
from pathlib import Path


class CommandLineString(ctypes.Structure):
    _fields_ = [('length', w.USHORT), ('maximum', w.USHORT), ('buffer', ctypes.c_void_p)]


def diagnostic_command_line(handle):
    try:
        # The base reader records all row failures before returning NOT_RUN.
        # Its wrong-root report may still contain child memory rows; never add
        # child command lines when the requested root birth was not admitted.
        if expected_birth is not None and identities[root_pid]['birth'] != expected_birth:
            return {'status': 'NOT_RUN', 'error': 'ROOT_IDENTITY_NOT_ADMITTED'}
        nt = ctypes.WinDLL('ntdll', use_last_error=True)
        query = nt.NtQueryInformationProcess
        query.argtypes = [w.HANDLE, w.ULONG, ctypes.c_void_p, w.ULONG, ctypes.POINTER(w.ULONG)]
        query.restype = w.LONG
        needed = w.ULONG()
        status = query(handle, 60, None, 0, ctypes.byref(needed))
        assert status & 0xffffffff in [0xc0000004, 0xc0000023], f'COMMAND_LINE_SIZE_STATUS:{status & 0xffffffff:x}'
        assert ctypes.sizeof(CommandLineString) <= needed.value <= 128*1024, 'COMMAND_LINE_CAPACITY'
        buffer = ctypes.create_string_buffer(needed.value)
        status = query(handle, 60, buffer, len(buffer), ctypes.byref(needed))
        assert status == 0, f'COMMAND_LINE_READ_STATUS:{status & 0xffffffff:x}'
        value = CommandLineString.from_buffer(buffer)
        assert value.length % 2 == 0 and value.length <= value.maximum
        start = ctypes.addressof(buffer); pointer = value.buffer or 0
        assert start <= pointer <= start+len(buffer) and pointer+value.length <= start+len(buffer), 'COMMAND_LINE_POINTER_RANGE'
        text = ctypes.wstring_at(pointer, value.length//2)
        return {'status': 'MEASURED', 'value': text, 'scope': 'Validated owned PID+birth handle only; diagnostic metadata.'}
    except Exception as error:
        return {'status': 'NOT_RUN', 'error': str(error)}


source_path = Path(__file__).with_name('owned-process-tree.py')
source = source_path.read_text(encoding='utf8')
anchor = "        row.update(status='MEASURED', rssBytes=memory.rss, peakRssBytes=memory.peak, privateBytes=memory.private, cpuMs=(number(kernel) + number(user)) / 10000)"
assert source.count(anchor) == 1, 'Original owned-handle observation anchor changed'
source = source.replace(anchor, anchor+"\n        row['diagnosticCommandLine'] = diagnostic_command_line(handle)")
exec(compile(source, str(source_path), 'exec'))
