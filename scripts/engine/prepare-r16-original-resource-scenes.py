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
BASE = ROOT / 'artifacts/engine-functional/r16-original-resource-scenes'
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


producer = ROOT / 'scripts/engine/prepare-r16-original-resource-scene-fixtures.mjs'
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
runner = ROOT / 'scripts/engine/run-r16-original-resource-scenes.py'
for p in [Path(__file__), runner, ROOT / 'scripts/engine/check-r16-original-resource-scenes.py', binding_path, Path(binding['snapshot']), node, Path(sys.executable),
          ledger, ROOT / 'docs/testing/ROUND-16-CRITERIA.md', ROOT / 'lib/roadmap.ts', ROOT / 'docs/design/ENGINE-FUNCTIONAL-PLAN.json']:
    bind(p)
audio = out / 'fresh-exports'; audio.mkdir()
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
r13_output = out / 'r13-output'; r13_output.mkdir()
shutil.copyfile(audio / 'r13-frames.json', r13_output / 'frames.json'); bind(r13_output / 'frames.json')
projects = production['projects']
cases = [dict(id='r12_resource_tests::shared_catalog_hot_ticks_release_cycles_and_device_generations', target='player',stage=None,
              environment={'AIGAME_R12_RESOURCE_PACKAGE': projects[0]['package'], 'WGPU_BACKEND':'vulkan','AIGAME_ANIMATION_PROFILE':'1'},
              outputDirectory=projects[0]['root'],gpuEvidence='logged-renderer')]
for stage in ['switch','writer','reader']:
    cases.append(dict(id='r13_scene_tests::exported_neutral_scene_journey',target='player',stage=stage,
                      environment={'R13_PLAYER_PACKAGE':projects[1]['package'],'R13_PLAYER_OUTPUT':str(r13_output),'R13_PLAYER_STAGE':stage},
                      outputDirectory=str(r13_output),gpuEvidence='none'))
for index in range(4): (out / f'case-{index}').mkdir()
for p, h in inputs.items(): assert digest(p) == h, p
contract = out / 'contract.json'
scope = ('Two unchanged original R16-ledger identities via four original exact processes: fresh current SDK1024-object4mesh8image resource package, '
         '120warm/600hot ticks/30release cycles/4explicit real GPU generations; fresh three256-object scene package600-input fixture '
         'and original switch30/writer3scenes/reader3scenes branches with complete native state continuation. Current1682-input Debugopt3 source binding. '
         'No historical project admission; scoped offscreen/Worker only, no Release, actual physical device loss, StudioGPU/RSS, window/two-host/global/formal qualification. '
         'R13 external memory handshake remains off, explicitly not measured; original time,endpoint RSS,counters,state,hash and budget assertions unchanged.')
write(contract, dict(identity='r16-original-resource-scenes/1', cases=cases, inputs=inputs, testExecutable=binding['snapshot'], testExecutableSha256=binding['sha256'],
                     testBuildBinding=str(binding_path), originalLedger=str(ledger), producer=str(audio / 'producer-result.json'), runner=str(runner), scope=scope,
                     removedEnvironment=['VK_DRIVER_FILES', 'VK_ICD_FILENAMES', 'VK_ADD_DRIVER_FILES', 'VK_LOADER_DRIVERS_SELECT', 'VK_LOADER_DRIVERS_DISABLE']))
write(out / 'audit-contract.json', dict(identity='r16-original-resource-scenes-audit/1', inputs={**inputs, str(contract): digest(contract)}, receipt=str(out / 'result.json'), runner=str(runner), output=str(out / 'audit-result.json')))
print(json.dumps(dict(root=str(out), inputs=len(inputs), freshSdkPackages=2, nativeProcesses=4)))
