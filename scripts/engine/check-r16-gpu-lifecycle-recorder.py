"""Exercise real recorder control flow with mocked OS commands; never start ETW."""
import contextlib
import ctypes
import hashlib
import io
import json
import os
from pathlib import Path
import runpy
import subprocess
import sys
import tempfile
import time
from unittest.mock import patch
import uuid
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[2]
ENTRY = ROOT / 'scripts/engine/capture-r16-gpu-lifecycle.py'
PROFILE = ROOT / 'scripts/engine/r16-gpu-lifecycle.wprp'
CONTRACT = ROOT / 'docs/testing/R16-GPU-LIFECYCLE-CAPTURE.json'
WPR = Path(os.environ['SystemRoot']) / 'System32/wpr.exe'
base = ROOT / 'artifacts/engine-functional/r16-gpu-lifecycle'
base.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='recorder-check-', dir=base))
contract = json.loads(CONTRACT.read_text(encoding='utf8'))
cases = []


def sha(p):
    with Path(p).open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def exercise(mode):
    directory = out / mode
    control = directory / 'control'
    control.mkdir(parents=True)
    nonce = uuid.uuid4().hex
    identity = dict(nonce=nonce, parentPid=100, parentBirth='123', gpuPid=101, gpuBirth='456')
    request = dict(identity=contract['identity'], nonce=nonce, control=str(control), profile=str(PROFILE),
                   limits=contract['limits'], toolPaths=[str(WPR)],
                   hashes={str(p): sha(p) for p in [ENTRY, PROFILE, WPR]})
    if mode == 'changed-input':
        request['hashes'][str(PROFILE)] = '0' * 64
    (directory / 'request.json').write_text(json.dumps(request), encoding='utf8')
    start = {**identity, 'nonce': '0' * 32} if mode == 'wrong-nonce' else identity
    (control / 'start.json').write_text(json.dumps(start), encoding='utf8')
    (control / 'stop.json').write_text(json.dumps({**identity, 'cycles': 30}), encoding='utf8')
    if mode == 'abort':
        (control / 'abort.json').write_text(json.dumps({'nonce': nonce}), encoding='utf8')
    if mode == 'reused-request':
        (control / 'claimed.json').write_text('old evidence', encoding='utf8')
    if mode == 'timeout':
        (control / 'start.json').unlink()
    calls = []
    recording = False

    def fake_run(argv, **kwargs):
        nonlocal recording
        calls.append(argv)
        if argv[0] == sys.executable:
            assert 'owned-process-tree.py' in argv[3]
            observed = dict(status='MEASURED', processes=[dict(pid=101, birthFileTime100ns='789' if mode == 'reused-pid' else '456', name='electron.exe')])
            return subprocess.CompletedProcess(argv, 0, json.dumps(observed).encode(), b'')
        assert argv[0] == str(WPR)
        action = argv[1]
        if action != '-status' or len(argv) > 2:
            assert argv[-2:] == ['-instancename', 'R16Gpu-' + nonce]
        if action == '-start':
            recording = True  # Simulate partial start even on failure.
            if mode == 'start-failure':
                return subprocess.CompletedProcess(argv, 1, b'partial start', b'')
        elif action == '-stop':
            if mode == 'stop-failure':
                return subprocess.CompletedProcess(argv, 1, b'failed export', b'')
            Path(argv[2]).write_bytes(b'synthetic ETL, not real evidence')
            recording = False
        elif action == '-cancel':
            recording = False
        elif action == '-status':
            active = recording or (mode == 'preexisting' and len(argv) == 2)
            return subprocess.CompletedProcess(argv, 0, b'WPR recording is in progress' if active else b'WPR is not recording', b'')
        else:
            raise AssertionError('Unexpected command: ' + repr(argv))
        return subprocess.CompletedProcess(argv, 0, b'', b'')

    clock = iter(range(0, 100000, 601))
    error = None
    code = None
    with patch.object(sys, 'argv', [str(ENTRY), str(directory / 'request.json')]), \
         patch.object(ctypes.windll.shell32, 'IsUserAnAdmin', return_value=mode != 'unelevated'), \
         patch.object(subprocess, 'run', side_effect=fake_run), \
         patch.object(time, 'monotonic', side_effect=lambda: next(clock)), \
         contextlib.redirect_stdout(io.StringIO()):
        try:
            runpy.run_path(str(ENTRY), run_name='__main__')
        except SystemExit as e:
            code = e.code
        except Exception as e:
            error = type(e).__name__ + ':' + str(e)
    if mode == 'success':
        assert code == 0 and not recording
        result = json.loads((control / 'result.json').read_text())
        assert result['status'] == 'RECORDED_NOT_QUALIFIED' and result['eventCoverage'] == 'NOT_ANALYZED'
    elif mode in ['changed-input', 'unelevated', 'reused-request']:
        assert error and not calls and not (control / 'state.json').exists()
        if mode == 'reused-request':
            assert (control / 'claimed.json').read_text() == 'old evidence'
    else:
        assert code == 1 and not recording
        result = json.loads((control / 'result.json').read_text())
        assert result['status'] == 'FAILED' and result['failure']
        if mode in ['start-failure', 'stop-failure']:
            assert sum(c[1] == '-cancel' for c in calls) == 1
        else:
            assert not any(c[1] in ['-start', '-cancel'] for c in calls)
    (directory / 'mock-commands.json').write_text(json.dumps(calls, indent=2), encoding='utf8')
    cases.append(dict(id=mode, status='PASS', scope='MOCKED_OS_ONLY', error=error))


tree = ET.parse(PROFILE)
provider = tree.find('./Profiles/EventProvider')
assert provider.attrib['Name'] == contract['provider']
assert provider.find('EventFilters').attrib['FilterIn'] == 'true'
assert [int(x.attrib['Value']) for x in provider.findall('EventFilters/EventId')] == contract['events']
assert provider.find('Keywords/Keyword').attrib['Value'] == contract['keywords']
assert not tree.findall('.//SystemProvider') and not tree.findall('.//Stacks')
size = tree.find('./Profiles/EventCollector/MaximumFileSize')
assert size.attrib == {'Value': '2048', 'FileMode': 'Sequential'}
cases.append(dict(id='exact-filter-and-noncircular-file-bound', status='PASS'))
for mode in ['success', 'start-failure', 'stop-failure', 'preexisting', 'abort', 'wrong-nonce', 'reused-pid', 'timeout', 'changed-input', 'unelevated', 'reused-request']:
    exercise(mode)
receipt = dict(status='PASS', identity='r16-gpu-lifecycle-recorder-controls/1', cases=cases,
               qualification='NOT_RUN', scope='Profile validation and mocked recorder control flow only; no live WPR start or workload.',
               hashes={str(p): sha(p) for p in [Path(__file__), ENTRY, PROFILE, CONTRACT]})
(out / 'result.json').write_text(json.dumps(receipt, indent=2) + '\n', encoding='utf8')
print(json.dumps({'status': 'PASS', 'cases': len(cases), 'result': str(out / 'result.json')}))
