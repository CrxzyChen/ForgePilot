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
BASE = ROOT / 'artifacts/engine-functional/r16-original-animation-projection'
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


producer = ROOT / 'scripts/engine/prepare-r16-original-animation-projection-fixtures.mjs'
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
runner = ROOT / 'scripts/engine/run-r16-original-animation-projection.py'
for p in [Path(__file__), runner, ROOT / 'scripts/engine/check-r16-original-animation-projection.py', binding_path, Path(binding['snapshot']), node, Path(sys.executable),
          ledger, ROOT / 'docs/testing/ROUND-16-CRITERIA.md', ROOT / 'lib/roadmap.ts', ROOT / 'docs/design/ENGINE-FUNCTIONAL-PLAN.json']:
    bind(p)
audio = out / 'fresh-exports'; audio.mkdir()
neutral_inputs={}
for materials in [1,4,8]:
    root=ROOT / 'artifacts/r10-animation-playback-input-v1' / f'materials-{materials}'
    snapshot=root / 'tick-0.json'; source=root / 'animations/source.animation.json'
    bind(snapshot);bind(source);rows=[]
    for p in sorted((root / 'models').rglob('*')):
        if p.is_file():bind(p);rows.append(dict(source=str(p),relativePath=str(p.relative_to(root)),sha256=digest(p)))
    for part in range(materials):
        p=root / f'part-{part}.glb';bind(p);rows.append(dict(source=str(p),relativePath=str(p.relative_to(root)),sha256=digest(p)))
    neutral_inputs[str(materials)]=dict(snapshot=str(snapshot),animationSource=str(source),resources=rows)
runtime=ROOT / 'target/debug/game-runtime.exe';bind(runtime)
assert digest(runtime)=='15cec297aad4001694663dae5918b0cb4971983844fd687fa2a122dc7956ee49'
bind(ROOT / 'scripts/r10/native-animation-projection-fixture.ts')
config = out / 'producer-contract.json' 
write(config, dict(inputs=inputs, output=str(audio), neutralInputs=neutral_inputs, runtimeExecutable=str(runtime),runtimeExecutableSha256=digest(runtime)))
bind(config)
with (out / 'producer-stdout.txt').open('xb') as stdout, (out / 'producer-stderr.txt').open('xb') as stderr:
    completed = subprocess.run([str(node), str(producer), str(config)], cwd=ROOT, stdout=stdout, stderr=stderr, timeout=90)
write(out / 'producer-outcome.json', dict(exitCode=completed.returncode))
assert completed.returncode == 0, str(out / 'producer-stderr.txt')
production = read(audio / 'producer-result.json')
for p, h in production['generatedFiles'].items(): assert digest(p) == h; bind(p)
for p in [audio / 'producer-result.json', *out.glob('producer-*')]: bind(p)
images=out / 'native-images';images.mkdir()
cases=[dict(id='native_animation_projection_test::ordinary_animation_clocks_project_identically_in_studio_and_player',target='player',stage=None,
            environment={'R10_NATIVE_ANIMATION_FIXTURE':production['fixture'],'R10_NATIVE_ANIMATION_OUTPUT':str(images),'WGPU_BACKEND':'vulkan','AIGAME_ANIMATION_PROFILE':'1'},
            outputDirectory=str(images),gpuEvidence='logged-renderer')]
(out / 'case-0').mkdir()
for p, h in inputs.items(): assert digest(p) == h, p
contract = out / 'contract.json'
scope = ('One unchanged original R16-ledger animation projection test on three1/4/8-part two-actor ordinary projects freshly created with current installed SDK. '
         'Only individually addressed neutral meshes/import bytes and initial state/source descriptors reused, no historical project/SDK copied or admitted. '
         'Current compiler exports and three real current runtime source sessions20ticks each, original pause/resume/seek/speed controls and converted-object deltas, '
         'tick5save/load source fixture preparation retained,12fresh source frame payloads at0/3/4/20. Original native Player20steps per project,1e-12numeric parity, '
         '24actualGPU frame captures/exact RGBA comparisons/paused left-half/motion and conversion delta assertions unchanged. Current1682-input Debugopt3 test binding. '
         'No actual StudioElectron window,worker-host/MCP variants,controller3,Release,StudioGPU/RSS,full600-frame/two-host/global/formal qualification.')
write(contract, dict(identity='r16-original-animation-projection/1', cases=cases, inputs=inputs, testExecutable=binding['snapshot'], testExecutableSha256=binding['sha256'],
                     testBuildBinding=str(binding_path), originalLedger=str(ledger), producer=str(audio / 'producer-result.json'), runner=str(runner), scope=scope,
                     removedEnvironment=['VK_DRIVER_FILES', 'VK_ICD_FILENAMES', 'VK_ADD_DRIVER_FILES', 'VK_LOADER_DRIVERS_SELECT', 'VK_LOADER_DRIVERS_DISABLE']))
write(out / 'audit-contract.json', dict(identity='r16-original-animation-projection-audit/1', inputs={**inputs, str(contract): digest(contract)}, receipt=str(out / 'result.json'), runner=str(runner), output=str(out / 'audit-result.json')))
print(json.dumps(dict(root=str(out), inputs=len(inputs), freshSdkPackages=3, nativeProcesses=1)))
