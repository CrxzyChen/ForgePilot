"""Capture the bounded CPU-decode alternative with paired original-mode controls."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[2]
config = Path(sys.argv[1]).resolve(); out = config.parent
assert out.is_relative_to(ROOT / 'artifacts/engine-functional/r16-morph-cpu-texture-decode')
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
for gpu in policy['actors']:
    for decode in ['hardware', 'cpu-float32']:
        for mode in ['srgb8', 'float32']:
            folder = out / (gpu['name'] + '-' + decode + '-' + mode); folder.mkdir()
            selected = {**gpu['environment'], 'R16_PRIVATE_FLOAT32': '1' if mode == 'float32' else '0', 'R16_PRIVATE_TEXTURE_DECODE': decode,
                'AIGAME_ANIMATION_PROFILE': '1', 'WGPU_BACKEND': 'vulkan', 'TEMP': str(folder), 'TMP': str(folder)}
            command = [policy['executable'], policy['fixture'], str(folder)]
            with (folder / 'stdout.txt').open('xb') as stdout, (folder / 'stderr.txt').open('xb') as stderr:
                child = subprocess.Popen(command, cwd=ROOT, env={**environment, **selected}, stdout=stdout, stderr=stderr, creationflags=subprocess.CREATE_NO_WINDOW)
                write(folder / 'started.json', dict(pid=child.pid, command=command)); timed_out = False
                try: code = child.wait(timeout=180)
                except subprocess.TimeoutExpired: timed_out = True; child.kill(); code = child.wait()
            parsed = read(folder / 'stdout.txt') if code == 0 else None
            actual = [s for s in (folder / 'stderr.txt').read_text(encoding='utf8').splitlines() if s.startswith('animation-profile-adapter ')]
            adapter_ok = len(actual) == 5 and all(gpu['expectedAdapter'] in s and 'backend: Vulkan' in s for s in actual)
            passed = code == 0 and not timed_out and parsed['status'] == 'PASS_PRIVATE_CPU_TEXTURE_DECODE_CAPTURE_ONLY' and len(parsed['frames']) == 5 and adapter_ok
            row = dict(gpu=gpu['name'], decode=decode, mode=mode, pid=child.pid, exitCode=code, timedOut=timed_out, command=command, selectedEnvironment=selected,
                status='PASS' if passed else 'FAIL', actualAdapterRaw=actual, actualReport=parsed, originalTestExecutions=0)
            write(folder / 'outcome.json', row); outcomes.append(row)
            print(json.dumps(dict(gpu=gpu['name'], decode=decode, mode=mode, pid=child.pid, exitCode=code, status=row['status'])), flush=True)
changed = [p for p, h in inputs.items() if digest(p) != h]
result = dict(identity='r16-morph-cpu-texture-decode-capture/1', status='PASS_EIGHT_PRIVATE_DECODE_CAPTURE_ACTORS_ONLY' if all(c['status'] == 'PASS' for c in outcomes) and not changed else 'FAIL',
    actors=outcomes, hashes=inputs, artifactHashes={str(p): digest(p) for p in out.rglob('*') if p.is_file()}, changedInputs=changed,
    originalTestExecutions=0, productSourceChanged=False, originalOraclesTolerancesAndBudgetsChanged=False, qualification='NOT_RUN', formalAdmission=False)
write(out / 'result.json', result)
print(json.dumps(dict(status=result['status'], receipt=str(out / 'result.json'), originalTestExecutions=0)), flush=True)
sys.exit(0 if result['status'].startswith('PASS') else 1)
