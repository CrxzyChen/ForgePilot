"""Read only the process tree of an explicitly supplied owned parent PID."""
import ctypes
from ctypes import wintypes as w
import json
import os
import sys
import time


def select_owned_processes(entries, root_pid, excluded_pid):
    by_pid = {row['pid']: row for row in entries}
    assert len(by_pid) == len(entries), 'Duplicate process identity'
    assert root_pid in by_pid and int(by_pid[root_pid]['snapshotBirth']) > 0, 'Owned root absent'
    selected, rejected = {root_pid}, {}
    for _ in range(128):
        added = set()
        for row in entries:
            if row['pid'] in selected or row['pid'] == excluded_pid or row['parent'] not in selected:
                continue
            parent = by_pid[row['parent']]
            if int(row['snapshotBirth']) < int(parent['snapshotBirth']):
                rejected[row['pid']] = {**row, 'reason': 'PARENT_PID_REUSED', 'parentSnapshotBirth': parent['snapshotBirth']}
            else:
                added.add(row['pid'])
        if not added:
            break
        selected |= added
    else:
        raise AssertionError('Owned ancestry depth exceeded')
    assert len(selected) <= 128
    return [r for r in entries if r['pid'] in selected], list(rejected.values())

root_pid = int(sys.argv[1])
assert root_pid > 0
expected_birth = sys.argv[2] if len(sys.argv) > 2 else None
k = ctypes.WinDLL('kernel32', use_last_error=True)
p = ctypes.WinDLL('psapi', use_last_error=True)
n = ctypes.WinDLL('ntdll', use_last_error=True)


class ProcessEntry(ctypes.Structure):
    _fields_ = [('size', w.DWORD), ('usage', w.DWORD), ('pid', w.DWORD), ('heap', ctypes.c_size_t), ('module', w.DWORD), ('threads', w.DWORD), ('parent', w.DWORD), ('priority', w.LONG), ('flags', w.DWORD), ('name', w.WCHAR * 260)]


class Memory(ctypes.Structure):
    _fields_ = [('size', w.DWORD), ('faults', w.DWORD), ('peak', ctypes.c_size_t), ('rss', ctypes.c_size_t), ('peakPaged', ctypes.c_size_t), ('paged', ctypes.c_size_t), ('peakNonpaged', ctypes.c_size_t), ('nonpaged', ctypes.c_size_t), ('pagefile', ctypes.c_size_t), ('peakPagefile', ctypes.c_size_t), ('private', ctypes.c_size_t)]


class UnicodeString(ctypes.Structure):
    _fields_ = [('length', w.USHORT), ('maximum', w.USHORT), ('buffer', ctypes.c_void_p)]


class ProcessIdentityPrefix(ctypes.Structure):
    _fields_ = [('next', w.ULONG), ('threads', w.ULONG), ('privateWorkingSet', ctypes.c_longlong),
                ('hardFaults', w.ULONG), ('highWaterThreads', w.ULONG), ('cycles', ctypes.c_ulonglong),
                ('created', ctypes.c_longlong), ('user', ctypes.c_longlong), ('kernel', ctypes.c_longlong),
                ('image', UnicodeString), ('priority', w.LONG), ('pid', ctypes.c_void_p), ('parent', ctypes.c_void_p)]


k.CreateToolhelp32Snapshot.argtypes = [w.DWORD, w.DWORD]
k.CreateToolhelp32Snapshot.restype = w.HANDLE
k.Process32FirstW.argtypes = [w.HANDLE, ctypes.POINTER(ProcessEntry)]
k.Process32NextW.argtypes = [w.HANDLE, ctypes.POINTER(ProcessEntry)]
k.OpenProcess.argtypes = [w.DWORD, w.BOOL, w.DWORD]
k.OpenProcess.restype = w.HANDLE
k.GetProcessId.argtypes = [w.HANDLE]
k.GetProcessId.restype = w.DWORD
k.GetProcessTimes.argtypes = [w.HANDLE, *([ctypes.POINTER(w.FILETIME)] * 4)]
k.CloseHandle.argtypes = [w.HANDLE]
p.GetProcessMemoryInfo.argtypes = [w.HANDLE, ctypes.POINTER(Memory), w.DWORD]
clock = time.perf_counter_ns()
before = time.time_ns()
# Toolhelp's parent PID is historical, so obtain creation identities before
# admitting any ancestry edge. Only subsequently admitted owners get memory reads.
assert ctypes.sizeof(ctypes.c_void_p) == 8, 'PROCESS_IDENTITY_LAYOUT_UNAVAILABLE'
assert ProcessIdentityPrefix.created.offset == 32 and ProcessIdentityPrefix.pid.offset == 80
assert ctypes.sizeof(ProcessIdentityPrefix) == 96
n.NtQuerySystemInformation.argtypes = [w.ULONG, ctypes.c_void_p, w.ULONG, ctypes.POINTER(w.ULONG)]
n.NtQuerySystemInformation.restype = w.LONG
size = 1024 * 1024
for attempt in range(8):
    buffer = ctypes.create_string_buffer(size)
    needed = w.ULONG()
    status = n.NtQuerySystemInformation(5, buffer, size, ctypes.byref(needed))
    if status == 0:
        break
    assert status & 0xffffffff == 0xc0000004, 'PROCESS_IDENTITY_QUERY_UNAVAILABLE'
    size = max(size * 2, needed.value)
    assert size <= 32 * 1024 * 1024, 'PROCESS_IDENTITY_CAPACITY'
else:
    raise AssertionError('PROCESS_IDENTITY_QUERY_UNSTABLE')
identities = {}
offset = 0
while True:
    assert offset + 96 <= needed.value <= size
    row = ProcessIdentityPrefix.from_buffer(buffer, offset)
    pid = row.pid or 0
    assert pid not in identities
    identities[pid] = {'parent': row.parent or 0, 'birth': str(row.created)}
    if row.next == 0:
        break
    assert row.next >= 96 and row.next % 8 == 0
    offset += row.next
snapshot = k.CreateToolhelp32Snapshot(2, 0)
assert snapshot != ctypes.c_void_p(-1).value
entries = []
try:
    entry = ProcessEntry()
    entry.size = ctypes.sizeof(entry)
    more = k.Process32FirstW(snapshot, ctypes.byref(entry))
    assert more
    while more:
        entries.append({'pid': entry.pid, 'parent': entry.parent, 'name': entry.name})
        more = k.Process32NextW(snapshot, ctypes.byref(entry))
finally:
    k.CloseHandle(snapshot)
# A changed/missing candidate between metadata snapshots cannot be silently
# admitted. Retain uncertainty only when its parent belongs to the selected tree.
matched, unmatched = [], []
for row in entries:
    identity = identities.get(row['pid'])
    if identity is None or identity['parent'] != row['parent']:
        unmatched.append(row)
    else:
        matched.append({**row, 'snapshotBirth': identity['birth']})
selected, rejected = select_owned_processes(matched, root_pid, os.getpid())
selected_ids = {r['pid'] for r in selected}
uncertain = [r for r in unmatched if r['pid'] != os.getpid() and r['parent'] in selected_ids]
rows = []
for entry in selected:
    row = dict(entry)
    handle = k.OpenProcess(0x1000 | 0x0010, False, entry['pid'])
    try:
        assert handle and k.GetProcessId(handle) == entry['pid'], 'Owned process read unavailable'
        birth, exited, kernel, user = (w.FILETIME() for _ in range(4))
        assert k.GetProcessTimes(handle, ctypes.byref(birth), ctypes.byref(exited), ctypes.byref(kernel), ctypes.byref(user))
        number = lambda f: f.dwHighDateTime << 32 | f.dwLowDateTime
        assert number(exited) == 0, 'Process exited during observation'
        row['birthFileTime100ns'] = str(number(birth))
        assert row['birthFileTime100ns'] == entry['snapshotBirth'], 'Process identity changed between snapshot and handle'
        if entry['pid'] == root_pid and expected_birth:
            assert row['birthFileTime100ns'] == expected_birth, 'Root identity changed'
        memory = Memory()
        memory.size = ctypes.sizeof(memory)
        assert p.GetProcessMemoryInfo(handle, ctypes.byref(memory), memory.size)
        row.update(status='MEASURED', rssBytes=memory.rss, peakRssBytes=memory.peak, privateBytes=memory.private, cpuMs=(number(kernel) + number(user)) / 10000)
    except Exception as error:
        row.update(status='NOT_RUN', error=str(error))
    finally:
        if handle:
            k.CloseHandle(handle)
    rows.append(row)
root = next((r for r in rows if r['pid'] == root_pid), None)
ok = root is not None and not uncertain and all(r['status'] == 'MEASURED' for r in rows)
print(json.dumps({'version': 'owned-process-tree/2', 'status': 'MEASURED' if ok else 'NOT_RUN', 'rootPid': root_pid, 'rootBirth': root.get('birthFileTime100ns') if root else None, 'excludedObserverPid': os.getpid(), 'rejectedAncestry': rejected, 'uncertainAncestry': uncertain, 'beforeUnixNs': str(before), 'afterUnixNs': str(time.time_ns()), 'observerMs': (time.perf_counter_ns() - clock) / 1000000, 'processes': rows, 'rssBytes': sum(r.get('rssBytes', 0) for r in rows) if ok else None, 'privateBytes': sum(r.get('privateBytes', 0) for r in rows) if ok else None}))
sys.exit(0 if ok else 1)
