"""Execute unchanged original cache/resource tests in separate owned processes."""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[2]
out = Path(sys.argv[1]).resolve()
assert out.is_relative_to(ROOT / 'artifacts/engine-functional/r16-original-player-cache-residency')
config = out / 'contract.json'
policy = json.loads(config.read_text(encoding='utf8'))


def digest(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


hashes = {**policy['inputs'], str(config): digest(config)}
for path, expected in hashes.items():
    assert digest(path) == expected, path
assert digest(policy['testExecutable']) == policy['testExecutableSha256']
cases = []
for i, item in enumerate(policy['cases']):
    folder = out / ('case-' + str(i))
    assert not (folder / 'stdout.txt').exists()
    env = {**os.environ, **item['environment']}
    command = [policy['testExecutable'], '--exact', item['id'], '--ignored', '--nocapture', '--test-threads=1']
    print('EXECUTE ' + item['id'], flush=True)
    with (folder / 'stdout.txt').open('wb') as stdout, (folder / 'stderr.txt').open('wb') as stderr:
        child = subprocess.Popen(command, cwd=ROOT, env=env, stdout=stdout, stderr=stderr)
        try:
            exit_code = child.wait(timeout=90)
        except subprocess.TimeoutExpired:
            child.kill()
            child.wait()
            raise
    text = (folder / 'stdout.txt').read_text(encoding='utf8')
    stderr = (folder / 'stderr.txt').read_text(encoding='utf8')
    name = item['id']
    passed = (exit_code == 0 and text.count('running 1 test') == 1
              and text.count('test ' + name + ' ... ') == 1
              and re.search(r'test result: ok\. 1 passed; 0 failed; 0 ignored; 0 measured; \d+ filtered out;', text))
    adapter = [line for line in stderr.splitlines() if line.startswith('animation-profile-adapter ')]
    assert type(item['hardwareGpu']) is bool
    if item['hardwareGpu']:
        assert adapter and all(re.search(r'device_type: (DiscreteGpu|IntegratedGpu)', line) for line in adapter)
    else:
        assert not adapter
    cases.append(dict(id=name, target='player', status='PASS' if passed else 'FAIL', pid=child.pid,
        exitCode=exit_code, command=command, selectedEnvironment=item['environment'],
        artifactDirectory=str(folder), actualAdapterRaw=adapter))
    assert passed, name
    for path, expected in hashes.items():
        assert digest(path) == expected, path
artifacts = {str(path): digest(path) for path in out.rglob('*') if path.is_file() and path.name != 'result.json'}
# Native budget cases also write files named result.json; include those in the closure.
for path in out.rglob('result.json'):
    assert path != out / 'result.json'
    artifacts[str(path)] = digest(path)
result = dict(identity=policy['identity'], status='PASS_ORIGINAL_CACHE_RESIDENCY_IDENTITIES_SCOPE',
    cases=cases, hashes=hashes, artifactHashes=artifacts, changedInputs=[], failures=[], skips=[],
    originalIgnoredLedgerPreserved=True, originalIgnoredCount=112, selectedOriginalIgnoredIdentities=len(cases),
    currentTestExecutableReused=True, productRebuilt=False, scope=policy['scope'],
    formalAdmission=False, qualification='NOT_RUN')
path = out / 'result.json'
path.write_text(json.dumps(result, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(status=result['status'], receipt=str(path), currentOriginalCases=len(cases))), flush=True)
