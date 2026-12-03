"""Execute paired baseline/candidate costs and resize checks from a frozen private contract."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[2]
config = Path(sys.argv[1]).resolve(); out = config.parent; assert out.is_relative_to(ROOT / 'artifacts/engine-functional/r16-color-compact')
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))
policy = read(config)

def digest(p):
    with Path(p).open('rb') as stream: return hashlib.file_digest(stream, 'sha256').hexdigest()

def write(p, value):
    with Path(p).open('x', encoding='utf8') as stream: json.dump(value, stream, indent=2)

inputs = {**policy['inputs'], str(config): digest(config)}
for p, h in inputs.items(): assert digest(p) == h, p
env = {k: v for k, v in os.environ.items() if k not in policy['removedEnvironment'] and not k.startswith(('AIGAME_', 'R10_', 'R13_', 'R16_'))}
outcomes = []
for task in ['cost', 'resize']:
    for gpu in policy['actors']:
        for mode in ['hardware', policy['selectedVariant']]:
            hardware = mode == 'hardware'; folder = out / (task + '-' + gpu['name'] + '-' + mode); folder.mkdir()
            selected = {**gpu['environment'], 'R16_PRIVATE_SOURCE_BITS': '32' if hardware else str(policy['sourceBits']), 'R16_PRIVATE_TARGET_BITS': '32' if hardware else str(policy['targetBits']),
                'R16_PRIVATE_FLOAT32': '0' if hardware else '1', 'R16_PRIVATE_TRANSFER': '0' if hardware else '1',
                'R16_PRIVATE_TEXTURE_DECODE': 'hardware' if hardware else 'cpu-float32', 'R16_PRIVATE_COST': '1' if task == 'cost' else '0',
                'AIGAME_ANIMATION_PROFILE': '1', 'WGPU_BACKEND': 'vulkan', 'TEMP': str(folder), 'TMP': str(folder)}
            command = [policy['executable'], policy['fixture'], str(folder), task]
            with (folder / 'stdout.txt').open('xb') as stdout, (folder / 'stderr.txt').open('xb') as stderr:
                child = subprocess.Popen(command, cwd=ROOT, env={**env, **selected}, stdout=stdout, stderr=stderr, creationflags=subprocess.CREATE_NO_WINDOW)
                write(folder / 'started.json', dict(pid=child.pid, command=command)); timed_out = False
                try: code = child.wait(timeout=240)
                except subprocess.TimeoutExpired: timed_out = True; child.kill(); code = child.wait()
            report = read(folder / 'stdout.txt') if code == 0 else None
            adapters = [s for s in (folder / 'stderr.txt').read_text(encoding='utf8').splitlines() if s.startswith('animation-profile-adapter ')]
            count = 6 if task == 'cost' else 1
            passed = code == 0 and not timed_out and report['status'] == 'PASS_PRIVATE_INTEGRATED_' + ('COST_COLLECTION_ONLY' if task == 'cost' else 'RESIZE_COLLECTION_ONLY') and len(adapters) == count and all(gpu['expectedAdapter'] in s and 'backend: Vulkan' in s for s in adapters)
            actor = dict(task=task, gpu=gpu['name'], mode=mode, pid=child.pid, exitCode=code, timedOut=timed_out, command=command, selectedEnvironment=selected,
                actualReport=report, actualAdapterRaw=adapters, status='PASS' if passed else 'FAIL', originalNativeTestExecutions=0)
            write(folder / 'outcome.json', actor); outcomes.append(actor)
            print(json.dumps(dict(task=task, gpu=gpu['name'], mode=mode, pid=child.pid, status=actor['status'])), flush=True)
            if not passed: break
        if not passed: break
    if not passed: break
changed = [p for p, h in inputs.items() if digest(p) != h]
result = dict(identity='r16-private-color-compact-cost-capture/1', status='PASS_EIGHT_PRIVATE_COMPACT_COST_ACTORS_ONLY' if len(outcomes) == 8 and all(a['status'] == 'PASS' for a in outcomes) and not changed else 'FAIL',
    actors=outcomes, hashes=inputs, artifactHashes={str(p): digest(p) for p in out.rglob('*') if p.is_file()}, changedInputs=changed,
    originalNativeTestExecutions=0, productSourceChanged=False, originalOraclesTolerancesAndBudgetsChanged=False, qualification='NOT_RUN', formalAdmission=False)
write(out / 'result.json', result)
print(json.dumps(dict(status=result['status'], receipt=str(out / 'result.json'))))
sys.exit(0 if result['status'].startswith('PASS') else 1)
