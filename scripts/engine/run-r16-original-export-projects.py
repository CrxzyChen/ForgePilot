"""Collect three exact original harnesses with terminal metadata and owned outputs."""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[2]
config = Path(sys.argv[1]).resolve()
assert config.is_relative_to(ROOT / 'artifacts/engine-functional/r16-original-export-projects')
out = config.parent; policy = json.loads(config.read_text(encoding='utf8'))


def digest(path):
    with Path(path).open('rb') as stream: return hashlib.file_digest(stream, 'sha256').hexdigest()


def write(path, value):
    with Path(path).open('x', encoding='utf8') as stream: json.dump(value, stream, indent=2)


hashes = {**policy['inputs'], str(config): digest(config)}
for p, h in hashes.items(): assert digest(p) == h, p
assert len(policy['cases']) == 5 and digest(policy['testExecutable']) == policy['testExecutableSha256']
environment = {k: v for k, v in os.environ.items() if k not in policy['removedEnvironment'] and not k.startswith(('AIGAME_', 'R10_', 'R13_'))}
cases = []
for index, item in enumerate(policy['cases']):
    folder = out / f'case-{index}'; temporary = folder / 'temporary'; temporary.mkdir()
    selected = {**item['environment'], 'TEMP': str(temporary), 'TMP': str(temporary)}
    name = item['id']; command = [policy['testExecutable'], '--exact', name, '--ignored', '--nocapture', '--test-threads=1']
    with (folder / 'stdout.txt').open('xb') as stdout, (folder / 'stderr.txt').open('xb') as stderr:
        child = subprocess.Popen(command, cwd=ROOT, env={**environment, **selected}, stdout=stdout, stderr=stderr, creationflags=subprocess.CREATE_NO_WINDOW)
        write(out / f'case-{index}-started.json', dict(id=name, pid=child.pid, command=command)); timed_out = False
        try: exit_code = child.wait(timeout=300)
        except subprocess.TimeoutExpired: timed_out = True; child.kill(); exit_code = child.wait()
    text = (folder / 'stdout.txt').read_text(encoding='utf8')
    passed = (exit_code == 0 and text.count('running 1 test') == 1 and text.count('test ' + name + ' ... ') == 1
              and re.search(r'test result: ok\. 1 passed; 0 failed; 0 ignored; 0 measured; \d+ filtered out;', text))
    actual = [s for s in (folder / 'stderr.txt').read_text(encoding='utf8').splitlines() if s.startswith('animation-profile-adapter ')]
    adapter_ok = (bool(actual) and all(re.search(r'device_type: (DiscreteGpu|IntegratedGpu)', s) and 'backend: Vulkan' in s for s in actual)) if item['gpuEvidence'] == 'logged-renderer' else not actual
    changed = [p for p, h in hashes.items() if digest(p) != h]
    row = dict(id=name, target='player', stage=item['stage'], status='PASS' if passed and adapter_ok and not timed_out and not changed else 'FAIL', nativeHarnessStatus='PASS' if passed else 'FAIL',
               pid=child.pid, exitCode=exit_code, timedOut=timed_out, command=command, selectedEnvironment=selected, actualAdapterRaw=actual,
               gpuEvidenceAccepted=bool(adapter_ok), changedInputs=changed, processMetadata='RECORDED_BY_DURABLE_COLLECTOR')
    write(out / f'case-{index}.json', row); cases.append(row)
    print(json.dumps(dict(id=name, status=row['status'], pid=child.pid, exitCode=exit_code)), flush=True)
result = dict(identity=policy['identity'], status='PASS_FIVE_ORIGINAL_EXPORT_PROJECT_HARNESSES_ONLY' if all(c['status'] == 'PASS' for c in cases) else 'MIXED_OR_FAILED_ORIGINAL_EXPORT_PROJECT_HARNESSES',
              cases=cases, hashes=hashes, artifactHashes={str(p): digest(p) for index in range(5) for p in (out / f'case-{index}').rglob('*') if p.is_file()},
              changedInputs=sorted({p for c in cases for p in c['changedInputs']}), failures=[c['id'] for c in cases if c['status'] != 'PASS'], skips=[],
              formalAdmission=False, qualification='NOT_RUN', productRebuilt=False, currentTestExecutableReused=True, scope=policy['scope'])
for p in out.glob('case-*.json'): result['artifactHashes'][str(p)] = digest(p)
for folder in {Path(c['outputDirectory']) for c in policy['cases']}:
    assert folder.is_relative_to(out)
    for p in folder.rglob('*'):
        if p.is_file(): result['artifactHashes'][str(p)] = digest(p)
write(out / 'result.json', result)
print(json.dumps(dict(status=result['status'], receipt=str(out / 'result.json'))), flush=True)
sys.exit(0 if not result['failures'] else 1)
