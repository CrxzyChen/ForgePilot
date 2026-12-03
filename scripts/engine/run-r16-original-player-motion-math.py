"""Execute frozen CPU fixture identities with durable per-process receipts."""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[2]
config = Path(sys.argv[1]).resolve()
assert config.is_relative_to(ROOT / 'artifacts/engine-functional/r16-original-player-motion-math-tests')
out = config.parent
policy = json.loads(config.read_text(encoding='utf8'))


def digest(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def write(path, value):
    with path.open('x', encoding='utf8') as stream:
        stream.write(json.dumps(value, indent=2) + '\n')


hashes = {**policy['inputs'], str(config): digest(config)}
for path, expected in hashes.items():
    assert digest(path) == expected, path
assert len(policy['cases']) == 9
assert digest(policy['testExecutable']) == policy['testExecutableSha256']
reference_command = ['node', policy['referenceDriver'], str(config)]
with (out / 'reference-stdout.txt').open('xb') as stdout, (out / 'reference-stderr.txt').open('xb') as stderr:
    child = subprocess.Popen(reference_command, cwd=ROOT, stdout=stdout, stderr=stderr,
                             creationflags=subprocess.CREATE_NO_WINDOW if os.name == 'nt' else 0)
    write(out / 'reference-started.json', dict(pid=child.pid, command=reference_command))
    timed_out = False
    try:
        exit_code = child.wait(timeout=60)
    except subprocess.TimeoutExpired:
        timed_out = True
        child.kill()
        exit_code = child.wait()
write(out / 'reference-outcome.json', dict(pid=child.pid, exitCode=exit_code, timedOut=timed_out))
assert exit_code == 0 and not timed_out, 'CURRENT_TYPESCRIPT_REFERENCE_FAILED_NATIVE_NOT_STARTED'
reference = json.loads((out / 'reference-stdout.txt').read_text(encoding='utf8'))
assert reference == policy['expectedReference']
cases = []
for index, item in enumerate(policy['cases']):
    for path, expected in hashes.items():
        assert digest(path) == expected, path
    folder = out / ('case-' + str(index))
    assert folder.exists() and not (folder / 'stdout.txt').exists()
    command = [policy['testExecutable'], '--exact', item['id'], '--ignored', '--nocapture', '--test-threads=1']
    print('EXECUTE ' + item['id'], flush=True)
    with (folder / 'stdout.txt').open('xb') as stdout, (folder / 'stderr.txt').open('xb') as stderr:
        child = subprocess.Popen(command, cwd=ROOT, env={**os.environ, **item['environment']}, stdout=stdout, stderr=stderr,
                                 creationflags=subprocess.CREATE_NO_WINDOW if os.name == 'nt' else 0)
        write(out / f'case-{index}-started.json', dict(id=item['id'], pid=child.pid, command=command))
        timed_out = False
        try:
            exit_code = child.wait(timeout=90)
        except subprocess.TimeoutExpired:
            timed_out = True
            child.kill()
            exit_code = child.wait()
    text = (folder / 'stdout.txt').read_text(encoding='utf8')
    name = item['id']
    passed = (exit_code == 0 and text.count('running 1 test') == 1
              and text.count('test ' + name + ' ... ') == 1
              and re.search(r'test result: ok\. 1 passed; 0 failed; 0 ignored; 0 measured; \d+ filtered out;', text))
    changed = [path for path, expected in hashes.items() if digest(path) != expected]
    row = dict(id=name, target='player', status='PASS' if passed and not changed and not timed_out else 'FAIL',
               pid=child.pid, exitCode=exit_code, timedOut=timed_out, command=command,
               selectedEnvironment=item['environment'], artifactDirectory=str(folder), changedInputs=changed,
               processMetadata='RECORDED_BY_DURABLE_COLLECTOR', gpuOrWindowRequired=False)
    write(out / f'case-{index}.json', row)
    cases.append(row)
    print(json.dumps(dict(id=name, status=row['status'], exitCode=exit_code)), flush=True)
artifacts = {str(p): digest(p) for i in range(9) for p in (out / f'case-{i}').rglob('*') if p.is_file()}
for name in policy['expectedGeneratedFiles']:
    path = Path(name)
    if path.is_file():
        artifacts[str(path)] = digest(path)
for pattern in ('case-*.json', 'reference-*.json', 'reference-*.txt'):
    for path in out.glob(pattern):
        artifacts[str(path)] = digest(path)
result = dict(identity=policy['identity'], status='PASS_NINE_ORIGINAL_CPU_MOTION_IDENTITIES_ONLY' if all(c['status'] == 'PASS' for c in cases) else 'FAIL_ORIGINAL_CPU_MOTION_BATCH',
              cases=cases, reference=reference, hashes=hashes, artifactHashes=artifacts,
              changedInputs=sorted(set(p for c in cases for p in c['changedInputs'])),
              failures=[c['id'] for c in cases if c['status'] != 'PASS'], skips=[],
              currentTestExecutableReused=True, productRebuilt=False, originalIgnoredCount=112,
              scope=policy['scope'], formalAdmission=False, qualification='NOT_RUN')
write(out / 'result.json', result)
print(json.dumps(dict(status=result['status'], receipt=str(out / 'result.json'))), flush=True)
sys.exit(0 if all(c['status'] == 'PASS' for c in cases) else 1)
