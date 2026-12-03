"""Freeze one original dispatch timestamp test against the existing current opt3 debug build."""
import hashlib
import json
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r16-original-skin-timestamps'
BASE.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='prepared-', dir=BASE))
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))


def digest(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def write(path, value):
    with Path(path).open('x', encoding='utf8') as stream:
        json.dump(value, stream, indent=2)


binding_path = ROOT / 'artifacts/engine-functional/r16-model-read-diagnostic/fix-9a1hbcbd/test-binding.json'
binding = read(binding_path)
inputs = dict(binding['sourceHashes'])
assert len(inputs) == 1682
for p, h in inputs.items():
    assert digest(p) == h, p


def bind(path):
    p = str(Path(path).resolve())
    h = digest(p)
    assert p not in inputs or inputs[p] == h
    inputs[p] = h


reference = ROOT / 'scripts/engine/reference-r16-original-skin-timestamps.mjs'
pending = [reference]
visited = set()
while pending:
    source = pending.pop().resolve()
    if source in visited:
        continue
    visited.add(source)
    bind(source)
    if source.suffix not in ('.ts', '.mjs', '.js'):
        continue
    for spec in re.findall(r'(?:from\s*|import\s*\(\s*|import\s*)[\'\"](\.[^\'\"]+)[\'\"]', source.read_text(encoding='utf8')):
        path = source.parent / spec
        candidates = [path, path.with_suffix('.ts')] if path.suffix == '.js' else [path]
        found = next((p for p in candidates if p.is_file()), None)
        assert found is not None, (source, spec)
        pending.append(found)

runner = ROOT / 'scripts/engine/run-r16-original-skin-timestamps.py'
auditor = ROOT / 'scripts/engine/check-r16-original-skin-timestamps.py'
ledger = ROOT / 'artifacts/engine-functional/R16/P86-02/run-bu0j6lpg/result.json'
node = Path(shutil.which('node')).resolve()
for p in (Path(__file__), runner, auditor, binding_path, Path(binding['snapshot']), node, Path(sys.executable),
          ledger, ROOT / 'docs/testing/ROUND-16-CRITERIA.md', ROOT / 'lib/roadmap.ts', ROOT / 'docs/design/ENGINE-FUNCTIONAL-PLAN.json'):
    bind(p)
name = 'animation_skinning::benchmarks::measures_native_skinning_gpu_timestamps'
reference_output = out / 'original-source-preservation.json'
preparation = out / 'preparation-contract.json'
write(preparation, dict(originalAssertionId='crates/player/src/animation_gpu_benchmark.rs::measures_native_skinning_gpu_timestamps::1',
                        referenceOutput=str(reference_output), inputs=inputs))
bind(preparation)
with (out / 'reference-stdout.txt').open('xb') as stdout, (out / 'reference-stderr.txt').open('xb') as stderr:
    completed = subprocess.run([str(node), str(reference), str(preparation)], cwd=ROOT, stdout=stdout, stderr=stderr, timeout=60)
write(out / 'reference-outcome.json', dict(exitCode=completed.returncode))
assert completed.returncode == 0, str(out / 'reference-stderr.txt')
for p in [reference_output, *out.glob('reference-*')]:
    bind(p)
for p, h in inputs.items():
    assert digest(p) == h, p
contract = out / 'contract.json'
scope = ('One unchanged original hardware timestamp test, current1682-input opt3 debug build (debug assertions enabled), '
         'default process Vulkan discovery,1024/16384/65536vertices,100ticks each/10warmup/90measured, '
         'first/last actual GPU readbacks checked at original1e-5. Dispatch-only timestamps and CPU validate/allocate/encode '
         'and submit/readback-inclusive observations; no raw timestamps or vertex streams exported by original test, '
         'no Release, rendering, Studio/mainpass8ms, frame-rate, VRAM peak, RSS, source/SDK/two-host/formal qualification.')
write(contract, dict(identity='r16-original-skin-timestamps/1', id=name, inputs=inputs,
                     testExecutable=binding['snapshot'], testExecutableSha256=binding['sha256'], testBuildBinding=str(binding_path),
                     originalLedger=str(ledger), reference=str(reference_output), runner=str(runner),
                     environment={'WGPU_BACKEND': 'vulkan', 'AIGAME_P52_GPU_BENCHMARK': str(out / 'native-output')},
                     removedEnvironment=['VK_DRIVER_FILES', 'VK_ICD_FILENAMES', 'VK_ADD_DRIVER_FILES', 'VK_LOADER_DRIVERS_SELECT', 'VK_LOADER_DRIVERS_DISABLE'],
                     scope=scope))
write(out / 'audit-contract.json', dict(identity='r16-original-skin-timestamps-audit/1', inputs={**inputs, str(contract): digest(contract)},
                                      receipt=str(out / 'result.json'), runner=str(runner), output=str(out / 'audit-result.json')))
print(json.dumps(dict(root=str(out), inputs=len(inputs), currentBuildReused=True, profile=binding['compilerProfile'])))
