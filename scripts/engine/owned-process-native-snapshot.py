"""x64 Windows owned process memory from one SystemProcessInformation buffer.

No second enumeration or per-process memory-read join. This is a finite native
query window, not a claim of an instantaneous or continuous physical RAM total.
"""
import ctypes
from ctypes import wintypes as w
import os
import time


class UnicodeString(ctypes.Structure):
    _fields_ = [('length', w.USHORT), ('maximum', w.USHORT), ('buffer', ctypes.c_void_p)]


class ProcessInformation(ctypes.Structure):
    _fields_ = [('next', w.ULONG), ('threads', w.ULONG), ('privateWorkingSet', ctypes.c_longlong),
        ('hardFaults', w.ULONG), ('highWaterThreads', w.ULONG), ('cycles', ctypes.c_ulonglong),
        ('created', ctypes.c_longlong), ('user', ctypes.c_longlong), ('kernel', ctypes.c_longlong),
        ('image', UnicodeString), ('priority', w.LONG), ('pid', ctypes.c_void_p), ('parent', ctypes.c_void_p),
        ('handles', w.ULONG), ('session', w.ULONG), ('key', ctypes.c_size_t),
        ('peakVirtual', ctypes.c_size_t), ('virtual', ctypes.c_size_t), ('pageFaults', w.ULONG),
        ('peakRss', ctypes.c_size_t), ('rss', ctypes.c_size_t), ('peakPaged', ctypes.c_size_t),
        ('paged', ctypes.c_size_t), ('peakNonpaged', ctypes.c_size_t), ('nonpaged', ctypes.c_size_t),
        ('pagefile', ctypes.c_size_t), ('peakPagefile', ctypes.c_size_t), ('private', ctypes.c_size_t),
        ('ioCounters', ctypes.c_longlong * 6)]


def select_owners(entries, root_pid, root_birth, known, excluded_pid):
    by_pid = {r['pid']: r for r in entries}
    assert len(by_pid) == len(entries), 'DUPLICATE_SNAPSHOT_PID'
    assert root_pid in by_pid and by_pid[root_pid]['birthFileTime100ns'] == root_birth, 'ROOT_IDENTITY_UNAVAILABLE'
    selected = {root_pid}
    inherited = []
    for pid, previous in known.items():
        current = by_pid.get(pid)
        if current and current['birthFileTime100ns'] == previous['birthFileTime100ns']:
            assert current['parent'] == previous['parent'], 'KNOWN_OWNER_PARENT_CHANGED'
            selected.add(pid)
            if pid != root_pid and current['parent'] not in by_pid:
                inherited.append(pid)
    rejected = {}
    for _ in range(128):
        added = set()
        for row in entries:
            if row['pid'] in selected or row['pid'] == excluded_pid or row['parent'] not in selected:
                continue
            parent = by_pid[row['parent']]
            if int(row['birthFileTime100ns']) < int(parent['birthFileTime100ns']):
                rejected[row['pid']] = {**row, 'reason': 'PARENT_PID_REUSED'}
            else:
                added.add(row['pid'])
        if not added:
            break
        selected |= added
    else:
        raise AssertionError('ANCESTRY_DEPTH_EXCEEDED')
    assert len(selected) <= 128, 'LIVE_OWNER_CAPACITY'
    owners = [r for r in entries if r['pid'] in selected]
    # Only retain live identities: once absent, an old PID cannot seed a later owner.
    known.clear()
    known.update((r['pid'], {'parent': r['parent'], 'birthFileTime100ns': r['birthFileTime100ns']}) for r in owners)
    return owners, list(rejected.values()), inherited


class NativeSnapshotReader:
    def __init__(self, pid, birth):
        assert ctypes.sizeof(ctypes.c_void_p) == 8, 'NATIVE_LAYOUT_REQUIRES_X64'
        assert ctypes.sizeof(ProcessInformation) == 256
        assert {field: getattr(ProcessInformation, field).offset for field in
            ['created', 'pid', 'parent', 'peakRss', 'rss', 'private']} == {
                'created': 32, 'pid': 80, 'parent': 88, 'peakRss': 136, 'rss': 144, 'private': 200}
        self.pid, self.birth, self.known = pid, birth, {}
        self.native = ctypes.WinDLL('ntdll', use_last_error=True)
        self.query = self.native.NtQuerySystemInformation
        self.query.argtypes = [w.ULONG, ctypes.c_void_p, w.ULONG, ctypes.POINTER(w.ULONG)]
        self.query.restype = w.LONG
        self.buffer = ctypes.create_string_buffer(1024 * 1024)

    def read(self):
        started, before = time.perf_counter_ns(), time.time_ns()
        try:
            for attempt in range(8):
                used = w.ULONG()
                status = self.query(5, self.buffer, len(self.buffer), ctypes.byref(used))
                if status == 0:
                    break
                assert status & 0xffffffff == 0xc0000004, f'NATIVE_QUERY_STATUS:{status & 0xffffffff:x}'
                size = max(len(self.buffer) * 2, used.value)
                assert size <= 32 * 1024 * 1024, 'NATIVE_SNAPSHOT_CAPACITY'
                self.buffer = ctypes.create_string_buffer(size)
            else:
                raise AssertionError('NATIVE_SNAPSHOT_UNSTABLE')
            assert 256 <= used.value <= len(self.buffer)
            entries, offset = [], 0
            address = ctypes.addressof(self.buffer)
            while True:
                assert offset + 256 <= used.value, 'TRUNCATED_PROCESS_ROW'
                raw = ProcessInformation.from_buffer(self.buffer, offset)
                name = ''
                if raw.image.length:
                    start = raw.image.buffer - address
                    assert raw.image.length % 2 == 0 and 0 <= start <= start + raw.image.length <= used.value
                    name = bytes(self.buffer[start:start + raw.image.length]).decode('utf-16-le')
                entries.append({'pid': raw.pid or 0, 'parent': raw.parent or 0, 'name': name,
                    'snapshotBirth': str(raw.created), 'birthFileTime100ns': str(raw.created),
                    'status': 'MEASURED', 'rssBytes': raw.rss, 'peakRssBytes': raw.peakRss,
                    'privateBytes': raw.private, 'cpuMs': (raw.user + raw.kernel) / 10000})
                if raw.next == 0:
                    break
                assert raw.next >= 256 and raw.next % 8 == 0, 'INVALID_PROCESS_ROW_OFFSET'
                offset += raw.next
            selected, rejected, inherited = select_owners(entries, self.pid, self.birth, self.known, os.getpid())
            assert all(int(p['birthFileTime100ns']) > 0 and p['peakRssBytes'] >= p['rssBytes'] for p in selected)
            result = {'version': 'owned-process-native-snapshot/1', 'status': 'MEASURED',
                'rootPid': self.pid, 'rootBirth': self.birth, 'excludedObserverPid': os.getpid(),
                'beforeUnixNs': str(before), 'afterUnixNs': str(time.time_ns()),
                'observerMs': (time.perf_counter_ns() - started) / 1e6,
                'queryAttempts': attempt + 1, 'snapshotBytes': used.value,
                'processes': selected, 'rejectedAncestry': rejected, 'uncertainAncestry': [],
                'previouslyObservedOrphanOwners': inherited,
                'rssBytes': sum(p['rssBytes'] for p in selected), 'privateBytes': sum(p['privateBytes'] for p in selected)}
            return {'status': 'MEASURED', 'observation': result}
        except Exception as error:
            return {'status': 'NOT_RUN', 'error': repr(error), 'beforeUnixNs': str(before),
                    'afterUnixNs': str(time.time_ns())}
