"""Version2 offline deadline;all original trace/sample assertions preserved."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
import sys
import time

root = Path(__file__).resolve().parents[2]
parser = argparse.ArgumentParser()
parser.add_argument('request', type=Path)
args = parser.parse_args()
request_path = args.request.resolve()
prepared = request_path.parent
request = json.loads(request_path.read_text(encoding='utf8'))
control = Path(request['control'])
receipt_path = control / 'result.json'
receipt = json.loads(receipt_path.read_text(encoding='utf8'))
etl = control / 'studio.etl'
base = root / 'artifacts/engine-functional/r16-controlled-etl-integrity'
base.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
rows, hashes, artifact_changes = [], {}, []

def sha(path):
    digest = hashlib.sha256()
    with Path(path).open('rb') as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b''):
            digest.update(chunk)
    return digest.hexdigest()

def bind(path):
    hashes[str(Path(path).resolve())] = sha(path)

def check(identity, action):
    try:
        rows.append({'id': identity, 'status': 'PASS', 'detail': action()})
    except Exception as error:
        rows.append({'id': identity, 'status': 'FAIL', 'error': str(error)})

def sequence():
    assert receipt['identity'] == request['identity'] == 'r16-studio-wpr-window/1'
    assert receipt['status'] == 'RECORDED_NOT_QUALIFIED'
    assert receipt['failure'] is None and receipt['finalStateVerified']
    assert receipt['requestSha256'] == sha(request_path)
    assert receipt['hashes'] == request['hashes']
    for path, expected in request['hashes'].items():
        bind(path)
        assert hashes[str(Path(path).resolve())] == expected, path
    for label, expected in receipt['artifactHashes'].items():
        path = Path(label)
        actual = sha(path)
        if actual != expected:
            assert path == control / 'recorder.stdout', label
            lines = path.read_bytes().splitlines(keepends=True)
            assert len(lines) == 2 and hashlib.sha256(lines[0]).hexdigest() == expected
            appended = json.loads(lines[1])
            assert appended == {'result': str(receipt_path), 'status': receipt['status'], 'failure': receipt['failure']}
            artifact_changes.append({'path': label, 'originalWholeFileHashCurrent': False,
                                     'originalPrefixSha256': expected, 'finalWholeFileSha256': actual,
                                     'change': 'Exact final-result JSON appended after receipt creation'})
        bind(path)
    instance = 'R16Studio-' + request['nonce']
    assert receipt['instance'] == instance
    wpr = str(Path(os.environ['SystemRoot']) / 'System32/wpr.exe')
    tails = [['-status'], ['-start', 'GPU', '-instancename', instance],
             ['-stop', str(etl), '-skipPdbGen', '-instancename', instance],
             ['-status', '-instancename', instance]]
    assert len(receipt['commands']) == 4
    for index, (row, tail) in enumerate(zip(receipt['commands'], tails)):
        assert row['command'] == [wpr, *tail]
        assert row['exitCode'] == 0 and not row['timedOut'] and row['error'] is None
        assert int(row['endedUnixNs']) >= int(row['startedUnixNs'])
        if index:
            assert int(row['startedUnixNs']) >= int(receipt['commands'][index-1]['endedUnixNs'])
        assert Path(row['stdout']) == control / f'{index}.stdout'
        assert Path(row['stderr']) == control / f'{index}.stderr'
    assert b'WPR is not recording' in (control / '0.stdout').read_bytes()
    assert b'WPR is not recording' in (control / '3.stdout').read_bytes()
    capture_seconds = (int(receipt['commands'][2]['startedUnixNs'])-int(receipt['commands'][1]['endedUnixNs']))/1e9
    assert 0 < capture_seconds <= 30
    return {'captureSeconds': capture_seconds, 'etlBytes': etl.stat().st_size,
            'etlSha256': sha(etl), 'commands': 4, 'finalNamedStatus': 'NOT_RECORDING',
            'postReceiptArtifactChanges': artifact_changes}

def samples():
    host = json.loads((prepared / 'result.json').read_text(encoding='utf8'))
    assert host['status'] == 'FAIL' and host['qualification'] == 'NOT_RUN'
    assert len(host['errors']) == 2
    assert 'WPR_STATE_TIMEOUT:STOPPED' in host['errors'][0]
    assert host['errors'][1] == 'RangeError: Invalid string length'
    start, stop = [json.loads((control / (name + '.json')).read_text(encoding='utf8')) for name in ['start','stop']]
    assert start == receipt['host']
    for key in ['nonce','pid','birth']:
        assert start[key] == stop[key]
    assert start['nonce'] == request['nonce']
    assert int(host['initialTree']['rootBirth']) == int(start['birth'])
    assert host['initialTree']['rootPid'] == start['pid']
    details = {}
    for key, minimum in [('warm',120),('measured',600)]:
        block = json.loads((prepared / (key + '.json')).read_text(encoding='utf8'))
        assert block == host[key]
        assert block['lastTick']-block['firstTick'] >= minimum and len(block['rows']) >= minimum
        for sample in block['rows']:
            assert sample['nodes'] == 24 and sample['dpi'] == 1
            assert sample['viewport'] == [1280,720] and sample['errors'] == []
            assert sample['audio']['starts'] == sample['audio']['liveCursors'] == 32
            assert sample['audio']['stops'] == 0 and sample['audio']['decodes'] == 4
            assert len(sample['audio']['contexts']) == 1
            assert re.fullmatch(r'当前 Tick \d+', sample['text'])
        details[key] = {'callbacks': len(block['rows']), 'ticks': block['lastTick']-block['firstTick']}
        bind(prepared / (key + '.json'))
    for path in [prepared/'result.json', prepared/'capture-process.json', prepared/'recorder-live.json', control/'start.json', control/'stop.json']:
        bind(path)
    return {**details, 'hostStatus': 'FAIL', 'errorsPreserved': host['errors'],
            'finalHostAssertionsExecuted': False, 'completedFrames': 'NOT_RUN'}

def decode():
    assert all(row['status'] == 'PASS' for row in rows), 'INPUT_AUDIT_FAILED'
    tool = Path(os.environ['SystemRoot']) / 'System32/tracerpt.exe'
    command = [str(tool), str(etl), '-o', 'NUL', '-of', 'CSV',
               '-summary', str(out/'summary.txt'), '-report', str(out/'report.xml'), '-y']
    start = time.time_ns()
    row = {'command': command, 'startedUnixNs': str(start), 'endedUnixNs': None, 'exitCode': None, 'timedOut': False}
    try:
        child = subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                                 cwd=out, creationflags=subprocess.CREATE_NO_WINDOW)
        deadline = time.monotonic() + 120
        watch_request = root / 'artifacts/engine-functional/r16-studio-wpr-window/export-retry-r5oqehkr/capture-request.json'
        watch = json.loads(watch_request.read_text(encoding='utf8'))
        while True:
            try:
                stdout, stderr = child.communicate(timeout=min(5, max(0.1, deadline-time.monotonic())))
                process = subprocess.CompletedProcess(command, child.returncode, stdout, stderr)
                break
            except subprocess.TimeoutExpired:
                if time.monotonic() >= deadline:
                    child.kill()
                    stdout, stderr = child.communicate(timeout=15)
                    raise subprocess.TimeoutExpired(command, 120, output=stdout, stderr=stderr)
                state_path = Path(watch['control']) / 'state.json'
                if not state_path.exists():
                    continue
                state = json.loads(state_path.read_text(encoding='utf8'))
                if state.get('state') != 'ARMED' or state.get('nonce') != watch['nonce'] or state.get('requestSha256') != sha(watch_request):
                    continue
                identity = subprocess.run([sys.executable, str(root/'scripts/engine/probe-r16-process-identity.py'),
                                           str(state['pid']), state['birth']], capture_output=True, timeout=15)
                if identity.returncode != 0:
                    continue
                observed = json.loads(identity.stdout)
                if observed['status'] != 'IDENTITY_VERIFIED':
                    continue
                row['interruptedForActualCapture'] = observed
                child.kill()
                stdout, stderr = child.communicate(timeout=15)
                (out/'decoder.stdout').write_bytes(stdout)
                (out/'decoder.stderr').write_bytes(stderr)
                raise RuntimeError('NOT_RUN:OFFLINE_DECODE_INTERRUPTED_BEFORE_FRESH_CAPTURE')
        (out/'decoder.stdout').write_bytes(process.stdout)
        (out/'decoder.stderr').write_bytes(process.stderr)
        row['exitCode'] = process.returncode
        assert process.returncode == 0, f'DECODER_EXIT:{process.returncode}'
    except subprocess.TimeoutExpired as error:
        row['timedOut'] = True
        (out/'decoder.stdout').write_bytes(error.stdout or b'')
        (out/'decoder.stderr').write_bytes(error.stderr or b'')
        raise
    except Exception as error:
        row['error'] = str(error)
        raise
    finally:
        if 'child' in locals() and child.poll() is None:
            child.kill()
            stdout, stderr = child.communicate(timeout=15)
            (out/'decoder.stdout').write_bytes(stdout)
            (out/'decoder.stderr').write_bytes(stderr)
        row['endedUnixNs'] = str(time.time_ns())
        (out/'decoder-command.json').write_text(json.dumps(row,indent=2),encoding='utf8')
        bind(tool)
    summary = (out/'summary.txt').read_text(encoding='utf-8-sig')
    lost = re.search(r'Total Events\s+Lost\s+(\d+)', summary)
    buffers = re.search(r'Total Buffers\s+Lost\s+(\d+)', summary)
    assert lost and int(lost[1]) == 0, f'EVENT_LOSS:{lost.group(1) if lost else "UNAVAILABLE"}'
    assert buffers and int(buffers[1]) == 0, f'BUFFER_LOSS:{buffers.group(1) if buffers else "UNAVAILABLE"}'
    assert (out/'report.xml').stat().st_size > 0
    return {'lostEvents': int(lost[1]), 'lostBuffers': int(buffers[1]),
            'summary': str(out/'summary.txt'), 'report': str(out/'report.xml')}

check('exact-request-and-named-recorder-sequence', sequence)
check('complete-neutral-samples-with-host-failures-preserved', samples)
check('installed-tracerpt-readability-and-loss-report', decode)
for path in [Path(__file__), request_path, receipt_path, root/'docs/testing/R16-CONTROLLED-ETL-INTEGRITY-V2.json']:
    bind(path)
result = {'identity': 'r16-controlled-etl-integrity/2', 'status': 'PASS' if all(r['status']=='PASS' for r in rows) else 'FAIL',
          'cases': rows, 'passed': sum(r['status']=='PASS' for r in rows), 'failed': sum(r['status']=='FAIL' for r in rows),
          'qualification': 'NOT_RUN', 'hashes': hashes,
          'artifactHashes': {str(p):sha(p) for p in out.iterdir() if p.is_file()},
          'scope': 'Independent retained ETL integrity only; original host remains FAIL and all formal timing/frame/retirement qualification is unavailable.'}
(out/'result.json').write_text(json.dumps(result,indent=2),encoding='utf8')
print(json.dumps({'status':result['status'],'passed':result['passed'],'failed':result['failed'],'result':str(out/'result.json')}))
raise SystemExit(result['status'] != 'PASS')
