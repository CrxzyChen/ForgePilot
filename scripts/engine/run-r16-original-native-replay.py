"""Run the original replay parent and its ignored helper without test edits."""
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[2]
out = Path(sys.argv[1]).resolve()
assert out.is_relative_to(ROOT / 'artifacts/engine-functional/r16-original-native-replay')
policy_path = out / 'contract.json'
policy = json.loads(policy_path.read_text(encoding='utf8'))


def digest(path):
    with Path(path).open('rb') as stream: return hashlib.file_digest(stream, 'sha256').hexdigest()


hashes = {**policy['inputs'], str(policy_path): digest(policy_path)}
for p, h in hashes.items(): assert digest(p) == h, p
assert not (out / 'build-stdout.jsonl').exists()
print('BUILD_CURRENT_ORIGINAL_REPLAY_TARGET', flush=True)
with (out / 'build-stdout.jsonl').open('wb') as stdout, (out / 'build-stderr.txt').open('wb') as stderr:
    built = subprocess.run(policy['cargoBuildCommand'], cwd=ROOT, stdout=stdout, stderr=stderr)
(out / 'build-result.json').write_text(json.dumps(dict(command=policy['cargoBuildCommand'], exitCode=built.returncode)), encoding='utf8')
assert built.returncode == 0
rows = [json.loads(s) for s in (out / 'build-stdout.jsonl').read_text(encoding='utf8').splitlines()]
executables = [r['executable'] for r in rows if r.get('reason') == 'compiler-artifact'
               and r['target']['name'] == 'native_replay' and r['profile']['test'] and r.get('executable')]
assert len(executables) == 1
executable = Path(executables[0]); snapshot = out / 'current-test-target.exe'
shutil.copyfile(executable, snapshot); assert digest(executable) == digest(snapshot)
for p, h in hashes.items(): assert digest(p) == h, p
(out / 'test-binding.json').write_text(json.dumps(dict(executable=str(executable), snapshot=str(snapshot),
    sha256=digest(snapshot), executions=policy['executions'], sourceHashes=hashes,
    status='FROZEN_AFTER_BUILD_BEFORE_ORIGINAL_TEST_EXECUTION'), indent=2) + '\n', encoding='utf8')
cases = []
for item in policy['executions']:
    name = item['id']; command = [str(snapshot), '--exact', name, '--nocapture', '--test-threads=1']
    if item['ignored']: command.append('--ignored')
    env = {**os.environ, **item['environment']}
    with (out / (name + '-stdout.txt')).open('wb') as stdout, (out / (name + '-stderr.txt')).open('wb') as stderr:
        child = subprocess.Popen(command, cwd=ROOT, env=env, stdout=stdout, stderr=stderr)
        exit_code = child.wait(timeout=30)
    text = (out / (name + '-stdout.txt')).read_text(encoding='utf8')
    passed = (exit_code == 0 and text.count('running 1 test') == 1
              and text.count('test ' + name + ' ... ') == 1
              and re.search(r'test result: ok\. 1 passed; 0 failed; 0 ignored; 0 measured; \d+ filtered out;', text))
    detail = None
    if name == 'native_process_child':
        line = next(line for line in text.splitlines() if 'R10_RESULT:' in line)
        detail = json.loads(line.split('R10_RESULT:', 1)[1])
        assert detail['pid'] == child.pid and len(detail['receipts']) == 24 and detail['compilations'] == 2
    else:
        match = re.search(r'process ids: parent=(\d+), one=(\d+), eight=(\d+), save=(\d+), restore=(\d+)', text)
        assert match and int(match[1]) == child.pid and len(set(map(int, match.groups()))) == 5
        assert 'PASS 24 identical receipts and final checkpoint; each process compiled two modules once' in text
        detail = dict(parent=int(match[1]), originalNestedChildPids=list(map(int, match.groups()[1:])),
                      originalContextCount=4, nestedChildRawStdout='NOT_EXPORTED_BY_UNCHANGED_PARENT')
    cases.append(dict(id=name, status='PASS' if passed else 'FAIL', command=command,
                      selectedEnvironment=item['environment'], pid=child.pid, exitCode=exit_code, details=detail))
    assert passed, name
changed = [p for p, h in hashes.items() if digest(p) != h]
assert digest(executable) == digest(snapshot)
artifact_hashes = {str(p): digest(p) for p in out.iterdir() if p.is_file() and p.name != 'result.json'}
result = dict(identity=policy['identity'], status='PASS_ORIGINAL_REPLAY_AND_IGNORED_HELPER_SCOPE' if not changed else 'FAIL',
              cases=cases, hashes=hashes, artifactHashes=artifact_hashes, changedInputs=changed,
              originalIgnoredLedgerPreserved=True, originalIgnoredCount=112,
              directlyExecutedOriginalIgnoredIdentities=['native_process_child'],
              helperNativeExecutions=5, originalParentNestedChildContexts=4,
              scope=policy['scope'], formalAdmission=False, qualification='NOT_RUN')
path = out / 'result.json'; path.write_text(json.dumps(result, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(status=result['status'], receipt=str(path), directOriginalCases=2, helperExecutions=5)), flush=True)
assert result['status'] == 'PASS_ORIGINAL_REPLAY_AND_IGNORED_HELPER_SCOPE'
