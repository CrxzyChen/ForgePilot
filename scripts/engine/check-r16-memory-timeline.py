"""Test timeline coverage decisions and a real mid-window Win32 allocation peak."""
from copy import deepcopy
import ctypes
from ctypes import wintypes as w
import importlib.util
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import time
import traceback

spec = importlib.util.spec_from_file_location('timeline', Path(__file__).with_name('observe-r16-owned-memory-timeline.py'))
timeline = importlib.util.module_from_spec(spec)
spec.loader.exec_module(timeline)
BASE = Path('artifacts/engine-functional/r16-memory-timeline-checks')
MIB = 1048576


def wait_file(path, child=None, seconds=10):
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        if path.exists():
            try:
                return json.loads(path.read_text(encoding='utf8'))
            except json.JSONDecodeError:
                pass
        if child and child.poll() is not None:
            raise AssertionError(f'Process exited before {path}, code={child.returncode}')
        time.sleep(.02)
    raise AssertionError(f'Timed out: {path}')


def birth(pid):
    k = ctypes.WinDLL('kernel32', use_last_error=True)
    k.OpenProcess.argtypes, k.OpenProcess.restype = [w.DWORD, w.BOOL, w.DWORD], w.HANDLE
    k.GetProcessTimes.argtypes = [w.HANDLE, *([ctypes.POINTER(w.FILETIME)] * 4)]
    k.CloseHandle.argtypes = [w.HANDLE]
    handle = k.OpenProcess(0x1000, False, pid)
    assert handle
    try:
        times = [w.FILETIME() for _ in range(4)]
        assert k.GetProcessTimes(handle, *[ctypes.byref(t) for t in times])
        return str(times[0].dwHighDateTime << 32 | times[0].dwLowDateTime)
    finally:
        k.CloseHandle(handle)


def synthetic(slot, sizes=(20, 30), kind='regular'):
    processes = [{'pid': i + 1, 'birthFileTime100ns': str(i + 1), 'name': 'fixture.exe',
                  'rssBytes': size * MIB, 'privateBytes': size * MIB, 'peakRssBytes': 500 * MIB}
                 for i, size in enumerate(sizes)]
    return {'kind': kind, 'slot': slot, 'dueNs': slot * timeline.INTERVAL_NS,
            'startedNs': slot * timeline.INTERVAL_NS, 'endedNs': slot * timeline.INTERVAL_NS + 1_000_000,
            'sample': {'status': 'MEASURED', 'observation': {'rootPid': 1, 'rootBirth': '1',
                'processes': processes, 'rssBytes': sum(p['rssBytes'] for p in processes),
                'privateBytes': sum(p['privateBytes'] for p in processes)}}}


def coverage_decisions():
    baseline = [synthetic(0), synthetic(1), synthetic(2, kind='final')]
    def assess(rows, completion='EXPLICIT_STOP'):
        summary = timeline.Summary(1, '1')
        for row in rows:
            summary.add(row)
        return summary.result(completion)
    assert assess(baseline)['coverage'] == 'COMPLETE_SAMPLED_WINDOW'
    variants = {}
    missing = deepcopy(baseline); missing.pop(1); variants['omitted-slot'] = missing
    missing = deepcopy(baseline); missing[1] = {'kind': 'skipped', 'firstSlot': 1, 'count': 1}; variants['explicit-skipped-slot'] = missing
    unavailable = deepcopy(baseline); unavailable[1]['sample'] = {'status': 'NOT_RUN'}; variants['unavailable'] = unavailable
    late = deepcopy(baseline); late[1]['startedNs'] += 101_000_000; late[1]['endedNs'] += 101_000_000; variants['late'] = late
    slow = deepcopy(baseline); slow[1]['endedNs'] += 100_000_000; variants['overlong'] = slow
    replaced = deepcopy(baseline); replaced[1]['sample']['observation']['rootBirth'] = '2'; variants['root-replaced'] = replaced
    duplicate = deepcopy(baseline); duplicate[1]['slot'] = 0; variants['duplicated-slot'] = duplicate
    variants['no-final-sample'] = baseline[:-1]
    for label, rows in variants.items():
        assert assess(rows)['coverage'] == 'NOT_RUN', label
    for completion in ['TIMEOUT', 'INVALID_STOP', 'ROOT_OR_READER_UNAVAILABLE']:
        assert assess(baseline, completion)['coverage'] == 'NOT_RUN'
    return {'negativeCases': list(variants) + ['TIMEOUT', 'INVALID_STOP', 'ROOT_OR_READER_UNAVAILABLE'],
            'missingObservationsInterpolated': False, 'qualification': 'NOT_RUN'}


def non_simultaneous_peaks():
    summary = timeline.Summary(1, '1')
    for row in [synthetic(0, (100, 10)), synthetic(1, (10, 100)), synthetic(2, (10, 10), 'final')]:
        summary.add(row)
    result = summary.result('EXPLICIT_STOP')
    assert result['sampledTreeRssPeak']['bytes'] == 110 * MIB
    assert sum(p['sampledRssPeakBytes'] for p in result['processes']) == 200 * MIB
    assert sum(p['osLifetimeRssPeakBytes'] for p in result['processes']) == 1000 * MIB
    return {'actualSimultaneousPeakMiB': 110, 'invalidSumOfSampledOwnerPeaksMiB': 200,
            'invalidSumOfLifetimePeaksMiB': 1000}


def owner_generations():
    def row(pid, parent, created):
        return {'pid': pid, 'parent': parent, 'birthFileTime100ns': str(created)}
    select = timeline.native_snapshot.select_owners
    known = {}
    owners, rejected, _ = select([row(1, 0, 100), row(2, 1, 200), row(3, 2, 300), row(4, 2, 150)], 1, '100', known, 99)
    assert {p['pid'] for p in owners} == {1, 2, 3} and [p['pid'] for p in rejected] == [4]
    owners, _, orphan = select([row(1, 0, 100), row(3, 2, 300)], 1, '100', known, 99)
    assert {p['pid'] for p in owners} == {1, 3} and orphan == [3]
    select([row(1, 0, 100)], 1, '100', known, 99)
    owners, _, _ = select([row(1, 0, 100), row(3, 2, 400)], 1, '100', known, 99)
    assert {p['pid'] for p in owners} == {1}, 'Reused orphan PID must not inherit old ownership'
    for invalid in [[row(1, 0, 101)], [row(1, 0, 100), row(1, 0, 100)]]:
        try:
            select(invalid, 1, '100', {}, 99)
        except AssertionError:
            continue
        raise AssertionError('Changed or duplicate root accepted')
    return {'knownOrphanRetained': True, 'pidReuseRejected': True, 'rootIdentityAndUniquenessChecked': True}


def psapi_units(out):
    subject = subprocess.Popen([sys.executable, '-c',
        'import time; a=bytearray(16*1048576); print("ready",flush=True); time.sleep(20)'],
        stdout=subprocess.PIPE, creationflags=subprocess.CREATE_NO_WINDOW)
    try:
        assert subject.stdout.readline().strip() == b'ready'
        identity = birth(subject.pid)
        reader = timeline.Reader(subject.pid, identity)
        boundary_reader = Path(__file__).with_name('owned-process-tree.py').resolve()
        pairs = []
        for _ in range(3):
            before = reader.read()
            observed = subprocess.run([sys.executable, str(boundary_reader), str(subject.pid), identity],
                capture_output=True, timeout=10)
            after = reader.read()
            assert observed.returncode == 0 and before['status'] == after['status'] == 'MEASURED'
            boundary = json.loads(observed.stdout)
            assert boundary['status'] == 'MEASURED'
            for field in ['rssBytes', 'privateBytes']:
                readings = [before['observation'][field], boundary[field], after['observation'][field]]
                assert min(readings) >= 16 * MIB and max(readings) - min(readings) <= 256 * 1024, (field, readings)
            pairs.append({'nativeBefore': before, 'psapi': boundary, 'nativeAfter': after})
        (out / 'native-psapi-units.json').write_text(json.dumps(pairs, indent=2))
        return {'bracketedPairs': 3, 'fields': ['rssBytes', 'privateBytes'], 'units': 'bytes',
                'maximumQuiescentToleranceBytes': 256 * 1024,
                'boundaryReader': str(boundary_reader), 'boundaryReaderSha256': timeline.sha(boundary_reader)}
    finally:
        subject.terminate(); subject.wait(timeout=5)


def real_peak(out):
    fixture = out / 'fixture.py'
    fixture.write_text('''import ctypes,json,os,subprocess,sys,time
from pathlib import Path
out=Path(sys.argv[1])
def write(name,value): (out/name).write_text(json.dumps(value))
def wait(name):
 end=time.monotonic()+30
 while not (out/name).exists():
  if time.monotonic()>end: raise RuntimeError('fixture timeout '+name)
  time.sleep(.01)
write('fixture-ready.json',{'pid':os.getpid()})
wait('allocate.json')
k=ctypes.WinDLL('kernel32',use_last_error=True)
k.VirtualAlloc.argtypes=[ctypes.c_void_p,ctypes.c_size_t,ctypes.c_ulong,ctypes.c_ulong];k.VirtualAlloc.restype=ctypes.c_void_p
k.VirtualFree.argtypes=[ctypes.c_void_p,ctypes.c_size_t,ctypes.c_ulong]
size=64*1048576; pointer=k.VirtualAlloc(None,size,0x3000,4);assert pointer
child=None
try:
 ctypes.memset(pointer,37,size)
 child=subprocess.Popen([sys.executable,'-c','import time; time.sleep(30)'],creationflags=subprocess.CREATE_NO_WINDOW)
 write('allocated.json',{'bytes':size,'childPid':child.pid})
 wait('release.json')
finally:
 if child: child.terminate();child.wait(timeout=5)
 assert k.VirtualFree(pointer,0,0x8000)
write('released.json',{'bytes':size})
wait('exit.json')
''', encoding='utf8')
    subject = subprocess.Popen([sys.executable, str(fixture), str(out)], stdout=subprocess.PIPE,
                               stderr=subprocess.PIPE, creationflags=subprocess.CREATE_NO_WINDOW)
    monitor = None
    try:
        wait_file(out / 'fixture-ready.json', subject)
        identity = birth(subject.pid)
        before = timeline.Reader(subject.pid, identity).read()
        assert before['status'] == 'MEASURED'
        monitor_dir = out / 'monitor'
        monitor = subprocess.Popen([sys.executable, '-X', 'utf8', str(Path(timeline.__file__)), str(subject.pid), identity,
            str(monitor_dir), '--maximum-seconds', '20'], stdout=subprocess.PIPE, stderr=subprocess.PIPE,
            creationflags=subprocess.CREATE_NO_WINDOW)
        ready = wait_file(monitor_dir / 'ready.json', monitor)
        assert ready['status'] == 'MEASURED'
        time.sleep(.4)
        (out / 'allocate.json').write_text('{}')
        allocated = wait_file(out / 'allocated.json', subject)
        time.sleep(.8)
        (out / 'release.json').write_text('{}')
        wait_file(out / 'released.json', subject)
        time.sleep(.5)
        after = timeline.Reader(subject.pid, identity).read()
        assert after['status'] == 'MEASURED'
        (monitor_dir / 'stop.json').write_text(json.dumps({'identity': timeline.IDENTITY, 'rootPid': subject.pid, 'rootBirth': identity}))
        stdout, stderr = monitor.communicate(timeout=10)
        (out / 'monitor-process.json').write_text(json.dumps({'exitCode': monitor.returncode,
            'stdout': stdout.decode(), 'stderr': stderr.decode()}, indent=2))
        result = json.loads((monitor_dir / 'final.json').read_text())
        assert monitor.returncode == 0 and result['coverage'] == 'COMPLETE_SAMPLED_WINDOW', result
        rows = [json.loads(line) for line in (monitor_dir / 'samples.jsonl').read_text().splitlines()]
        valid = [r['sample']['observation'] for r in rows if r['kind'] != 'skipped' and r['sample']['status'] == 'MEASURED']
        peak = result['sampledTreeRssPeak']['bytes']
        low = max(before['observation']['rssBytes'], after['observation']['rssBytes'])
        assert peak - low >= 48 * MIB, (peak, low)
        assert any(p['pid'] == allocated['childPid'] for sample in valid for p in sample['processes'])
        assert all(p['pid'] != allocated['childPid'] for p in valid[-1]['processes'])
        # Independent replay verifies that streaming summaries did not omit raw peaks.
        assert peak == max(sample['rssBytes'] for sample in valid)
        assert result['sampledTreePrivateCommitPeak']['bytes'] == max(sample['privateBytes'] for sample in valid)
        (out / 'boundary-control.json').write_text(json.dumps({'before': before, 'after': after}, indent=2))
        return {'samples': len(valid), 'betweenBoundaryExcessMiB': (peak - low) / MIB,
                'childPid': allocated['childPid'], 'childObservedAndRetired': True,
                'observerCpuMs': result['observerCpuMs'], 'elapsedMs': result['elapsedMs'],
                'maximumObservationDurationMs': result['maximumObservationDurationMs'], 'monitor': str(monitor_dir / 'final.json')}
    finally:
        if monitor and monitor.poll() is None:
            monitor.terminate(); monitor.wait(timeout=5)
        (out / 'exit.json').write_text('{}')
        try:
            stdout, stderr = subject.communicate(timeout=5)
        except subprocess.TimeoutExpired:
            subject.terminate(); stdout, stderr = subject.communicate(timeout=5)
        (out / 'fixture-process.json').write_text(json.dumps({'exitCode': subject.returncode,
            'stdout': stdout.decode(), 'stderr': stderr.decode()}, indent=2))


def wrong_birth(out):
    subject = subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(20)'], creationflags=subprocess.CREATE_NO_WINDOW)
    try:
        identity = str(int(birth(subject.pid)) + 1)
        monitored = out / 'wrong-birth'
        run = subprocess.run([sys.executable, '-X', 'utf8', str(Path(timeline.__file__)), str(subject.pid), identity,
            str(monitored), '--maximum-seconds', '2'], capture_output=True, timeout=10)
        result = json.loads((monitored / 'final.json').read_text())
        assert run.returncode == 1 and result['coverage'] == 'NOT_RUN' and result['completeSamples'] == 0
        assert result['sampledTreeRssPeak'] is None
        return {'completedSamples': 0, 'coverage': 'NOT_RUN', 'monitor': str(monitored / 'final.json')}
    finally:
        subject.terminate(); subject.wait(timeout=5)


def main():
    BASE.mkdir(parents=True, exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix='run-', dir=BASE)).resolve()
    cases = []
    for name, action in [('coverage-and-eleven-rejection-controls', coverage_decisions),
                         ('separate-owner-peaks-never-summed', non_simultaneous_peaks),
                         ('known-orphan-root-and-pid-generation-ownership', owner_generations),
                         ('native-counter-byte-units-agree-with-independent-psapi', lambda: psapi_units(out)),
                         ('actual-between-boundary-peak-child-retirement-and-raw-replay', lambda: real_peak(out)),
                         ('actual-wrong-birth-rejected', lambda: wrong_birth(out))]:
        try:
            cases.append({'id': name, 'status': 'PASS', 'details': action()})
        except Exception:
            cases.append({'id': name, 'status': 'FAIL', 'error': traceback.format_exc()})
    result = {'identity': 'r16-memory-timeline-checks/1', 'status': 'PASS' if all(c['status'] == 'PASS' for c in cases) else 'FAIL',
              'cases': cases, 'failures': [c for c in cases if c['status'] == 'FAIL'], 'skips': [], 'qualification': 'NOT_RUN',
              'hashes': {str(p): timeline.sha(p) for p in [Path(__file__).resolve(), Path(timeline.__file__), timeline.READER,
                  timeline.CONTRACT, Path(__file__).with_name('owned-process-tree.py').resolve()]},
              'artifactHashes': {str(p): timeline.sha(p) for p in out.rglob('*') if p.is_file()}}
    (out / 'result.json').write_text(json.dumps(result, indent=2) + '\n', encoding='utf8')
    print(json.dumps({'output': str(out), 'status': result['status'], 'cases': len(cases), 'failures': result['failures']}))
    return int(result['status'] != 'PASS')


if __name__ == '__main__':
    raise SystemExit(main())
