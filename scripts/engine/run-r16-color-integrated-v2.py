"""Execute only owned, bounded, offscreen color integration diagnostics."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[2]
config = Path(sys.argv[1]).resolve(); out = config.parent
assert out.is_relative_to(ROOT / 'artifacts/engine-functional/r16-color-integrated-renderer')
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))
policy = read(config)

def digest(p):
    with Path(p).open('rb') as stream: return hashlib.file_digest(stream, 'sha256').hexdigest()

def write(p, value):
    with Path(p).open('x', encoding='utf8') as stream: json.dump(value, stream, indent=2)

inputs = {**policy['inputs'], str(config): digest(config)}
for p, h in inputs.items(): assert digest(p) == h, p
environment = {k: v for k, v in os.environ.items() if k not in policy['removedEnvironment'] and not k.startswith(('AIGAME_', 'R10_', 'R13_', 'R16_'))}
outcomes = []
for task in ['capture', 'cost', 'resize']:
    for gpu in policy['actors']:
        for mode in (['hardware', 'linear', 'integrated'] if task == 'capture' else ['hardware', 'integrated']):
            folder = out / (task + '-' + gpu['name'] + '-' + mode); folder.mkdir()
            selected = {**gpu['environment'], 'R16_PRIVATE_FLOAT32': '0' if mode == 'hardware' else '1',
                'R16_PRIVATE_TEXTURE_DECODE': 'hardware' if mode == 'hardware' else 'cpu-float32',
                'R16_PRIVATE_TRANSFER': '1' if mode == 'integrated' else '0', 'R16_PRIVATE_COST': '1' if task == 'cost' else '0',
                'AIGAME_ANIMATION_PROFILE': '1', 'WGPU_BACKEND': 'vulkan', 'TEMP': str(folder), 'TMP': str(folder)}
            command = [policy['executable'], policy['fixture'], str(folder), task]
            with (folder / 'stdout.txt').open('xb') as stdout, (folder / 'stderr.txt').open('xb') as stderr:
                child = subprocess.Popen(command, cwd=ROOT, env={**environment, **selected}, stdout=stdout, stderr=stderr, creationflags=subprocess.CREATE_NO_WINDOW)
                write(folder / 'started.json', dict(pid=child.pid, command=command)); timed_out = False
                try: code = child.wait(timeout=240 if task == 'cost' else 180)
                except subprocess.TimeoutExpired: timed_out = True; child.kill(); code = child.wait()
            parsed = read(folder / 'stdout.txt') if code == 0 else None
            adapters = [s for s in (folder / 'stderr.txt').read_text(encoding='utf8').splitlines() if s.startswith('animation-profile-adapter ')]
            expected_count = {'capture': 5, 'cost': 6, 'resize': 1}[task]
            adapter_ok = len(adapters) == expected_count and all(gpu['expectedAdapter'] in s and 'backend: Vulkan' in s for s in adapters)
            passed = code == 0 and not timed_out and parsed['status'] == 'PASS_PRIVATE_INTEGRATED_' + {'capture': 'CAPTURE_ONLY', 'cost': 'COST_COLLECTION_ONLY', 'resize': 'RESIZE_COLLECTION_ONLY'}[task] and adapter_ok
            row = dict(task=task, gpu=gpu['name'], mode=mode, pid=child.pid, exitCode=code, timedOut=timed_out, command=command,
                selectedEnvironment=selected, status='PASS' if passed else 'FAIL', actualAdapterRaw=adapters, actualReport=parsed, originalNativeTestExecutions=0)
            write(folder / 'outcome.json', row); outcomes.append(row)
            print(json.dumps(dict(task=task, gpu=gpu['name'], mode=mode, pid=child.pid, exitCode=code, status=row['status'])), flush=True)
            if not passed: break
        if not passed: break
    if not passed: break
changed = [p for p, h in inputs.items() if digest(p) != h]
result = dict(identity='r16-color-integrated-capture/1', status='PASS_FOURTEEN_PRIVATE_INTEGRATION_ACTORS_ONLY' if len(outcomes) == 14 and all(c['status'] == 'PASS' for c in outcomes) and not changed else 'FAIL',
    actors=outcomes, hashes=inputs, artifactHashes={str(p): digest(p) for p in out.rglob('*') if p.is_file()}, changedInputs=changed,
    originalNativeTestExecutions=0, productSourceChanged=False, originalOraclesTolerancesAndBudgetsChanged=False, qualification='NOT_RUN', formalAdmission=False)
write(out / 'result.json', result)
print(json.dumps(dict(status=result['status'], receipt=str(out / 'result.json'), originalNativeTestExecutions=0)), flush=True)
sys.exit(0 if result['status'].startswith('PASS') else 1)
