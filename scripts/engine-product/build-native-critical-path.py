"""Bind a passive observer to all current Rust inputs before and after building."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys

root = Path(__file__).resolve().parents[2]
base = Path(sys.argv[1]).resolve()
assert base.is_relative_to(root / 'artifacts/engine-product/N08')
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
read = lambda p: json.loads(Path(p).read_text(encoding='utf-8'))
write = lambda p, v: Path(p).write_text(json.dumps(v, indent=2), encoding='utf-8')
variant = 'admission' if '--admission' in sys.argv else 'critical'
proof = read(base / (variant+'-proof.json'))
phase = read(base / 'phase-source-diff.json')
for mapping in [proof['originalHashes'], proof['generatedHashes'], phase['originalHashes'], phase['generatedHashes']]:
    for path, expected in mapping.items():
        assert sha(root / path) == expected, path
files = subprocess.check_output(['rg', '--files', 'crates', 'third-party'], cwd=root, text=True, encoding='utf-8').splitlines()
paths = [root / p for p in files if Path(p).suffix in {'.rs', '.wgsl', '.toml', '.lock'}]
paths += [root / 'Cargo.toml', root / 'Cargo.lock', Path(__file__).resolve()]
paths += [p for p in (root / '.cargo').rglob('*') if p.is_file()]
source_hashes = {str(p): sha(p) for p in paths}
protected = {**proof['originalHashes'], **proof['generatedHashes']}
protected.update({str(base / p): sha(base / p) for p in [variant+'-proof.json', 'phase-source-diff.json', 'native_ui_bundle.rs']})
command = ['cargo', 'build', '--offline', '--release', '--manifest-path', str(base / variant / 'Cargo.toml'), '--target-dir', str(root / 'target')]
write(base / 'build-start.json', dict(command=command, sourceHashes=source_hashes, protectedHashes=protected))
with (base / 'build.log').open('xb') as log:
    result = subprocess.run(command, cwd=root, stdout=log, stderr=subprocess.STDOUT, creationflags=subprocess.CREATE_NO_WINDOW)
assert result.returncode == 0, 'BUILD_FAILED: see build.log'
for p, expected in {**source_hashes, **protected}.items():
    assert sha(p) == expected, p
binary = root / ('target/release/ai-game-player-drawable-admission-observer.exe' if variant=='admission' else 'target/release/ai-game-player-native-critical-observer.exe')
protected[str(base / variant / 'Cargo.lock')] = sha(base / variant / 'Cargo.lock')
write(base / 'build-binding.json', dict(executable=str(binary), executableSha256=sha(binary), sourceHashes=source_hashes, protectedHashes=protected))
package = root / 'artifacts/engine-product/N08/player-commit-endpoint-B7HBsa/fixture/mixed/engine-profile.player.json'
write(base / 'baseline.json', dict(package=dict(path=str(package), sha256=sha(package)), scope='same neutral load; passive observer, not ordinary performance qualification'))
print(json.dumps(dict(status='BUILT_NOT_RUN', base=str(base), sources=len(source_hashes))))
