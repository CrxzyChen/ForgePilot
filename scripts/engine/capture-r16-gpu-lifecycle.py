"""Single-use bounded DxgKrnl allocation recorder; no image-wide settings."""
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
assert request_path.is_relative_to(repo / 'artifacts/engine-functional/r16-gpu-lifecycle')
request = json.loads(request_path.read_text(encoding='utf8'))
assert request['identity'] == 'r16-gpu-lifecycle-capture/1'
assert re.fullmatch('[0-9a-f]{32}', request['nonce'])
control = request_path.parent / 'control'
assert Path(request['control']).resolve() == control
wpr = Path(os.environ['SystemRoot']) / 'System32/wpr.exe'
instance = 'R16Gpu-' + request['nonce']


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
    assert Path(request['profile']).resolve() == repo / 'scripts/engine/r16-gpu-lifecycle.wprp'
    assert request['profile'] in request['hashes']
    assert request['limits'] == {'waitForWorkloadSeconds': 600, 'captureSeconds': 1200, 'commandSeconds': 90, 'fileMiB': 2048, 'buffersKiB': 128, 'buffers': 128}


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
with (control / 'claimed.json').open('x', encoding='utf8') as stream:
    json.dump({'requestSha256': sha(request_path), 'pid': os.getpid()}, stream)
records = []


def command(*tail):
    argv = [str(wpr), *map(str, tail)]
    row = {'command': argv, 'startedUnixNs': str(time.time_ns()), 'exitCode': None}
    records.append(row)
    save('commands', records)
    try:
        result = subprocess.run(argv, capture_output=True, timeout=90, creationflags=subprocess.CREATE_NO_WINDOW)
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
    while True:
        assert not (control / 'abort.json').exists(), 'WORKLOAD_ABORTED'
        if path.exists():
            break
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
started = False
stopped = False
etl = control / 'gpu-lifecycle.etl'
try:
    idle = command('-status')
    assert idle.returncode == 0 and b'WPR is not recording' in idle.stdout, 'PREEXISTING_OR_UNREADABLE_RECORDING'
    state('ARMED', requestSha256=sha(request_path), recorderBirth=recorder_birth())
    target = cue('start', request['limits']['waitForWorkloadSeconds'])
    save('target-before-enable', owned_target(target))
    # Only our nonce-named instance may be stopped/cancelled, even after a partial start failure.
    start = command('-start', request['profile'] + '!R16GpuAllocation', '-filemode', '-instancename', instance)
    assert start.returncode == 0, 'NAMED_ALLOCATION_TRACE_START_FAILED'
    started = True
    state('CAPTURING')
    end = cue('stop', request['limits']['captureSeconds'])
    assert all(end[k] == target[k] for k in ['parentPid', 'parentBirth', 'gpuPid', 'gpuBirth'])
    assert end['cycles'] == 30
    save('target-before-stop', owned_target(target))
    saved = command('-stop', etl, '-skipPdbGen', '-instancename', instance)
    assert saved.returncode == 0 and etl.is_file() and 0 < etl.stat().st_size < 2048 * 1024 * 1024, 'NAMED_ALLOCATION_SAVE_FAILED_OR_SIZE_LIMIT'
    stopped = True
    verify_inputs()
except Exception as error:
    failure = type(error).__name__ + ':' + str(error)
finally:
    try:
        final = command('-status', '-instancename', instance)
        if final.returncode == 0 and b'WPR recording is in progress' in final.stdout:
            cancel = command('-cancel', '-instancename', instance)
            assert cancel.returncode == 0, 'NAMED_CANCEL_FAILED'
            final = command('-status', '-instancename', instance)
        assert final.returncode == 0 and b'WPR is not recording' in final.stdout, 'NAMED_FINAL_STATE_UNVERIFIED'
    except Exception as error:
        failure = (failure or '') + ';' + str(error)
    success = failure is None and stopped
    result = {'identity': request['identity'], 'status': 'RECORDED_NOT_QUALIFIED' if success else 'FAILED', 'failure': failure, 'instance': instance, 'target': target, 'started': started, 'stopped': stopped, 'commands': records, 'requestSha256': sha(request_path), 'qualification': 'NOT_RUN', 'eventCoverage': 'NOT_ANALYZED', 'etlSha256': sha(etl) if etl.is_file() else None}
    save('result', result)
    state('STOPPED' if success else 'FAILED', failure=failure)
    print(json.dumps(result))
raise SystemExit(not success)
