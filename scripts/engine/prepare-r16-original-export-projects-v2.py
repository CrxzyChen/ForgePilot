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
BASE = ROOT / 'artifacts/engine-functional/r16-original-export-projects'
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


producer = ROOT / 'scripts/engine/prepare-r16-original-export-fixtures-v2.mjs'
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
for p in [ROOT / 'scripts/check-r10-native-exported-save.ts', ROOT / 'scripts/check-r10-native-scene-resources.ts', ROOT / 'tests/fixtures/r10-ui-source/menu.ui.json']: bind(p)
node = Path(shutil.which('node')).resolve()
ledger = ROOT / 'artifacts/engine-functional/R16/P86-02/run-bu0j6lpg/result.json'
runner = ROOT / 'scripts/engine/run-r16-original-export-projects.py'
for p in [Path(__file__), runner, ROOT / 'scripts/engine/check-r16-original-export-projects-v2.py', binding_path, Path(binding['snapshot']), node, Path(sys.executable),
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
projects = production['projects']
storage=out / 'save-storage';storage.mkdir()
cases=[dict(id='native_player::scenes::tests::player_scenes_exported_package_actor',target='player',stage=None,
            environment={'R10_PLAYER_SCENES_PACKAGE':projects[0]['package']},outputDirectory=projects[0]['root'],gpuEvidence='none')]
for stage in ['writer','reader']:
    cases.append(dict(id='native_player_worker::save_tests::scene_restore_tests::exported_scene_save_actor',target='player',stage=stage,
                      environment={'R10_EXPORTED_SAVE_PACKAGE':projects[1]['package'],'R10_EXPORTED_SAVE_STORAGE':str(storage),'R10_EXPORTED_SAVE_ACTOR':stage,
                                   'WGPU_BACKEND':'vulkan','AIGAME_ANIMATION_PROFILE':'1'},outputDirectory=str(storage),gpuEvidence='logged-renderer'))
cases.append(dict(id='native_scene_resource_tests::native_scene_resource_commit_cancels_and_retains_across_100_switches',target='player',stage=None,
                  environment={'AIGAME_SCENE_RESOURCE_PACKAGE':projects[2]['package'],'WGPU_BACKEND':'vulkan','AIGAME_ANIMATION_PROFILE':'1'},
                  outputDirectory=projects[2]['root'],gpuEvidence='logged-renderer'))
cases.append(dict(id='native_ui_bundle::tests::ordinary_export_opens_without_source_checkout',target='player',stage=None,
                  environment={'AIGAME_UI_BUNDLE_PROJECT':projects[3]['package'],'AIGAME_UI_EXPECTED_TEXT':projects[3]['expectedText']},
                  outputDirectory=projects[3]['root'],gpuEvidence='none'))
for index in range(5): (out / f'case-{index}').mkdir()
for p, h in inputs.items(): assert digest(p) == h, p
contract = out / 'contract.json'
scope = ('Four unchanged original R16-ledger identities via five original exact processes: fresh current SDK scene switch/target tick; '
         'cross-process writer/reader scene save with spawned object/events/random/system/input/checkpoint continuation and blue actual GPU pixels; '
         '100scene commits with actual async decode cancellation/shared allocation/release; ordinary compiled UI with expected updated text and full nested-scene hash rejection branch. '
         'Current1682-input Debugopt3 source binding; original fixture authoring values recreated under current templates, no historical projects/SDK admitted. '
         'No ordinary window/input,physical device/audio,Release,StudioGPU/RSS,full600-frame/two-host/global/formal qualification.')
write(contract, dict(identity='r16-original-export-projects/1', cases=cases, inputs=inputs, testExecutable=binding['snapshot'], testExecutableSha256=binding['sha256'],
                     testBuildBinding=str(binding_path), originalLedger=str(ledger), producer=str(audio / 'producer-result.json'), runner=str(runner), scope=scope,
                     removedEnvironment=['VK_DRIVER_FILES', 'VK_ICD_FILENAMES', 'VK_ADD_DRIVER_FILES', 'VK_LOADER_DRIVERS_SELECT', 'VK_LOADER_DRIVERS_DISABLE']))
write(out / 'audit-contract.json', dict(identity='r16-original-export-projects-audit/1', inputs={**inputs, str(contract): digest(contract)}, receipt=str(out / 'result.json'), runner=str(runner), output=str(out / 'audit-result.json')))
print(json.dumps(dict(root=str(out), inputs=len(inputs), freshSdkPackages=4, nativeProcesses=5)))
