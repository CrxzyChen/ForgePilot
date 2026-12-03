"""Run six frozen original cache/capture/follow/LOD identities with independent neutral resource copies."""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[2]
config = Path(sys.argv[1]).resolve()
assert config.is_relative_to(ROOT / 'artifacts/engine-functional/r16-model-read-diagnostic')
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
assert len(policy['cases']) == 3
assert digest(policy['testExecutable']) == policy['testExecutableSha256']
cases = []
child_environment = {k: v for k, v in os.environ.items() if k not in policy['removedEnvironment'] and not k.startswith('AIGAME_')}
for index, item in enumerate(policy['cases']):
    folder = out / f'case-{index}'
    assert folder.exists() and not (folder / 'stdout.txt').exists()
    command = [policy['testExecutable'], '--exact', item['id']] + (['--ignored'] if item['ignored'] else []) + ['--nocapture', '--test-threads=1']
    print('EXECUTE ' + item['id'], flush=True)
    with (folder / 'stdout.txt').open('xb') as stdout, (folder / 'stderr.txt').open('xb') as stderr:
        child = subprocess.Popen(command, cwd=ROOT, env={**child_environment, **item['environment']}, stdout=stdout, stderr=stderr,
                                 creationflags=subprocess.CREATE_NO_WINDOW if os.name == 'nt' else 0)
        write(out / f'case-{index}-started.json', dict(id=item['id'], pid=child.pid, command=command))
        timed_out = False
        try:
            exit_code = child.wait(timeout=180)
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
    adapter_ok = (bool(adapter) and all(re.search(r'device_type: (DiscreteGpu|IntegratedGpu)', line) and 'backend: Vulkan' in line for line in adapter)) if item['hardwareGpu'] else not adapter
    changed = [path for path, expected in hashes.items() if digest(path) != expected]
    row = dict(id=name, target='player', status='PASS' if passed and adapter_ok and not changed and not timed_out else 'FAIL',
               nativeHarnessStatus='PASS' if passed else 'FAIL', pid=child.pid, exitCode=exit_code, timedOut=timed_out,
               command=command, selectedEnvironment=item['environment'], artifactDirectory=str(folder),
               actualAdapterRaw=adapter, hardwareAdapterAccepted=adapter_ok, changedInputs=changed,
               processMetadata='RECORDED_BY_DURABLE_COLLECTOR')
    write(out / f'case-{index}.json', row)
    cases.append(row)
    print(json.dumps(dict(id=name, status=row['status'], nativeHarnessStatus=row['nativeHarnessStatus'], exitCode=exit_code)), flush=True)
result = dict(identity=policy['identity'], status='PASS_MODEL_READ_DIAGNOSTIC_ORIGINAL_AND_TARGETED_CASES_ONLY' if all(c['status'] == 'PASS' for c in cases) else 'MIXED_OR_FAILED_MODEL_READ_DIAGNOSTIC_CASES',
    cases=cases, hashes=hashes, artifactHashes={str(p): digest(p) for i in range(3) for p in (out / f'case-{i}').rglob('*') if p.is_file()},
    changedInputs=sorted(set(p for c in cases for p in c['changedInputs'])), failures=[c['id'] for c in cases if c['status'] != 'PASS'],
    skips=[], formalAdmission=False, qualification='NOT_RUN', productRebuilt=False, currentTestExecutableReused=True,
    scope=policy['scope'])
for path in out.glob('case-*.json'):
    result['artifactHashes'][str(path)] = digest(path)
write(out / 'result.json', result)
print(json.dumps(dict(status=result['status'], receipt=str(out / 'result.json'))), flush=True)
sys.exit(0 if all(c['status'] == 'PASS' for c in cases) else 1)
