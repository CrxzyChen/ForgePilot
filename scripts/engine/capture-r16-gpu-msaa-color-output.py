"""Compile an isolated probe from existing exact dependencies and capture two GPU actors."""
import hashlib
import json
import math
import os
from pathlib import Path
import shutil
import struct
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r16-gpu-msaa-color-output'
BASE.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='capture-', dir=BASE))
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))


def digest(p):
    with Path(p).open('rb') as stream: return hashlib.file_digest(stream, 'sha256').hexdigest()


def write(p, value):
    with Path(p).open('x', encoding='utf8') as stream: json.dump(value, stream, indent=2)


def bits(value):
    return struct.unpack('<I', struct.pack('<f', value))[0]


def decode_srgb(value):
    return value / 12.92 if value <= 0.04045 else ((value + 0.055) / 1.055) ** 2.4


colors = []
for i in range(1024):
    values = [i / 1023, ((i * 17) % 1024) / 1023, ((i * 37) % 1024) / 1023, 1]
    colors.append(dict(id=f'linear-ramp:{i}', rgbaF32Bits=[bits(v) for v in values]))
for i in range(255):
    value = bits(decode_srgb((i + 0.5) / 255))
    for delta in [-1, 0, 1]:
        colors.append(dict(id=f'encoded-half-byte:{i}:{delta}', rgbaF32Bits=[value + delta] * 3 + [bits(1)]))
for i in range(256):
    values = [decode_srgb(i / 255), decode_srgb(((i * 17) % 256) / 255), decode_srgb(((i * 37) % 256) / 255), 1]
    colors.append(dict(id=f'encoded-integer:{i}', rgbaF32Bits=[bits(v) for v in values]))
assert len(colors) == 2045
write(out / 'colors.json', dict(identity='r16-neutral-output-colors/1', colors=colors,
    generation='1024 independent linear ramp permutations;255 half-byte sRGB values and adjacent f32 bits;256 encoded-integer permutations. '
               'Double-precision standard transfer used only to select neutral samples, not to change existing image oracles or tolerances.'))
source = ROOT / 'scripts/engine/neutral-gpu-msaa-color-output-probe.rs'; snapshot = out / 'probe-source.rs'; shutil.copyfile(source, snapshot)
inputs = {str(p): digest(p) for p in [source, snapshot, out / 'colors.json', ROOT / 'Cargo.lock', ROOT / 'Cargo.toml',
    ROOT / 'crates/player/src/main.rs', ROOT / 'crates/player/src/player-mesh3d.wgsl', ROOT / 'crates/player/src/multisample_target.rs',
    ROOT / 'scripts/engine/capture-r16-gpu-msaa-color-output.py', ROOT / 'scripts/engine/check-r16-gpu-msaa-color-output.py']}
player_fp = ROOT / 'target/debug/.fingerprint/ai-game-player-892f807d1a20105e/test-bin-ai-game-player.json'
fp = read(player_fp); inputs[str(player_fp)] = digest(player_fp)
library_map = {}
for folder in (ROOT / 'target/debug/.fingerprint').iterdir():
    if not folder.is_dir(): continue
    for item in folder.glob('lib-*'):
        if item.suffix or not (item.parent / (item.name + '.json')).is_file(): continue
        value = item.read_text(encoding='ascii')
        if len(value) == 16: library_map[(item.name[4:], int.from_bytes(bytes.fromhex(value), 'little'))] = item
selected = []; visited = set()


def library(name, hash_value):
    if (name, hash_value) in visited: return
    visited.add((name, hash_value)); marker = library_map[(name, hash_value)]; metadata = marker.with_name(marker.name + '.json')
    suffix = marker.parent.name.rsplit('-', 1)[1]
    candidates = [ROOT / 'target/debug/deps' / f'lib{name}-{suffix}.rlib', ROOT / 'target/debug/deps' / f'{name}-{suffix}.dll']
    files = [p for p in candidates if p.is_file()]; assert len(files) == 1, (name, files)
    for p in [marker, metadata, files[0]]: inputs[str(p)] = digest(p)
    selected.append(dict(crate=name, cargoFingerprint=hash_value, library=str(files[0]), sha256=digest(files[0])))
    for dep in read(metadata)['deps']:
        if (dep[1], dep[3]) in library_map: library(dep[1], dep[3])


externs = {}
for name in ['wgpu', 'pollster', 'serde_json']:
    n = next(row[3] for row in fp['deps'] if row[1] == name); library(name, n)
    externs[name] = next(row['library'] for row in selected if row['crate'] == name and row['cargoFingerprint'] == n)
version = subprocess.run(['rustc', '-vV'], cwd=ROOT, capture_output=True, text=True, encoding='utf8', check=True)
rustc_path = subprocess.run(['rustup', 'which', 'rustc'], cwd=ROOT, capture_output=True, text=True, encoding='utf8', check=True).stdout.strip()
inputs[rustc_path] = digest(rustc_path)
policy = dict(identity='r16-gpu-msaa-color-output-capture/1', inputs=inputs, colors=len(colors), source=str(snapshot), rustc=rustc_path,
    rustcVersion=version.stdout, existingDependencies=selected, externs=externs, compilationProfile='isolated-rustc-opt3-no-engine-rebuild',
    method='Same exact storage f32 colors;four-sample resolve/no blend/lighting/texture/deformation;four offscreen output formats;two real owned Vulkan actors.',
    originalOraclesTolerancesAndBudgetsChanged=False, qualification='NOT_RUN', formalAdmission=False)
write(out / 'precompile-contract.json', policy)
exe = out / 'color-output-probe.exe'
command = [rustc_path, str(snapshot), '--edition=2024', '--crate-name', 'neutral_color_output_probe', '-C', 'opt-level=3', '-C', 'debuginfo=0', '-L', 'dependency=' + str(ROOT / 'target/debug/deps')]
for name, path in externs.items(): command.extend(['--extern', name + '=' + path])
command.extend(['-o', str(exe)])
with (out / 'compiler-stdout.txt').open('xb') as stdout, (out / 'compiler-stderr.txt').open('xb') as stderr:
    child = subprocess.Popen(command, cwd=ROOT, stdout=stdout, stderr=stderr, creationflags=subprocess.CREATE_NO_WINDOW)
    write(out / 'compiler-started.json', dict(pid=child.pid, command=command)); timed_out = False
    try: code = child.wait(timeout=120)
    except subprocess.TimeoutExpired: timed_out = True; child.kill(); code = child.wait()
write(out / 'compiler-outcome.json', dict(pid=child.pid, exitCode=code, timedOut=timed_out))
assert code == 0 and not timed_out, str(out / 'compiler-stderr.txt')
inputs[str(exe)] = digest(exe)
for name in ['precompile-contract.json', 'compiler-started.json', 'compiler-outcome.json', 'compiler-stdout.txt', 'compiler-stderr.txt']:
    inputs[str(out / name)] = digest(out / name)
driver = Path(r'C:\WINDOWS\System32\DriverStore\FileRepository\iigd_dch.inf_amd64_38e51a298b862feb\igvk64.json')
assert driver.is_file(); inputs[str(driver)] = digest(driver)
actors = []
for index, (name, override, expected_adapter) in enumerate([
    ('nvidia', {}, 'NVIDIA GeForce RTX 3060 Laptop GPU'),
    ('iris', {'VK_DRIVER_FILES': str(driver)}, 'Intel(R) Iris(R) Xe Graphics'),
]):
    folder = out / name; folder.mkdir()
    selected_env = {'WGPU_BACKEND': 'vulkan', **override, 'TEMP': str(folder), 'TMP': str(folder)}
    actors.append(dict(index=index, name=name, folder=str(folder), environment=selected_env, expectedAdapter=expected_adapter,
                       command=[str(exe), str(out / 'colors.json'), str(folder)]))
policy.update(inputs=inputs, executable=str(exe), executableSha256=digest(exe), actors=actors,
              removedEnvironment=['VK_DRIVER_FILES', 'VK_ICD_FILENAMES', 'VK_ADD_DRIVER_FILES', 'VK_LOADER_DRIVERS_SELECT', 'VK_LOADER_DRIVERS_DISABLE'])
write(out / 'capture-contract.json', policy)
inputs[str(out / 'capture-contract.json')] = digest(out / 'capture-contract.json')
for p, h in inputs.items(): assert digest(p) == h, p
environment = {k: v for k, v in os.environ.items() if k not in policy['removedEnvironment'] and not k.startswith(('AIGAME_', 'R10_', 'R13_'))}
outcomes = []
for actor in actors:
    folder = Path(actor['folder'])
    with (folder / 'stdout.txt').open('xb') as stdout, (folder / 'stderr.txt').open('xb') as stderr:
        child = subprocess.Popen(actor['command'], cwd=ROOT, env={**environment, **actor['environment']}, stdout=stdout, stderr=stderr, creationflags=subprocess.CREATE_NO_WINDOW)
        write(folder / 'started.json', dict(pid=child.pid, command=actor['command'])); timed_out = False
        try: code = child.wait(timeout=90)
        except subprocess.TimeoutExpired: timed_out = True; child.kill(); code = child.wait()
    parsed = json.loads((folder / 'stdout.txt').read_text(encoding='utf8')) if code == 0 else None
    passed = (code == 0 and not timed_out and parsed['status'] == 'PASS_NEUTRAL_MSAA_COLOR_OUTPUT_CAPTURE_ONLY'
              and actor['expectedAdapter'] in parsed['adapter'] and 'backend: Vulkan' in parsed['adapter'])
    row = dict(name=actor['name'], pid=child.pid, exitCode=code, timedOut=timed_out, command=actor['command'], selectedEnvironment=actor['environment'],
               status='PASS' if passed else 'FAIL', actualReport=parsed)
    write(folder / 'outcome.json', row); outcomes.append(row)
    print(json.dumps(dict(name=actor['name'], pid=child.pid, exitCode=code, status=row['status'])), flush=True)
changed = [p for p, h in inputs.items() if digest(p) != h]
write(out / 'result.json', dict(identity=policy['identity'], status='PASS_TWO_NEUTRAL_GPU_MSAA_OUTPUT_CAPTURES_ONLY' if all(c['status'] == 'PASS' for c in outcomes) and not changed else 'FAIL',
    actors=outcomes, hashes=inputs, artifactHashes={str(p): digest(p) for p in out.rglob('*') if p.is_file()}, changedInputs=changed,
    originalTestExecutions=0, productRebuilt=False, originalOraclesTolerancesAndBudgetsChanged=False, qualification='NOT_RUN', formalAdmission=False))
print(json.dumps(dict(root=str(out), receipt=str(out / 'result.json'), colors=len(colors), originalTestExecutions=0)), flush=True)
