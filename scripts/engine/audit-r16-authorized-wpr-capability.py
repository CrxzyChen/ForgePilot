"""Offline audit of the owner's bounded WPR capability capture; no recording."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile
import time


def sha(path):
    digest = hashlib.sha256()
    with path.open('rb') as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b''):
            digest.update(chunk)
    return digest.hexdigest()


parser = argparse.ArgumentParser()
parser.add_argument('receipt', type=Path)
args = parser.parse_args()
root = Path(__file__).resolve().parents[2]
receipt_path = args.receipt.resolve()
base = root / 'artifacts/engine-functional/r16-authorized-wpr-capability-audit'
base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
rows = []
hashes = {}
command_record = None


def check(identity, action):
    try:
        detail = action()
        rows.append({'id': identity, 'status': 'PASS', 'detail': detail})
    except Exception as error:
        rows.append({'id': identity, 'status': 'FAIL', 'error': str(error)})


receipt = json.loads(receipt_path.read_text(encoding='utf-8-sig'))
raw = receipt_path.parent
etl = raw / 'capability.etl'
wpr = Path(os.environ['SystemRoot']) / 'System32/wpr.exe'
decoder = Path(os.environ['SystemRoot']) / 'System32/tracerpt.exe'


def sequence():
    assert receipt['identity'] == 'r16-wpr-gpu-capability/1'
    assert receipt['status'] == 'CAPABILITY_RECORDED_NOT_QUALIFIED'
    assert receipt['qualification'] == 'NOT_RUN' and receipt['reason'] is None
    instance = receipt['instance']
    assert instance.startswith('R16Capability-')
    assert len(instance.removeprefix('R16Capability-')) == 32
    int(instance.removeprefix('R16Capability-'), 16)
    expected = [
        ['-help', 'advanced'], ['-profiles'], ['-profiledetails', 'GPU'],
        ['-status'], ['-exportprofile', 'GPU', str(raw / 'installed-gpu.wprp')],
        ['-start', 'GPU', '-instancename', instance],
        ['-stop', str(etl), '-skipPdbGen', '-instancename', instance],
        ['-status', '-instancename', instance],
    ]
    commands = receipt['commands']
    assert len(commands) == len(expected)
    for index, (record, tail) in enumerate(zip(commands, expected)):
        assert record['command'] == [str(wpr), *tail], f'command {index}'
        assert record['exitCode'] == 0, f'exit {index}'
        assert record['endedUtcNs'] >= record['startedUtcNs']
        if index:
            assert record['startedUtcNs'] >= commands[index - 1]['endedUtcNs']
        assert Path(record['stdout']).resolve() == raw / f'{index}.stdout'
        assert Path(record['stderr']).resolve() == raw / f'{index}.stderr'
    assert 'WPR is not recording' in commands[3]['text']
    assert 'WPR is not recording' in commands[7]['text']
    assert receipt['finalNamedStatus'] == commands[7]
    seconds = (commands[6]['startedUtcNs'] - commands[5]['endedUtcNs']) / 1e9
    assert 5 <= seconds < 15, f'capture interval {seconds}'
    assert etl.stat().st_size > 0
    return {'commands': len(commands), 'captureSeconds': seconds,
            'etlBytes': etl.stat().st_size, 'finalSession': 'NOT_RECORDING'}


def bindings():
    assert receipt['hashes']
    bound = set()
    for label, expected in receipt['hashes'].items():
        path = Path(label)
        if not path.is_absolute():
            path = root / path
        path = path.resolve()
        assert path.is_relative_to(root) or path == wpr.resolve(), 'unexpected binding'
        actual = sha(path)
        assert actual == expected, f'hash changed: {label}'
        hashes[str(path)] = actual
        bound.add(path)
    assert etl.resolve() in bound
    assert (root / 'scripts/engine/probe-r16-wpr-gpu-capability.py').resolve() in bound
    assert (root / 'docs/testing/R16-WPR-GPU-CAPABILITY.json').resolve() in bound
    assert wpr.resolve() in bound
    return {'currentBindings': len(bound), 'etlSha256': hashes[str(etl.resolve())]}


def decode():
    global command_record
    assert all(row['status'] == 'PASS' for row in rows), 'capture audit failed'
    command = [str(decoder), str(etl), '-o', 'NUL', '-of', 'CSV',
               '-summary', str(out / 'summary.txt'),
               '-report', str(out / 'report.xml'), '-y']
    start = time.time_ns()
    completed = subprocess.run(command, capture_output=True, timeout=60,
                               cwd=out, creationflags=subprocess.CREATE_NO_WINDOW)
    (out / 'decoder.stdout').write_bytes(completed.stdout)
    (out / 'decoder.stderr').write_bytes(completed.stderr)
    command_record = {'command': command, 'startedUtcNs': start,
                      'endedUtcNs': time.time_ns(), 'exitCode': completed.returncode}
    (out / 'decoder-command.json').write_text(json.dumps(command_record, indent=2), encoding='utf8')
    assert completed.returncode == 0, f'decoder exit {completed.returncode}'
    for name in ['summary.txt', 'report.xml']:
        assert (out / name).stat().st_size > 0, f'empty {name}'
    return {'summary': str(out / 'summary.txt'), 'report': str(out / 'report.xml'),
            'limits': 'Decoder success is ETL readability only; losses, provider attribution and GPU scopes require separate analysis.'}


check('original-named-start-stop', sequence)
check('original-all-bindings', bindings)
check('installed-offline-decoder', decode)
for path in [Path(__file__), receipt_path, decoder,
             root / 'docs/testing/R16-AUTHORIZED-WPR-CAPABILITY.json']:
    hashes[str(path.resolve())] = sha(path)
artifact_hashes = {str(path): sha(path) for path in out.iterdir() if path.is_file()}
result = {'identity': 'r16-authorized-wpr-capability/1',
          'status': 'PASS' if all(row['status'] == 'PASS' for row in rows) else 'FAIL',
          'cases': rows, 'passed': sum(row['status'] == 'PASS' for row in rows),
          'failed': sum(row['status'] == 'FAIL' for row in rows),
          'originalReceipt': str(receipt_path), 'decoder': command_record,
          'executionContext': 'OWNER_REPORTED_ADMIN_TERMINAL_NOT_TOKEN_ATTESTATION',
          'qualification': 'NOT_RUN',
          'limits': 'Recorder capability only. No controlled Studio workload, GPU main-pass timing or formal R16 acceptance. Original unelevated denial retained.',
          'hashes': hashes, 'artifactHashes': artifact_hashes}
(out / 'result.json').write_text(json.dumps(result, indent=2), encoding='utf8')
print(json.dumps({'result': str(out / 'result.json'), 'status': result['status'],
                  'passed': result['passed'], 'failed': result['failed']}))
raise SystemExit(result['status'] != 'PASS')
