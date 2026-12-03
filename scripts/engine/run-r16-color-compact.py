"""Run frozen format combinations using only owned offscreen render actors."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[2]
config = Path(sys.argv[1]).resolve(); out = config.parent
assert out.is_relative_to(ROOT / 'artifacts/engine-functional/r16-color-compact')
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))
policy = read(config)

def digest(p):
    with Path(p).open('rb') as stream: return hashlib.file_digest(stream, 'sha256').hexdigest()

def write(p, value):
    with Path(p).open('x', encoding='utf8') as stream: json.dump(value, stream, indent=2)

inputs = {**policy['inputs'], str(config): digest(config)}
for p, h in inputs.items(): assert digest(p) == h, p
base_env = {k: v for k, v in os.environ.items() if k not in policy['removedEnvironment'] and not k.startswith(('AIGAME_', 'R10_', 'R13_', 'R16_'))}
outcomes = []
for gpu in policy['actors']:
    for source_bits, target_bits in [(32, 32), (16, 32), (32, 16), (16, 16)]:
        variant = f'source{source_bits}-target{target_bits}'; folder = out / (gpu['name'] + '-' + variant); folder.mkdir()
        selected = {**gpu['environment'], 'R16_PRIVATE_SOURCE_BITS': str(source_bits), 'R16_PRIVATE_TARGET_BITS': str(target_bits),
            'R16_PRIVATE_FLOAT32': '1', 'R16_PRIVATE_TRANSFER': '1', 'R16_PRIVATE_TEXTURE_DECODE': 'cpu-float32', 'R16_PRIVATE_COST': '0',
            'AIGAME_ANIMATION_PROFILE': '1', 'WGPU_BACKEND': 'vulkan', 'TEMP': str(folder), 'TMP': str(folder)}
        command = [policy['executable'], policy['fixture'], str(folder), 'capture']
        with (folder / 'stdout.txt').open('xb') as stdout, (folder / 'stderr.txt').open('xb') as stderr:
            child = subprocess.Popen(command, cwd=ROOT, env={**base_env, **selected}, stdout=stdout, stderr=stderr, creationflags=subprocess.CREATE_NO_WINDOW)
            write(folder / 'started.json', dict(pid=child.pid, command=command)); timed_out = False
            try: code = child.wait(timeout=180)
            except subprocess.TimeoutExpired: timed_out = True; child.kill(); code = child.wait()
        parsed = read(folder / 'stdout.txt') if code == 0 else None
        adapters = [s for s in (folder / 'stderr.txt').read_text(encoding='utf8').splitlines() if s.startswith('animation-profile-adapter ')]
        passed = code == 0 and not timed_out and parsed['status'] == 'PASS_PRIVATE_INTEGRATED_CAPTURE_ONLY' and len(parsed['frames']) == 5 and len(adapters) == 5 and all(gpu['expectedAdapter'] in s and 'backend: Vulkan' in s for s in adapters)
        row = dict(gpu=gpu['name'], variant=variant, sourceBits=source_bits, targetBits=target_bits, pid=child.pid, exitCode=code, timedOut=timed_out,
            command=command, selectedEnvironment=selected, status='PASS' if passed else 'FAIL', actualAdapterRaw=adapters, actualReport=parsed, originalNativeTestExecutions=0)
        write(folder / 'outcome.json', row); outcomes.append(row)
        print(json.dumps(dict(gpu=gpu['name'], variant=variant, pid=child.pid, exitCode=code, status=row['status'])), flush=True)
        if not passed: break
    if not passed: break
changed = [p for p, h in inputs.items() if digest(p) != h]
result = dict(identity='r16-private-color-compact-capture/1', status='PASS_EIGHT_PRIVATE_COMPACT_CAPTURES_ONLY' if len(outcomes) == 8 and all(c['status'] == 'PASS' for c in outcomes) and not changed else 'FAIL',
    actors=outcomes, hashes=inputs, artifactHashes={str(p): digest(p) for p in out.rglob('*') if p.is_file()}, changedInputs=changed,
    originalNativeTestExecutions=0, productSourceChanged=False, originalOraclesTolerancesAndBudgetsChanged=False, qualification='NOT_RUN', formalAdmission=False)
write(out / 'result.json', result)
print(json.dumps(dict(status=result['status'], receipt=str(out / 'result.json'), originalNativeTestExecutions=0)), flush=True)
sys.exit(0 if result['status'].startswith('PASS') else 1)
