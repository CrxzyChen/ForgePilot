"""Run frozen exact native cases with durable start and outcome receipts."""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[2]
config = Path(sys.argv[1]).resolve()
assert config.is_relative_to(ROOT / 'artifacts/engine-functional/r16-original-player-frame-tests')
policy = json.loads(config.read_text(encoding='utf8'))
out = config.parent


def digest(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def write(path, value):
    assert not path.exists(), path
    path.write_text(json.dumps(value, indent=2) + '\n', encoding='utf8')


hashes = {**policy['inputs'], str(config): digest(config)}
for path, expected in hashes.items():
    assert digest(path) == expected, path
original = policy
assert len(original['cases']) == 4
assert [c['hardwareGpu'] for c in original['cases']] == [False, False, True, True]
assert digest(original['testExecutable']) == original['testExecutableSha256']
cases = []
for index, item in enumerate(original['cases']):
    folder = out / ('case-' + str(index))
    assert folder.exists() and not (folder / 'stdout.txt').exists()
    command = [original['testExecutable'], '--exact', item['id'], '--ignored', '--nocapture', '--test-threads=1']
    print('EXECUTE ' + item['id'], flush=True)
    with (folder / 'stdout.txt').open('xb') as stdout, (folder / 'stderr.txt').open('xb') as stderr:
        child = subprocess.Popen(command, cwd=ROOT, env={**os.environ, **item['environment']}, stdout=stdout, stderr=stderr)
        write(out / f'case-{index}-started.json', dict(id=item['id'], pid=child.pid, command=command))
        timed_out = False
        try:
            exit_code = child.wait(timeout=90)
        except subprocess.TimeoutExpired:
            timed_out = True
            child.kill()
            exit_code = child.wait()
    text = (folder / 'stdout.txt').read_text(encoding='utf8')
    stderr = (folder / 'stderr.txt').read_text(encoding='utf8')
    name = item['id']
    passed = (exit_code == 0 and text.count('running 1 test') == 1
              and text.count('test ' + name + ' ... ') == 1
              and re.search(r'test result: ok\. 1 passed; 0 failed; 0 ignored; 0 measured; \d+ filtered out;', text))
    adapter = [line for line in stderr.splitlines() if line.startswith('animation-profile-adapter ')]
    assert type(item['hardwareGpu']) is bool
    adapter_ok = (bool(adapter) and all(re.search(r'device_type: (DiscreteGpu|IntegratedGpu)', line) for line in adapter)) if item['hardwareGpu'] else not adapter
    changed = [path for path, expected in hashes.items() if digest(path) != expected]
    row = dict(id=name, target='player', status='PASS' if passed and adapter_ok and not changed and not timed_out else 'FAIL',
        pid=child.pid, exitCode=exit_code, timedOut=timed_out, command=command, selectedEnvironment=item['environment'],
        artifactDirectory=str(folder), actualAdapterRaw=adapter, hardwareAdapterAccepted=adapter_ok,
        changedInputs=changed, processMetadata='RECORDED_BY_DURABLE_COLLECTOR')
    write(out / f'case-{index}.json', row)
    cases.append(row)
    print(json.dumps(dict(id=name, status=row['status'], exitCode=exit_code)), flush=True)
result = dict(identity=policy['identity'], status='PASS_FOUR_ORIGINAL_FRAME_CASES_ONLY' if all(c['status'] == 'PASS' for c in cases) else 'FAIL_CONTINUATION',
    cases=cases, hashes=hashes, artifactHashes={str(p): digest(p) for index in range(4)
        for p in (out / ('case-' + str(index))).rglob('*') if p.is_file()},
    changedInputs=sorted(set(p for c in cases for p in c['changedInputs'])),
    formalAdmission=False, qualification='NOT_RUN', productRebuilt=False, currentTestExecutableReused=True)
for path in out.glob('case-*.json'):
    result['artifactHashes'][str(path)] = digest(path)
write(out / 'result.json', result)
print(json.dumps(dict(status=result['status'], receipt=str(out / 'result.json'))), flush=True)
sys.exit(0 if all(c['status'] == 'PASS' for c in cases) else 1)
