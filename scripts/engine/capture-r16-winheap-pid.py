"""Single-use fixed WPR recipe for one owned GPU PID; no image-name settings."""
import argparse
import ctypes
from ctypes import wintypes
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time

parser = argparse.ArgumentParser()
parser.add_argument('request', type=Path)
parser.add_argument('--validate-only', action='store_true')
args = parser.parse_args()
repo = Path(__file__).resolve().parents[2]
request_path = args.request.resolve()
assert request_path.is_relative_to(repo / 'artifacts/engine-functional/r16-winheap-pid')
request = json.loads(request_path.read_text(encoding='utf8'))
assert request['identity'] == 'r16-winheap-pid-snapshot/1'
assert re.fullmatch('[0-9a-f]{32}', request['nonce'])
control = request_path.parent / 'control'
assert Path(request['control']).resolve() == control
wpr = Path(os.environ['SystemRoot']) / 'System32/wpr.exe'
instance = 'R16Heap-' + request['nonce']


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def verify_inputs():
    allowed_tools = {Path(p).resolve() for p in request['toolPaths']}
    for name, digest in request['hashes'].items():
        path = Path(name).resolve()
        assert path.is_relative_to(repo) or path in allowed_tools
        assert sha(path) == digest, 'CHANGED_INPUT:' + name
    assert str(Path(__file__).resolve()) in request['hashes']
    assert str(wpr) in request['hashes']


def save(name, value):
    path = control / (name + '.json')
    temp = path.with_suffix('.tmp')
    temp.write_text(json.dumps(value, indent=2)+'\n', encoding='utf8')
    os.replace(temp, path)


verify_inputs()
control.mkdir(exist_ok=True)
if args.validate_only:
    print(json.dumps({'status': 'VALIDATED_NOT_CAPTURED', 'bindings': len(request['hashes']), 'requestSha256': sha(request_path)}))
    raise SystemExit(0)
assert ctypes.windll.shell32.IsUserAnAdmin(), 'WINDOWS_ELEVATED_RECORDER_TOKEN_REQUIRED'
assert not (control / 'state.json').exists(), 'REQUEST_ALREADY_USED: prepare a fresh request; do not delete old evidence'
records = []


def command(*tail):
    argv = [str(wpr), *map(str, tail)]
    row = {'command': argv, 'startedUnixNs': str(time.time_ns()), 'exitCode': None}
    records.append(row)
    save('commands', records)
    try:
        result = subprocess.run(argv, capture_output=True, timeout=60, creationflags=subprocess.CREATE_NO_WINDOW)
        row.update(exitCode=result.returncode, stdout=result.stdout.decode('utf8', 'replace'), stderr=result.stderr.decode('utf8', 'replace'))
        return result
    except Exception as error:
        row['error'] = str(error)
        raise
    finally:
        row['endedUnixNs'] = str(time.time_ns())
        save('commands', records)


def state(value, **more):
    save('state', {'state': value, 'nonce': request['nonce'], 'recorderPid': os.getpid(), **more})


def recorder_birth():
    kernel = ctypes.WinDLL('kernel32', use_last_error=True)
    kernel.GetProcessTimes.argtypes = [wintypes.HANDLE, *([ctypes.POINTER(wintypes.FILETIME)] * 4)]
    fields = [wintypes.FILETIME() for _ in range(4)]
    assert kernel.GetProcessTimes(wintypes.HANDLE(-1), *(ctypes.byref(f) for f in fields))
    return str(fields[0].dwHighDateTime << 32 | fields[0].dwLowDateTime)


def cue(name, seconds):
    deadline = time.monotonic() + seconds
    path = control / (name + '.json')
    while not path.exists():
        assert not (control / 'abort.json').exists(), 'WORKLOAD_ABORTED'
        assert time.monotonic() < deadline, 'CUE_TIMEOUT:' + name
        time.sleep(.1)
    result = json.loads(path.read_text(encoding='utf8'))
    assert result['nonce'] == request['nonce']
    return result


def owned_target(value):
    # Fixed read-only observer; rejects reused PIDs and ambiguous ancestry.
    run = subprocess.run([sys.executable, '-X', 'utf8', str(repo / 'scripts/engine/owned-process-tree.py'), str(value['parentPid']), value['parentBirth']], capture_output=True, timeout=20, creationflags=subprocess.CREATE_NO_WINDOW)
    assert run.returncode == 0, 'OWNED_TREE_UNAVAILABLE:' + run.stderr.decode('utf8', 'replace')
    observed = json.loads(run.stdout)
    assert observed['status'] == 'MEASURED'
    row = next(p for p in observed['processes'] if p['pid'] == value['gpuPid'])
    assert row['birthFileTime100ns'] == value['gpuBirth'] and row['name'].lower() == 'electron.exe'
    assert row['pid'] != value['parentPid']
    return observed


failure = None
target = None
configured = False
started = False
stopped = False
snapshots = []
try:
    idle = command('-status')
    assert idle.returncode == 0 and b'WPR is not recording' in idle.stdout, 'PREEXISTING_OR_UNREADABLE_RECORDING'
    state('ARMED', requestSha256=sha(request_path), recorderBirth=recorder_birth())
    target = cue('start', 180)
    save('target-before-enable', owned_target(target))
    # Mark attempted before command: nonzero WPR can report partial success.
    configured = True
    enable = command('-snapshotconfig', 'heap', '-pid', target['gpuPid'], 'enable')
    assert enable.returncode == 0, 'PID_SNAPSHOT_ENABLE_FAILED'
    start = command('-start', 'HeapSnapshot', '-filemode', '-instancename', instance)
    assert start.returncode == 0, 'NAMED_HEAP_TRACE_START_FAILED'
    started = True
    state('CAPTURING')
    for count in [3, 30]:
        request_cue = cue('snapshot-' + str(count), 900)
        assert all(request_cue[k] == target[k] for k in ['parentPid', 'parentBirth', 'gpuPid', 'gpuBirth'])
        save('target-snapshot-' + str(count), owned_target(target))
        captured = command('-singlesnapshot', 'heap', target['gpuPid'], '-instancename', instance)
        assert captured.returncode == 0, 'HEAP_SNAPSHOT_FAILED:' + str(count)
        snapshots.append(count)
        if count == 3:
            state('SNAPSHOT_3')
    saved = command('-stop', control / 'gpu-heap.etl', '-skipPdbGen', '-instancename', instance)
    assert saved.returncode == 0 and (control / 'gpu-heap.etl').stat().st_size > 0, 'NAMED_HEAP_SAVE_FAILED'
    stopped = True
    verify_inputs()
except Exception as error:
    failure = str(error)
finally:
    if configured and target:
        try:
            owned_target(target)
            disabled = command('-snapshotconfig', 'heap', '-pid', target['gpuPid'], 'disable')
            if disabled.returncode != 0:
                failure = (failure or '') + ';PID_SNAPSHOT_DISABLE_FAILED'
        except Exception as error:
            failure = (failure or '') + ';PID_CLEANUP_UNVERIFIED:' + str(error)
    try:
        final = command('-status', '-instancename', instance)
        if final.returncode == 0 and b'WPR recording is in progress' in final.stdout:
            cancel = command('-cancel', '-instancename', instance)
            assert cancel.returncode == 0, 'NAMED_CANCEL_FAILED'
            final = command('-status', '-instancename', instance)
        assert final.returncode == 0 and b'WPR is not recording' in final.stdout, 'NAMED_FINAL_STATE_UNVERIFIED'
    except Exception as error:
        failure = (failure or '') + ';' + str(error)
    success = failure is None and stopped and snapshots == [3, 30]
    result = {'identity': request['identity'], 'status': 'RECORDED_NOT_QUALIFIED' if success else 'FAILED', 'failure': failure, 'instance': instance, 'target': target, 'started': started, 'stopped': stopped, 'snapshots': snapshots, 'commands': records, 'requestSha256': sha(request_path), 'qualification': 'NOT_RUN'}
    save('result', result)
    state('STOPPED' if success else 'FAILED', failure=failure)
    print(json.dumps(result))
raise SystemExit(not success)
