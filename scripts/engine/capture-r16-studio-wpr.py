"""Fixed one-shot WPR recorder. Never executes request-supplied commands."""
import argparse
import ctypes
from ctypes import wintypes as w
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import time

root = Path(__file__).resolve().parents[2]
parser = argparse.ArgumentParser()
parser.add_argument('request', type=Path)
parser.add_argument('--validate-only', action='store_true')
args = parser.parse_args()
request_path = args.request.resolve()
assert request_path.is_relative_to(root / 'artifacts/engine-functional/r16-studio-wpr-window')
request = json.loads(request_path.read_text(encoding='utf8'))
assert request['identity'] == 'r16-studio-wpr-window/1'
assert re.fullmatch('[0-9a-f]{32}', request['nonce'])
control = Path(request['control']).resolve()
assert control == request_path.parent / 'wpr-control'
wpr = Path(os.environ['SystemRoot']) / 'System32/wpr.exe'
instance = 'R16Studio-' + request['nonce']
records = []


def sha(path):
    digest = hashlib.sha256()
    with path.open('rb') as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b''):
            digest.update(chunk)
    return digest.hexdigest()


def inputs():
    tools = {Path(label).resolve() for label in request['toolPaths']}
    for label, expected in request['hashes'].items():
        path = Path(label).resolve()
        assert path.is_relative_to(root) or path in tools
        assert sha(path) == expected, f'CHANGED_INPUT:{label}'
    assert str(Path(__file__).resolve()) in request['hashes']
    assert str(wpr) in request['hashes']


def save(name, value):
    path = control / name
    temporary = path.with_suffix('.tmp')
    temporary.write_text(json.dumps(value, indent=2), encoding='utf8')
    os.replace(temporary, path)


def process_birth(pid):
    kernel = ctypes.WinDLL('kernel32', use_last_error=True)
    kernel.OpenProcess.argtypes = [w.DWORD, w.BOOL, w.DWORD]
    kernel.OpenProcess.restype = w.HANDLE
    kernel.CloseHandle.argtypes = [w.HANDLE]
    kernel.GetProcessTimes.argtypes = [w.HANDLE, *([ctypes.POINTER(w.FILETIME)] * 4)]
    handle = kernel.OpenProcess(0x1000, False, pid)
    assert handle, f'PROCESS_IDENTITY_UNAVAILABLE:{ctypes.get_last_error()}'
    try:
        birth, exit_time, system, user = (w.FILETIME() for _ in range(4))
        assert kernel.GetProcessTimes(handle, ctypes.byref(birth), ctypes.byref(exit_time), ctypes.byref(system), ctypes.byref(user))
        assert (exit_time.dwHighDateTime | exit_time.dwLowDateTime) == 0
        return str((birth.dwHighDateTime << 32) | birth.dwLowDateTime)
    finally:
        kernel.CloseHandle(handle)


def command(*tail):
    index = len(records)
    row = {'command': [str(wpr), *map(str, tail)], 'startedUnixNs': str(time.time_ns()),
           'endedUnixNs': None, 'exitCode': None, 'timedOut': False, 'error': None,
           'stdout': str(control / f'{index}.stdout'), 'stderr': str(control / f'{index}.stderr')}
    records.append(row)
    Path(row['stdout']).write_bytes(b'')
    Path(row['stderr']).write_bytes(b'')
    save('commands.json', records)
    try:
        result = subprocess.run(row['command'], capture_output=True,
                                timeout=60, creationflags=subprocess.CREATE_NO_WINDOW)
        Path(row['stdout']).write_bytes(result.stdout)
        Path(row['stderr']).write_bytes(result.stderr)
        row['exitCode'] = result.returncode
        return result
    except subprocess.TimeoutExpired as error:
        row['timedOut'] = True
        row['error'] = str(error)
        Path(row['stdout']).write_bytes(error.stdout or b'')
        Path(row['stderr']).write_bytes(error.stderr or b'')
        raise
    except Exception as error:
        row['error'] = str(error)
        raise
    finally:
        row['endedUnixNs'] = str(time.time_ns())
        save('commands.json', records)


inputs()
assert len(request['hashes']) > 10
control.mkdir(exist_ok=True)
if args.validate_only:
    save('validation.json', {'status': 'PASS', 'qualification': 'NOT_RUN',
                            'requestSha256': sha(request_path), 'bindings': len(request['hashes']),
                            'scope': 'Immutable request validation only. No recorder commands.'})
    print(json.dumps({'status': 'VALIDATED_NOT_RECORDED', 'request': str(request_path)}))
    raise SystemExit(0)
assert not (control / 'state.json').exists(), 'ONE_SHOT_ALREADY_USED'
assert not (control / 'start.json').exists(), 'STALE_START_CUE'
status, failure, final = 'NOT_RUN', None, None
cue = None
try:
    idle = command('-status')
    assert idle.returncode == 0 and b'WPR is not recording' in idle.stdout, 'PREEXISTING_OR_UNREADABLE_RECORDING'
    save('state.json', {'state': 'ARMED', 'nonce': request['nonce'], 'pid': os.getpid(),
                        'birth': process_birth(os.getpid()), 'requestSha256': sha(request_path)})
    print(json.dumps({'state': 'ARMED', 'waitSecondsMax': 120,
                      'stateFile': str(control / 'state.json')}), flush=True)
    deadline = time.monotonic() + 120
    while not (control / 'start.json').exists():
        assert time.monotonic() < deadline, 'WARM_CUE_TIMEOUT'
        assert not (control / 'stop.json').exists(), 'HOST_ABORTED_BEFORE_WARM'
        time.sleep(0.1)
    cue = json.loads((control / 'start.json').read_text(encoding='utf8'))
    assert cue['nonce'] == request['nonce'] and process_birth(cue['pid']) == cue['birth'], 'HOST_IDENTITY_MISMATCH'
    inputs()
    started = command('-start', 'GPU', '-instancename', instance)
    assert started.returncode == 0, 'NAMED_START_REJECTED'
    save('state.json', {'state': 'CAPTURING', 'nonce': request['nonce'], 'host': cue,
                        'afterStartUnixNs': str(time.time_ns()), 'afterStartMonotonicNs': str(time.perf_counter_ns())})
    deadline = time.monotonic() + 30
    while not (control / 'stop.json').exists():
        assert time.monotonic() < deadline, 'MEASURED_WINDOW_TIMEOUT'
        time.sleep(0.1)
    stop = json.loads((control / 'stop.json').read_text(encoding='utf8'))
    assert stop['nonce'] == request['nonce'] and stop['pid'] == cue['pid'] and stop['birth'] == cue['birth']
    completed = command('-stop', control / 'studio.etl', '-skipPdbGen', '-instancename', instance)
    assert completed.returncode == 0 and (control / 'studio.etl').stat().st_size > 0, 'NAMED_SAVE_FAILED'
    inputs()
    status = 'RECORDED_NOT_QUALIFIED'
except Exception as error:
    failure = str(error)
finally:
    try:
        final = command('-status', '-instancename', instance)
        if final.returncode == 0 and b'WPR recording is in progress' in final.stdout:
            try:
                cleanup = command('-cancel', '-instancename', instance)
                if cleanup.returncode != 0:
                    failure = (failure or '') + ';NAMED_CLEANUP_FAILED'
            except Exception as error:
                failure = (failure or '') + ';NAMED_CLEANUP_FAILED:' + str(error)
            final = command('-status', '-instancename', instance)
    except Exception as error:
        final = None
        failure = (failure or '') + ';FINAL_QUERY_FAILED:' + str(error)
    final_verified = final is not None and final.returncode == 0 and b'WPR is not recording' in final.stdout
    if not final_verified:
        failure = (failure or '') + ';FINAL_STATE_UNVERIFIED'
    save('state.json', {'state': 'STOPPED' if failure is None else 'FAILED', 'nonce': request['nonce'], 'status': status, 'failure': failure})
    result = {'identity': request['identity'], 'status': status, 'failure': failure,
              'requestSha256': sha(request_path), 'instance': instance, 'host': cue,
              'commands': records, 'qualification': 'NOT_RUN', 'hashes': request['hashes'],
              'finalStateVerified': final_verified,
              'artifactHashes': {str(p): sha(p) for p in control.iterdir() if p.is_file()},
              'scope': 'Bounded controlled capture only; exact frame/main-pass association and budgets require separate verification.'}
    save('result.json', result)
    print(json.dumps({'result': str(control / 'result.json'), 'status': status, 'failure': failure}))
raise SystemExit(failure is not None or status != 'RECORDED_NOT_QUALIFIED')
