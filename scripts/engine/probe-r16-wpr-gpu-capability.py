"""One bounded installed-WPR capability attempt; never elevation or qualification."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile
import time
import uuid

base = Path('artifacts/engine-functional/r16-wpr-gpu-capability')
base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base)).resolve()
wpr = Path(os.environ['SystemRoot']) / 'System32/wpr.exe'
instance = 'R16Capability-' + uuid.uuid4().hex
records = []


def run(*args):
    command = [str(wpr), *map(str, args)]
    start = time.time_ns()
    completed = subprocess.run(command, capture_output=True, timeout=45,
                               creationflags=subprocess.CREATE_NO_WINDOW)
    prefix = out / str(len(records))
    stdout_path, stderr_path = str(prefix) + '.stdout', str(prefix) + '.stderr'
    Path(stdout_path).write_bytes(completed.stdout)
    Path(stderr_path).write_bytes(completed.stderr)
    output = completed.stdout.decode('utf8', errors='replace')
    records.append(dict(command=command, startedUtcNs=start,
                        endedUtcNs=time.time_ns(), exitCode=completed.returncode,
                        stdout=stdout_path, stderr=stderr_path, text=output))
    (out / 'commands.json').write_text(json.dumps(records, indent=2), encoding='utf8')
    return records[-1]


status = 'NOT_RUN'
reason = None
try:
    run('-help', 'advanced')
    run('-profiles')
    run('-profiledetails', 'GPU')
    initial = run('-status')
    assert initial['exitCode'] == 0 and 'WPR is not recording' in initial['text'], 'PREEXISTING_OR_UNREADABLE_RECORDING'
    run('-exportprofile', 'GPU', out / 'installed-gpu.wprp')
    start = run('-start', 'GPU', '-instancename', instance)
    if start['exitCode'] == 0:
        time.sleep(5)
        stop = run('-stop', out / 'capability.etl', '-skipPdbGen', '-instancename', instance)
        assert stop['exitCode'] == 0, 'NAMED_STOP_FAILED'
        status = 'CAPABILITY_RECORDED_NOT_QUALIFIED'
    else:
        reason = {'kind': 'START_REJECTED', 'exitCode': start['exitCode'], 'rawCommandIndex': len(records) - 1}
finally:
    final = run('-status', '-instancename', instance)
    if final['exitCode'] == 0 and 'WPR recording is in progress' in final['text']:
        cleanup = run('-cancel', '-instancename', instance)
        assert cleanup['exitCode'] == 0, 'NAMED_CLEANUP_FAILED'
        final = run('-status', '-instancename', instance)
    paths = [Path(__file__), Path('docs/testing/R16-WPR-GPU-CAPABILITY.json'), wpr]
    paths += [p for p in out.iterdir() if p.is_file()]
    receipt = dict(identity='r16-wpr-gpu-capability/1', status=status, reason=reason,
                   instance=instance, qualification='NOT_RUN', commands=records,
                   finalNamedStatus=final,
                   hashes={str(p): hashlib.sha256(p.read_bytes()).hexdigest() for p in paths})
    (out / 'result.json').write_text(json.dumps(receipt, indent=2), encoding='utf8')
    print(json.dumps({'result': str(out / 'result.json'), 'status': status, 'reason': reason}))
