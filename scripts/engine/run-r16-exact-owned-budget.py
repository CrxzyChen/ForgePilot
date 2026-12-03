"""Execute the corrected fixture and unchanged complete-ownership control."""
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import time

ROOT = Path(__file__).resolve().parents[2]
OUT = Path(sys.argv[1]).resolve()
assert OUT.is_relative_to(ROOT / 'artifacts/engine-functional/r16-exact-owned-budget')
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))


def sha(p):
    with Path(p).open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def write(p, v):
    Path(p).write_text(json.dumps(v, indent=2) + '\n', encoding='utf8')


binding_path = OUT / 'test-build-binding.json'
binding = read(binding_path)
assert binding['status'] == 'PASS_CURRENT_TEST_BUILD_ONLY'
assert sha(binding['executable']) == binding['executableSha256']
inputs = {**binding['sourceHashes'], **binding['protectedHashes'], str(binding_path): sha(binding_path),
          binding['executable']: binding['executableSha256'], str(Path(__file__).resolve()): sha(__file__)}
for p, h in inputs.items():
    assert sha(p) == h, p
spec = read(OUT / 'contract.json')
old_path = ROOT / 'artifacts/engine-functional/r16-original-player-cache-residency/prepared-yg7lx007/contract.json'
scene_path = ROOT / 'artifacts/engine-functional/r16-original-export-projects/prepared-wqp2symq/contract.json'
old, scene = read(old_path), read(scene_path)
inputs.update({str(p): sha(p) for p in [old_path, scene_path]})
item = next(c for c in old['cases'] if c['id'] == spec['test'])
control = next(c for c in scene['cases'] if c['id'] == 'native_scene_resource_tests::native_scene_resource_commit_cancels_and_retains_across_100_switches')
cases = []
for index, (case, provenance, original_root) in enumerate([
    (item, old, Path(item['environment']['AIGAME_ANIMATION_SOURCE_FIXTURE'])),
    (control, scene, Path(control['environment']['AIGAME_SCENE_RESOURCE_PACKAGE']).parent),
]):
    folder = OUT / f'case-{index}'
    fixture = folder / 'fixture'
    assert not folder.exists()
    fixture.mkdir(parents=True)
    native, temp = folder / 'native', folder / 'temp'
    native.mkdir(); temp.mkdir()
    copied = []
    for name, expected in provenance['inputs'].items():
        path = Path(name)
        if not path.is_relative_to(original_root):
            continue
        assert sha(path) == expected, str(path)
        destination = fixture / path.relative_to(original_root)
        destination.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(path, destination)
        assert sha(destination) == expected
        inputs[str(path)] = expected
        inputs[str(destination)] = expected
        copied.append(dict(source=str(path), destination=str(destination), sha256=expected))
    assert copied
    env = dict(AIGAME_ANIMATION_PROFILE='1', AIGAME_STATIC_RESOURCE_ARTIFACTS=str(native), TEMP=str(temp), TMP=str(temp))
    if index == 0:
        env.update(AIGAME_ANIMATION_SOURCE_FIXTURE=str(fixture), AIGAME_ANIMATION_SOURCE_OUTPUT=str(native))
    else:
        env['AIGAME_SCENE_RESOURCE_PACKAGE'] = str(fixture / 'player-package.json')
    cases.append(dict(id=case['id'], folder=str(folder), environment=env, fixtureCopies=copied))
run_spec = dict(identity=spec['identity'], status='FROZEN_BEFORE_ACTORS', cases=cases, hashes=inputs,
                driver='Default hardware adapter; inherited driver overrides rejected.', timeoutSeconds=120)
write(OUT / 'run-contract.json', run_spec)
inputs[str(OUT / 'run-contract.json')] = sha(OUT / 'run-contract.json')
for key in ['VK_DRIVER_FILES', 'VK_ICD_FILENAMES', 'WGPU_ADAPTER_NAME', 'WGPU_BACKEND', 'WGPU_BACKENDS']:
    assert not os.environ.get(key), f'Unexpected inherited driver override: {key}'
results = []
for case in cases:
    folder = Path(case['folder'])
    command = [binding['executable'], '--exact', case['id'], '--ignored', '--nocapture', '--test-threads=1']
    started = time.time_ns()
    with (folder / 'stdout.txt').open('xb') as stdout, (folder / 'stderr.txt').open('xb') as stderr:
        child = subprocess.Popen(command, cwd=ROOT, env={**os.environ, **case['environment']},
                                 stdout=stdout, stderr=stderr, creationflags=subprocess.CREATE_NO_WINDOW)
        write(folder / 'started.json', dict(pid=child.pid, command=command, startedUnixNs=str(started)))
        timeout = False
        try:
            code = child.wait(timeout=120)
        except subprocess.TimeoutExpired:
            timeout = True; child.kill(); code = child.wait()
    stdout = (folder / 'stdout.txt').read_text(encoding='utf8')
    stderr = (folder / 'stderr.txt').read_text(encoding='utf8')
    adapters = [line for line in stderr.splitlines() if line.startswith('animation-profile-adapter ')]
    passed = (not timeout and code == 0 and stdout.count('running 1 test') == 1
              and stdout.count('test ' + case['id'] + ' ... ') == 1
              and bool(re.search(r'test result: ok\. 1 passed; 0 failed; 0 ignored; 0 measured; \d+ filtered out;', stdout))
              and bool(adapters) and all(re.search(r'device_type: (DiscreteGpu|IntegratedGpu)', s) for s in adapters))
    result = dict(id=case['id'], status='PASS' if passed else 'FAIL', pid=child.pid, command=command,
                  exitCode=code, timedOut=timeout, elapsedSeconds=(time.time_ns() - started) / 1e9, adapters=adapters,
                  environment=case['environment'], folder=str(folder))
    write(folder / 'outcome.json', result); results.append(result)
    print(json.dumps(dict(id=case['id'], status=result['status'], exitCode=code)), flush=True)
changed = [p for p, h in inputs.items() if sha(p) != h]
artifacts = {str(p): sha(p) for case in cases for p in Path(case['folder']).rglob('*') if p.is_file()}
result = dict(identity=spec['identity'], status='PASS_SCOPED_EXACT_OWNED_BUDGET' if all(c['status'] == 'PASS' for c in results) and not changed else 'FAIL',
              cases=results, hashes=inputs, artifactHashes=artifacts, changedInputs=changed, skips=[],
              fixtureSetupChanged=True, originalAssertionsChanged=False, runtimeBudgetChanged=False,
              qualification='NOT_RUN', formalAdmission=False)
write(OUT / 'result.json', result)
print(json.dumps(dict(result=str(OUT / 'result.json'), status=result['status'])), flush=True)
sys.exit(0 if result['status'] != 'FAIL' else 1)
