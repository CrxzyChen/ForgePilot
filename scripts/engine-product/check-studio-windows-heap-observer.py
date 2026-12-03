"""Probe PID-scoped Windows heap observation using only an owned helper."""
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import uuid

ROOT = Path(__file__).resolve().parents[2]
out = Path(tempfile.mkdtemp(prefix='windows-heap-observer-', dir=ROOT/'artifacts/engine-product/N08'))
node = shutil.which('node')
wpr = str(Path(os.environ['SystemRoot'])/'System32/wpr.exe')
assert node and Path(wpr).is_file()
instance = 'AIGameHeapPreflight-'+uuid.uuid4().hex
commands = []


def run(args):
    try:
        result = subprocess.run(args, cwd=ROOT, capture_output=True, text=True, encoding='utf8', errors='replace', timeout=20, creationflags=subprocess.CREATE_NO_WINDOW)
        row = dict(args=args, exit=result.returncode, stdout=result.stdout, stderr=result.stderr)
    except subprocess.TimeoutExpired as error:
        row = dict(args=args, exit=None, timeout=True, error=str(error))
    commands.append(row)
    (out/'commands.json').write_text(json.dumps(commands, ensure_ascii=False, indent=2), encoding='utf8')
    return row


helper_source = "const blocks=[Buffer.alloc(2*1024*1024,7)];process.stdout.write(JSON.stringify({pid:process.pid,bytes:blocks[0].length})+'\\n');setInterval(()=>{if(blocks[0][0]!==7)process.exit(1)},1000)"
helper_file = out/'helper.cjs'
helper_file.write_text(helper_source, encoding='utf8')
helper = subprocess.Popen([node, str(helper_file)], cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.PIPE, creationflags=subprocess.CREATE_NO_WINDOW)
configured = started = False
failure = None
status = 'INCOMPLETE'
try:
    assert helper.poll() is None
    setup = run([wpr, '-snapshotconfig', 'heap', '-pid', str(helper.pid), 'enable'])
    if setup['exit'] != 0:
        failure = setup
    else:
        configured = True
        start = run([wpr, '-start', 'HeapSnapshot', '-instancename', instance])
        if start['exit'] != 0:
            failure = start
        else:
            started = True
            snapshot = run([wpr, '-singlesnapshot', 'heap', str(helper.pid)])
            stop = run([wpr, '-stop', str(out/'snapshot.etl'), 'Owned helper heap preflight', '-skipPdbGen', '-instancename', instance])
            if stop['exit'] == 0:
                started = False
            if snapshot['exit'] != 0 or stop['exit'] != 0:
                failure = snapshot if snapshot['exit'] != 0 else stop
            elif (out/'snapshot.etl').is_file() and (out/'snapshot.etl').stat().st_size > 0:
                status = 'COLLECTED_NOT_DECODED'
    if failure:
        output = (failure.get('stdout', '')+failure.get('stderr', '')).lower()
        status = 'UNAVAILABLE_PERMISSION' if any(s in output for s in ['0x80070005', '0xd0000061', 'a required privilege is not held', 'access is denied', 'access denied', '拒绝访问', 'administrator']) else 'INCOMPLETE'
finally:
    if started:
        run([wpr, '-cancel', '-instancename', instance])
    if configured and helper.poll() is None:
        run([wpr, '-snapshotconfig', 'heap', '-pid', str(helper.pid), 'disable'])
    if helper.poll() is None:
        helper.terminate()
    try:
        stdout, stderr = helper.communicate(timeout=10)
    except subprocess.TimeoutExpired:
        helper.kill()
        stdout, stderr = helper.communicate(timeout=10)
sha = lambda path: hashlib.sha256(Path(path).read_bytes()).hexdigest()
inputs = [Path(__file__).resolve(), ROOT/'docs/development/contracts/N08-WINDOWS-HEAP-OBSERVER.json', helper_file, Path(wpr), Path(node)]
result = dict(identity='windows-heap-observer/1', status=status, qualification='NOT_RUN', commands=commands, helper=dict(pid=helper.pid, exit=helper.returncode, stdout=stdout.decode('utf8', errors='replace'), stderr=stderr.decode('utf8', errors='replace'), retired=helper.poll() is not None), uniqueInstance=instance, failure=failure, hashes={str(p):sha(p) for p in inputs}, limitations=['One owned-helper capability probe; no product workload, stack decoding, memory qualification, elevation, image-name configuration or installation.'])
(out/'result.json').write_text(json.dumps(result, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
print(json.dumps(dict(result=str(out/'result.json'), status=status, commands=commands), ensure_ascii=False))
raise SystemExit(0 if status == 'COLLECTED_NOT_DECODED' else 1)
