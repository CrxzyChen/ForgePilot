"""Run four unchanged original ignored semantic tests with owned neutral inputs."""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[2]
out = Path(sys.argv[1]).resolve()
assert out.is_relative_to(ROOT / 'artifacts/engine-functional/r16-original-player-semantic-fixtures')
config_path = out / 'contract.json'
policy = json.loads(config_path.read_text(encoding='utf8'))


def digest(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


hashes = {**policy['inputs'], str(config_path): digest(config_path)}
for path, expected in hashes.items():
    assert digest(path) == expected, path
assert digest(policy['testExecutable']) == policy['testExecutableSha256']
assert not (out / 'reference-stdout.txt').exists()
reference = subprocess.run(['node', policy['referenceDriver'], str(config_path)], cwd=ROOT,
    capture_output=True, text=True, encoding='utf8', timeout=60)
(out / 'reference-stdout.txt').write_text(reference.stdout, encoding='utf8')
(out / 'reference-stderr.txt').write_text(reference.stderr, encoding='utf8')
assert reference.returncode == 0, 'CURRENT_TYPESCRIPT_FIXTURE_PARITY_FAILED'
reference_result = json.loads(reference.stdout)
for path, expected in hashes.items():
    assert digest(path) == expected, path
cases = []
for i, item in enumerate(policy['cases']):
    folder = out / ('case-' + str(i))
    folder.mkdir()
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
    name = item['id']
    passed = (exit_code == 0 and text.count('running 1 test') == 1
              and text.count('test ' + name + ' ... ') == 1
              and re.search(r'test result: ok\. 1 passed; 0 failed; 0 ignored; 0 measured; \d+ filtered out;', text))
    cases.append(dict(id=name, target='player', status='PASS' if passed else 'FAIL', pid=child.pid,
        exitCode=exit_code, command=command, selectedEnvironment=item['environment'], artifactDirectory=str(folder)))
    assert passed, name
    for path, expected in hashes.items():
        assert digest(path) == expected, path
artifacts = {str(path): digest(path) for path in out.rglob('*') if path.is_file() and path.name != 'result.json'}
result = dict(identity=policy['identity'], status='PASS_FOUR_ORIGINAL_IGNORED_SEMANTIC_IDENTITIES_SCOPE',
    cases=cases, reference=reference_result, hashes=hashes, artifactHashes=artifacts,
    changedInputs=[], failures=[], skips=[], originalIgnoredLedgerPreserved=True, originalIgnoredCount=112,
    selectedOriginalIgnoredIdentities=4, currentTestExecutableReused=True, productRebuilt=False,
    scope=policy['scope'], formalAdmission=False, qualification='NOT_RUN')
path = out / 'result.json'
path.write_text(json.dumps(result, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(status=result['status'], receipt=str(path), currentOriginalCases=4, currentReference=reference_result)), flush=True)
