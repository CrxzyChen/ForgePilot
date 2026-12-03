"""Freeze current SDK audio exports and exact independent private material inputs."""
import hashlib
import json
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r16-original-audio-images'
BASE.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='prepared-', dir=BASE))
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))


def digest(path):
    with Path(path).open('rb') as stream: return hashlib.file_digest(stream, 'sha256').hexdigest()


def write(path, value):
    with Path(path).open('x', encoding='utf8') as stream: json.dump(value, stream, indent=2)


binding_path = ROOT / 'artifacts/engine-functional/r16-model-read-diagnostic/fix-9a1hbcbd/test-binding.json'
binding = read(binding_path)
inputs = dict(binding['sourceHashes'])
assert len(inputs) == 1682
for p, h in inputs.items(): assert digest(p) == h, p


def bind(path):
    p = str(Path(path).resolve()); h = digest(p)
    assert p not in inputs or inputs[p] == h
    inputs[p] = h


producer = ROOT / 'scripts/engine/prepare-r16-original-audio-image-fixtures-v2.mjs'
pending = [producer]; visited = set()
while pending:
    source = pending.pop().resolve()
    if source in visited: continue
    visited.add(source); bind(source)
    if source.suffix not in ('.ts', '.mjs', '.js'): continue
    for spec in re.findall(r'(?:from\s*|import\s*\(\s*|import\s*)[\'\"](\.[^\'\"]+)[\'\"]', source.read_text(encoding='utf8')):
        path = source.parent / spec
        candidates = [path, path.with_suffix('.ts')] if path.suffix == '.js' else [path, path.with_suffix('.ts'), path / 'index.ts']
        found = next((p for p in candidates if p.is_file()), None)
        assert found is not None, (source, spec)
        pending.append(found)
for directory in ['templates', 'schemas', 'sdk/game-sdk', 'node_modules/typescript', 'node_modules/esbuild', 'node_modules/@esbuild/win32-x64',
                  'node_modules/ajv', 'node_modules/ajv-formats', 'node_modules/fast-uri', 'node_modules/fast-deep-equal', 'node_modules/json-schema-traverse', 'node_modules/require-from-string']:
    for p in sorted((ROOT / directory).rglob('*')):
        if p.is_file(): bind(p)
node = Path(shutil.which('node')).resolve()
ledger = ROOT / 'artifacts/engine-functional/R16/P86-02/run-bu0j6lpg/result.json'
runner = ROOT / 'scripts/engine/run-r16-original-audio-images.py'
for p in [Path(__file__), runner, ROOT / 'scripts/engine/check-r16-original-audio-images.py', binding_path, Path(binding['snapshot']), node, Path(sys.executable),
          ledger, ROOT / 'docs/testing/ROUND-16-CRITERIA.md', ROOT / 'lib/roadmap.ts', ROOT / 'docs/design/ENGINE-FUNCTIONAL-PLAN.json']:
    bind(p)
audio = out / 'audio-exports'; audio.mkdir()
config = out / 'producer-contract.json'
write(config, dict(inputs=inputs, output=str(audio)))
bind(config)
with (out / 'producer-stdout.txt').open('xb') as stdout, (out / 'producer-stderr.txt').open('xb') as stderr:
    completed = subprocess.run([str(node), str(producer), str(config)], cwd=ROOT, stdout=stdout, stderr=stderr, timeout=90)
write(out / 'producer-outcome.json', dict(exitCode=completed.returncode))
assert completed.returncode == 0, str(out / 'producer-stderr.txt')
production = read(audio / 'producer-result.json')
for p, h in production['generatedFiles'].items(): assert digest(p) == h; bind(p)
for p in [audio / 'producer-result.json', *out.glob('producer-*')]: bind(p)
folder = out / 'case-2'; folder.mkdir(); resources = folder / 'resources'; resources.mkdir()
prior = ROOT / 'artifacts/engine-functional/r15-material-image-after/run-SXbaSt'
snapshot = prior / 'actual-sdk-snapshots.json'; copied = folder / 'snapshots.json'
shutil.copyfile(snapshot, copied); copies = []
for source, destination in [(snapshot, copied), *[(prior / 'material-image-source' / 'assets' / name, resources / 'assets' / name) for name in ['plane.glb', 'normal.png', 'mr.png', 'mask.png']]]:
    if not destination.exists(): destination.parent.mkdir(parents=True, exist_ok=True); shutil.copyfile(source, destination)
    assert digest(source) == digest(destination); bind(source); bind(destination)
    copies.append(dict(source=str(source), copy=str(destination), sha256=digest(source)))
assert len(read(copied)) == 7
projection = out / 'fixture-projection.json'
write(projection, dict(copies=copies, privateMaterialSnapshotsOnly=True, historicalProjectSdkAdmission=False)); bind(projection)
cases = [dict(id=name, target='player', environment={'AIGAME_AUDIO_RESOURCE_PACKAGES': str(audio)}, gpuEvidence='none') for name in [
    'native_audio_validation::tests::native_audio_decode_real_package_verifier', 'native_resources::tests::native_audio_catalog_consumes_ordinary_packages']]
cases.append(dict(id='native_material_images::tests::actual_source_data_images_sample_linear_and_scalar_updates_reuse_material_bindings', target='player',
                  environment={'AIGAME_R15_MATERIAL_IMAGE_ROOT': str(resources), 'AIGAME_R15_MATERIAL_IMAGE_SNAPSHOTS': str(copied), 'WGPU_BACKEND': 'vulkan', 'AIGAME_ANIMATION_PROFILE': '1'}, gpuEvidence='logged-renderer'))
for index in [0, 1]: (out / f'case-{index}').mkdir()
for p, h in inputs.items(): assert digest(p) == h, p
contract = out / 'contract.json'
scope = ('Three unchanged original R16-ledger tests:current SDK compiler exports for2D/3D/mixed fresh audio-metadata projects and real package verifier/hash tamper, '
         'private native image sampling/cache/scalar148byte upload/release using5 exact neutral copies. Current1682-input opt3 Debug test build. '
         'No historical project admission, actual audio signal/playback/second-output, Release, StudioGPU/RSS/full600-frame/two-host/global/formal qualification.')
write(contract, dict(identity='r16-original-audio-images/1', cases=cases, inputs=inputs, testExecutable=binding['snapshot'], testExecutableSha256=binding['sha256'],
                     testBuildBinding=str(binding_path), originalLedger=str(ledger), producer=str(audio / 'producer-result.json'), runner=str(runner), scope=scope,
                     removedEnvironment=['VK_DRIVER_FILES', 'VK_ICD_FILENAMES', 'VK_ADD_DRIVER_FILES', 'VK_LOADER_DRIVERS_SELECT', 'VK_LOADER_DRIVERS_DISABLE']))
write(out / 'audit-contract.json', dict(identity='r16-original-audio-images-audit/1', inputs={**inputs, str(contract): digest(contract)}, receipt=str(out / 'result.json'), runner=str(runner), output=str(out / 'audit-result.json')))
print(json.dumps(dict(root=str(out), inputs=len(inputs), currentSdkExports=3, privateMaterialCopies=5)))
