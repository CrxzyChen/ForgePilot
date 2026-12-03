"""Fixed original12 journeys on the currently attached96/144DPI displays."""
import hashlib
import json
from pathlib import Path

original = Path('scripts/engine/run-r16-player-gpu-close.py')
source = original.read_text(encoding='utf8')
prior150 = json.loads(Path('artifacts/engine-functional/r16-player-gpu-close-dpi150/run-_zo84tfq/result.json').read_text(encoding='utf8'))
assert prior150['status'] == 'PASS_SCOPED_COLLECTION'
for p in ['scripts/engine/measure-r16-player-input-latency-dpi150.py', 'scripts/engine/measure-r16-player-gpu-close-dpi150.py']:
    expected = prior150['hashes'][str(Path(p).resolve())]
    assert hashlib.sha256(Path(p).read_bytes()).hexdigest() == expected
changes = {
    "helpers = {1:'scripts/engine/measure-r16-player-input-latency.py', 2:'scripts/engine/measure-r16-player-input-latency-dpi200.py'}": "helpers = {1:'scripts/engine/measure-r16-player-input-latency.py', 1.5:'scripts/engine/measure-r16-player-input-latency-dpi150.py'}",
    "for p in [*helpers.values(), wrapper]:": "for p in ['scripts/engine/measure-r16-player-input-latency.py', 'scripts/engine/measure-r16-player-input-latency-dpi200.py', wrapper]:",
    "binding_path, baseline_path, original_path, depfile, Path(__file__), Path(sys.executable),": "binding_path, baseline_path, original_path, depfile, Path(__file__), Path(sys.executable), 'scripts/engine/run-r16-player-gpu-close.py', 'scripts/engine/measure-r16-player-gpu-close-dpi150.py', 'docs/testing/R16-PLAYER-GPU-CLOSE-DPI150-v1.json',",
    "base = ROOT/'artifacts/engine-functional/r16-player-gpu-close'": "base = ROOT/'artifacts/engine-functional/r16-player-gpu-close-current'",
    "for dpi in [1, 2]:": "for dpi in [1, 1.5]:",
    "'-X', 'utf8', wrapper, helpers[dpi]": "'-X', 'utf8', ('scripts/engine/measure-r16-player-gpu-close-dpi150.py' if dpi == 1.5 else wrapper), helpers[dpi]",
    "nativeBuild=str(binding_path), hardwareBefore=before": "nativeBuild=str(binding_path), dpiSelection=[1, 1.5], supplementalProfile='docs/testing/R16-PLAYER-GPU-CLOSE-DPI150-v1.json', missingCurrentDpi=[192], hardwareBefore=before",
}
for old, new in changes.items():
    assert source.count(old) == 1, old
    source = source.replace(old, new)
exec(compile(source, str(original), 'exec'))
