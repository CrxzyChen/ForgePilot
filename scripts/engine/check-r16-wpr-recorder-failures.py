"""Real recorder control flow with explicit WPR fault responses; no live WPR."""
import argparse
import contextlib
import ctypes
from ctypes import wintypes as w
import hashlib
import io
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time
from unittest.mock import patch

parser = argparse.ArgumentParser()
parser.add_argument('--baseline', action='store_true')
args = parser.parse_args()
root = Path(__file__).resolve().parents[2]
source = root / 'scripts/engine/capture-r16-studio-wpr.py'
code = source.read_bytes()
base = root / 'artifacts/engine-functional/r16-wpr-recorder-failures'
base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='baseline-' if args.baseline else 'run-', dir=base))
(out / 'recorder-source.py').write_bytes(code)
sha = lambda path: hashlib.sha256(path.read_bytes()).hexdigest()
wpr = Path(os.environ['SystemRoot']) / 'System32/wpr.exe'
kernel = ctypes.WinDLL('kernel32', use_last_error=True)
kernel.GetCurrentProcess.restype = w.HANDLE
kernel.GetProcessTimes.argtypes = [w.HANDLE, *([ctypes.POINTER(w.FILETIME)] * 4)]
times = [w.FILETIME() for _ in range(4)]
assert kernel.GetProcessTimes(kernel.GetCurrentProcess(), *(ctypes.byref(v) for v in times))
birth = str((times[0].dwHighDateTime << 32) | times[0].dwLowDateTime)
identities = [
    'start-timeout-keeps-raw-operation-and-named-cleanup',
    'stop-timeout-keeps-raw-operation-and-named-cleanup',
    'final-status-timeout-publishes-unverified-failure',
    'cancel-denied-remains-failed-and-unverified',
    'host-birth-mismatch-never-starts-recorder',
]
rows = []


for ordinal, identity in enumerate(identities):
    case = root / 'artifacts/engine-functional/r16-studio-wpr-window' / (out.name + '-' + str(ordinal))
    case.mkdir()
    control = case / 'wpr-control'
    control.mkdir()
    nonce = f'{ordinal + 1:032x}'
    instance = 'R16Studio-' + nonce
    bound = {str(source): sha(source), str(wpr): sha(wpr)}
    for index in range(10):
        path = case / f'bound-{index}.txt'
        path.write_text('FAULT_FIXTURE_ONLY', encoding='utf8')
        bound[str(path)] = sha(path)
    request = {'identity': 'r16-studio-wpr-window/1', 'nonce': nonce,
               'control': str(control), 'hashes': bound, 'toolPaths': [str(wpr)]}
    request_path = case / 'capture-request.json'
    request_path.write_text(json.dumps(request, indent=2), encoding='utf8')
    calls, active = [], [False]
    failed_final_query = [False]
    cue = {'nonce': nonce, 'pid': os.getpid(), 'birth': '0' if ordinal == 4 else birth}

    def response(command, **kwargs):
        command = list(map(str, command))
        assert command[0] == str(wpr)
        assert kwargs['capture_output'] is True and kwargs['timeout'] == 60
        tail = command[1:]
        allowed = [['-status'], ['-status', '-instancename', instance],
                   ['-start', 'GPU', '-instancename', instance],
                   ['-stop', str(control / 'studio.etl'), '-skipPdbGen', '-instancename', instance],
                   ['-cancel', '-instancename', instance]]
        assert tail in allowed, command
        calls.append({'command': command, 'response': 'MODELED_NOT_EXECUTED'})
        if tail == ['-status']:
            (control / 'start.json').write_text(json.dumps(cue), encoding='utf8')
            return subprocess.CompletedProcess(command, 0, b'WPR is not recording', b'')
        if tail[0] == '-start':
            active[0] = True
            if ordinal in [0, 3]:
                calls[-1]['injectedFault'] = 'TimeoutExpired'
                raise subprocess.TimeoutExpired(command, 60, output=b'MODELED_PARTIAL_START', stderr=b'MODELED_TIMEOUT')
            (control / 'stop.json').write_text(json.dumps(cue), encoding='utf8')
            return subprocess.CompletedProcess(command, 0, b'', b'')
        if tail[0] == '-stop':
            if ordinal == 1:
                calls[-1]['injectedFault'] = 'TimeoutExpired'
                raise subprocess.TimeoutExpired(command, 60, output=b'MODELED_PARTIAL_STOP', stderr=b'MODELED_TIMEOUT')
            active[0] = False
            (control / 'studio.etl').write_bytes(b'FAULT_INJECTION_NOT_AN_ETL')
            return subprocess.CompletedProcess(command, 0, b'MODELED_SAVE_ONLY', b'')
        if tail[0] == '-cancel':
            if ordinal == 3:
                return subprocess.CompletedProcess(command, 5, b'', b'MODELED_CANCEL_DENIED')
            active[0] = False
            return subprocess.CompletedProcess(command, 0, b'', b'')
        if ordinal == 2 and not failed_final_query[0]:
            failed_final_query[0] = True
            calls[-1]['injectedFault'] = 'TimeoutExpired'
            raise subprocess.TimeoutExpired(command, 60, output=b'MODELED_PARTIAL_QUERY', stderr=b'MODELED_TIMEOUT')
        return subprocess.CompletedProcess(command, 0,
                                           b'WPR recording is in progress' if active[0] else b'WPR is not recording', b'')

    clock = [100.0]

    def monotonic():
        clock[0] += 0.1
        return clock[0]

    stdout, stderr = io.StringIO(), io.StringIO()
    exception, exit_code = None, None
    with patch.object(sys, 'argv', [str(source), str(request_path)]), patch.object(subprocess, 'run', response), patch.object(time, 'monotonic', monotonic), patch.object(time, 'sleep', lambda _: None), contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
        try:
            exec(compile(code, str(source), 'exec'), {'__file__': str(source), '__name__': '__main__'})
        except SystemExit as error:
            exit_code = error.code
        except Exception as error:
            exception = str(error)
    observed = {'model': 'FAULT_INJECTION_ONLY_NO_WPR_EXECUTION', 'case': identity,
                'calls': calls, 'exception': exception, 'exitCode': exit_code,
                'stdout': stdout.getvalue(), 'stderr': stderr.getvalue(), 'activeModelSession': active[0],
                'sourceSha256': sha(out / 'recorder-source.py')}
    (case / 'fault-observation.json').write_text(json.dumps(observed, indent=2), encoding='utf8')
    try:
        assert exception is None, f'escaped before terminal receipt: {exception}'
        assert exit_code != 0
        result = json.loads((control / 'result.json').read_text(encoding='utf8'))
        state = json.loads((control / 'state.json').read_text(encoding='utf8'))
        assert state['state'] == 'FAILED' and result['failure']
        assert result['qualification'] == 'NOT_RUN'
        assert [r['command'] for r in result['commands']] == [r['command'] for r in calls], 'attempted operation lost from ledger'
        for row, modeled in zip(result['commands'], calls):
            assert Path(row['stdout']).is_file() and Path(row['stderr']).is_file()
            if modeled.get('injectedFault'):
                assert row['exitCode'] is None and row['timedOut'] is True
                assert b'MODELED_PARTIAL' in Path(row['stdout']).read_bytes()
        if ordinal in [0, 1]:
            assert any(c['command'][1] == '-cancel' for c in calls)
            assert active[0] is False
        if ordinal == 2:
            assert 'FINAL_STATE_UNVERIFIED' in result['failure']
        if ordinal == 3:
            assert active[0] is True and 'NAMED_CLEANUP_FAILED' in result['failure'] and 'FINAL_STATE_UNVERIFIED' in result['failure']
        if ordinal == 4:
            assert 'HOST_IDENTITY_MISMATCH' in result['failure']
            assert not any(c['command'][1] in ['-start', '-stop', '-cancel'] for c in calls)
        rows.append({'id': identity, 'status': 'PASS', 'fixture': str(case), 'actualWprCommands': 0})
    except Exception as error:
        rows.append({'id': identity, 'status': 'FAIL', 'error': str(error), 'fixture': str(case), 'actualWprCommands': 0})

inputs = [Path(__file__), source, wpr, root / 'docs/testing/R16-WPR-RECORDER-FAILURES.json']
artifacts = [out / 'recorder-source.py']
for row in rows:
    artifacts.extend(p for p in Path(row['fixture']).rglob('*') if p.is_file())
result = {'identity': 'r16-wpr-recorder-failures/1', 'status': 'PASS' if all(r['status'] == 'PASS' for r in rows) else 'FAIL',
          'baseline': args.baseline, 'passed': sum(r['status'] == 'PASS' for r in rows),
          'failed': sum(r['status'] == 'FAIL' for r in rows), 'qualification': 'NOT_RUN', 'cases': rows,
          'hashes': {str(p): sha(p) for p in inputs}, 'artifactHashes': {str(p): sha(p) for p in artifacts},
          'scope': 'Real Python recorder flow and current PID/birth with explicit subprocess faults. Zero actual WPR commands; no live cleanup,ETL,GPU or formal R16 qualification.'}
(out / 'result.json').write_text(json.dumps(result, indent=2), encoding='utf8')
print(json.dumps({'result': str(out / 'result.json'), 'status': result['status'], 'passed': result['passed'], 'failed': result['failed']}))
raise SystemExit(result['status'] != 'PASS')
