"""Execute one original ignored Rust identity; do not alter the historical ledger."""
import hashlib
import json
from pathlib import Path
import re
import shutil
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[2]
out = Path(sys.argv[1]).resolve()
assert out.is_relative_to(ROOT / 'artifacts/engine-functional/r16-original-ignored-audio-device')
config_path = out / 'contract.json'
policy = json.loads(config_path.read_text(encoding='utf8'))


def digest(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


hashes = {**policy['inputs'], str(config_path): digest(config_path)}
for path, expected in hashes.items():
    assert digest(path) == expected, path
assert not (out / 'build-stdout.jsonl').exists()
print('BUILD_CURRENT_ORIGINAL_TEST_TARGET', flush=True)
with (out / 'build-stdout.jsonl').open('wb') as stdout, (out / 'build-stderr.txt').open('wb') as stderr:
    built = subprocess.run(policy['cargoBuildCommand'], cwd=ROOT, stdout=stdout, stderr=stderr)
(out / 'build-result.json').write_text(json.dumps(dict(command=policy['cargoBuildCommand'], exitCode=built.returncode)), encoding='utf8')
assert built.returncode == 0, 'CURRENT_CARGO_TEST_BUILD_FAILED'
artifacts = [json.loads(line) for line in (out / 'build-stdout.jsonl').read_text(encoding='utf8').splitlines()]
executables = [row['executable'] for row in artifacts if row.get('reason') == 'compiler-artifact'
               and row['target']['name'] == 'ai-game-player' and row['profile']['test'] and row.get('executable')]
assert len(executables) == 1
executable = Path(executables[0])
snapshot = out / 'current-test-target.exe'
shutil.copyfile(executable, snapshot)
assert digest(executable) == digest(snapshot)
for path, expected in hashes.items():
    assert digest(path) == expected, path
binding = dict(executable=str(executable), snapshot=str(snapshot), sha256=digest(executable),
               command=[str(snapshot), *policy['testArguments']], sourceHashes=hashes,
               status='FROZEN_AFTER_BUILD_BEFORE_ORIGINAL_TEST_EXECUTION')
binding_path = out / 'test-binding.json'
binding_path.write_text(json.dumps(binding, indent=2) + '\n', encoding='utf8')
print('EXECUTE_EXACT_ORIGINAL_IGNORED_DEVICE_TEST', flush=True)
with (out / 'test-stdout.txt').open('wb') as stdout, (out / 'test-stderr.txt').open('wb') as stderr:
    test = subprocess.run(binding['command'], cwd=ROOT, stdout=stdout, stderr=stderr, timeout=30)
text = (out / 'test-stdout.txt').read_text(encoding='utf8')
passed = (test.returncode == 0 and text.count('running 1 test') == 1
          and text.count('test ' + policy['originalCase'] + ' ... ') == 1
          and re.search(r'test result: ok\. 1 passed; 0 failed; 0 ignored; 0 measured; \d+ filtered out;', text))
probes = [json.loads(line[line.index('{'):]) for line in text.splitlines()
          if '"kind":"native-audio-device-probe/1"' in line]
assert len(probes) == 1
probe = probes[0]
assert probe['defaultDeviceOpened'] is True and probe['decodeLoads'] == 1
assert probe['sourceFrames'] == 1000 and probe['sampleRate'] == 8000 and probe['volume'] == .01
assert probe['signalCaptured'] is False and probe['listeningQualified'] is False
changed = [p for p, expected in hashes.items() if digest(p) != expected]
assert digest(executable) == digest(snapshot) == binding['sha256']
artifact_hashes = {str(p): digest(p) for p in out.iterdir() if p.is_file() and p.name != 'result.json'}
result = dict(identity=policy['identity'], status='PASS_ORIGINAL_CASE_EXECUTION_SCOPE' if passed and not changed else 'FAIL',
              cases=[dict(id=policy['originalCase'], target=policy['originalTarget'],
                          status='PASS' if passed else 'FAIL', exitCode=test.returncode, probe=probe)],
              historicalIgnoreLedgerPreserved=True, originalIgnoredCount=112,
              verifiedOriginalIgnoredExecutionsInThisScope=1 if passed else 0,
              otherOriginalIgnoredCasesNotReadmittedByThisReceipt=111,
              hashes=hashes, artifactHashes=artifact_hashes, changedInputs=changed,
              scope=policy['scope'], qualification='NOT_RUN', formalAdmission=False,
              defaultDeviceProbeIsNotSecondOutputEvidence=True)
path = out / 'result.json'
path.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(status=result['status'], receipt=str(path), originalCase=policy['originalCase'],
                     currentAssertionsUnchanged=True, executed=1, failed=0 if passed else 1,
                     ignored=0, remainingUnadmitted=111)), flush=True)
assert result['status'] == 'PASS_ORIGINAL_CASE_EXECUTION_SCOPE'
