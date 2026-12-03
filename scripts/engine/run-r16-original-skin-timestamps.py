"""Collect the exact original test and its producer report without changing test instrumentation."""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[2]
config = Path(sys.argv[1]).resolve()
assert config.is_relative_to(ROOT / 'artifacts/engine-functional/r16-original-skin-timestamps')
out = config.parent
policy = json.loads(config.read_text(encoding='utf8'))


def digest(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def write(path, value):
    with Path(path).open('x', encoding='utf8') as stream:
        json.dump(value, stream, indent=2)


hashes = {**policy['inputs'], str(config): digest(config)}
for p, h in hashes.items():
    assert digest(p) == h, p
assert digest(policy['testExecutable']) == policy['testExecutableSha256']
assert not (out / 'native-output').exists()
temporary = out / 'temporary'
temporary.mkdir()
selected = {**policy['environment'], 'TEMP': str(temporary), 'TMP': str(temporary)}
environment = {k: v for k, v in os.environ.items() if k not in policy['removedEnvironment'] and not k.startswith('AIGAME_')}
name = policy['id']
command = [policy['testExecutable'], '--exact', name, '--ignored', '--nocapture', '--test-threads=1']
with (out / 'stdout.txt').open('xb') as stdout, (out / 'stderr.txt').open('xb') as stderr:
    child = subprocess.Popen(command, cwd=ROOT, env={**environment, **selected}, stdout=stdout, stderr=stderr,
                             creationflags=subprocess.CREATE_NO_WINDOW if os.name == 'nt' else 0)
    write(out / 'started.json', dict(id=name, pid=child.pid, command=command))
    timed_out = False
    try:
        exit_code = child.wait(timeout=180)
    except subprocess.TimeoutExpired:
        timed_out = True
        child.kill()
        exit_code = child.wait()
text = (out / 'stdout.txt').read_text(encoding='utf8')
passed = (exit_code == 0 and text.count('running 1 test') == 1 and text.count('test ' + name + ' ... ') == 1
          and re.search(r'test result: ok\. 1 passed; 0 failed; 0 ignored; 0 measured; \d+ filtered out;', text))
changed = [p for p, h in hashes.items() if digest(p) != h]
case = dict(id=name, target='player', status='PASS' if passed and not timed_out and not changed else 'FAIL',
            nativeHarnessStatus='PASS' if passed else 'FAIL', pid=child.pid, exitCode=exit_code, timedOut=timed_out,
            command=command, selectedEnvironment=selected, processMetadata='RECORDED_BY_DURABLE_COLLECTOR', changedInputs=changed)
write(out / 'case.json', case)
artifact_hashes = {str(p): digest(p) for p in [out / 'started.json', out / 'case.json', out / 'stdout.txt', out / 'stderr.txt']}
for p in (out / 'native-output').glob('*'):
    assert p.is_file() and not p.is_symlink()
    artifact_hashes[str(p)] = digest(p)
result = dict(identity=policy['identity'], status='PASS_ORIGINAL_SKIN_TIMESTAMP_HARNESS_ONLY' if case['status'] == 'PASS' else 'FAIL_ORIGINAL_SKIN_TIMESTAMP_HARNESS',
              cases=[case], hashes=hashes, artifactHashes=artifact_hashes, changedInputs=changed,
              failures=[] if case['status'] == 'PASS' else [name], skips=[], formalAdmission=False,
              qualification='NOT_RUN', productRebuilt=False, currentTestExecutableReused=True, scope=policy['scope'])
write(out / 'result.json', result)
print(json.dumps(dict(status=result['status'], receipt=str(out / 'result.json'), pid=child.pid, exitCode=exit_code)), flush=True)
sys.exit(0 if case['status'] == 'PASS' else 1)
