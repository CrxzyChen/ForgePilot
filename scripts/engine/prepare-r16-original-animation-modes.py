"""Freeze six original private native fixtures without admitting historical projects."""
import hashlib
import json
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r16-original-player-animation-modes-tests'
BASE.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='prepared-', dir=BASE))


def digest(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def write(path, value):
    with Path(path).open('x', encoding='utf8') as stream:
        stream.write(json.dumps(value, indent=2) + '\n')


binding_path = ROOT / 'artifacts/engine-functional/r16-original-player-motion-math-tests/retest-k2y0l4ew/test-binding.json'
binding = json.loads(binding_path.read_text(encoding='utf8'))
inputs = dict(binding['sourceHashes'])
assert len(inputs) == 1682
for p, h in inputs.items():
    assert digest(p) == h, p


def bind(path):
    p = str(Path(path).resolve())
    h = digest(p)
    assert p not in inputs or inputs[p] == h
    inputs[p] = h


entries = [
    ('renders_layer_binding','AIGAME_LAYER_DRAW_FIXTURE','p49-layer-draw-SpcBlQ/fixture.json','root-output'),
    ('renders_morph','AIGAME_MORPH_DRAW_FIXTURE','p51-morph-viewport-eGF9z2/native-fixture.json','root'),
    ('renders_morph_machine','AIGAME_MORPH_MACHINE_DRAW_FIXTURE','p51-morph-machine-viewport-bGKZQH/native-fixture.json','root'),
    ('renders_retarget','AIGAME_RETARGET_DRAW_FIXTURE','p51-retarget-viewport-qbUfo6/native-fixture.json','root'),
    ('renders_scene_animation','AIGAME_ANIMATED_PROJECT','p48-player-animation-x0weJs/snapshot.json','direct-scene'),
    ('root_motion_world_pose_matches','AIGAME_ROOT_DRAW_SNAPSHOT','p49-layer-root-draw-ijyrDV/snapshot.json','root-motion'),
    ('renders_retarget','AIGAME_RETARGET_DRAW_FIXTURE','p51-retarget-viewport-gQwvxi/native-fixture.json','root'),
]
cases,projections,copies=[],[],[]
for index,(name,env,relative,mode) in enumerate(entries):
    folder=out/f'case-{index}'
    folder.mkdir()
    original=ROOT/'artifacts'/relative
    data=json.loads(original.read_text(encoding='utf8'))
    resource_root=folder/'resources'
    resource_root.mkdir()
    if mode=='direct-scene':old_root=original.parent
    elif mode=='root-motion':
        root_reference=ROOT/'artifacts/p49-layer-draw-SpcBlQ/fixture.json'
        bind(root_reference)
        old_root=Path(json.loads(root_reference.read_text(encoding='utf8'))['root'])
    else:old_root=Path(data['root'])
    def copied(source,destination,kind='neutral-resource'):
        destination.parent.mkdir(parents=True,exist_ok=True)
        assert not source.is_symlink()
        shutil.copyfile(source,destination)
        bind(source);bind(destination)
        assert digest(source)==digest(destination)
        copies.append(dict(case=index,source=str(source),copy=str(destination),sha256=digest(source),kind=kind))
    for prefix in ('assets','animations','models'):
        for source in sorted((old_root/prefix).rglob('*')):
            if source.is_file():copied(source,resource_root/source.relative_to(old_root))
    relocations=[]
    if mode in ('direct-scene','root-motion'):
        fixture=(resource_root/'snapshot.json') if mode=='direct-scene' else (folder/'snapshot.json')
        copied(original,fixture,'private-snapshot')
        selected_environment={env:str(resource_root) if mode=='direct-scene' else str(fixture)}
        if mode=='direct-scene':
            for leaf in ('model.glb','bounds.json'):copied(old_root/leaf,resource_root/leaf)
            declared=data['payload']['drawables'][0]['animation']['descriptorPath']
            assert (resource_root/declared).exists()
        else:selected_environment['AIGAME_ROOT_DRAW_PROJECT']=str(resource_root)
        projections.append(dict(case=index,source=str(original),copy=str(fixture),relocations=[],bytesExact=True))
    else:
        prior=data['root'];data['root']=str(resource_root)
        relocations.append(dict(tokens=['root'],before=prior,after=str(resource_root)))
        if mode=='root-output':
            prior=data['output'];data['output']=str(folder)
            relocations.append(dict(tokens=['output'],before=prior,after=str(folder)))
        fixture=folder/'fixture.json';write(fixture,data);bind(original);bind(fixture)
        selected_environment={env:str(fixture)}
        projections.append(dict(case=index,source=str(original),copy=str(fixture),relocations=relocations,bytesExact=False))
    if index==1:
        baselines=['rest.png','morph-motion.png']
        m=data['snapshot']['payload']['drawables'][0]['morph'];definition=json.loads((resource_root/m['morphPath']).read_text(encoding='utf8'))
        assert data['expression'] is True
        baselines += ['expression-'+t['name'].replace(' ','-').lower()+'.png' for t in definition['targets']]
    elif index==2:baselines=['blend.png','zero.png','one.png']
    else:baselines=[]
    for leaf in baselines:copied(original.parent/leaf,folder/leaf,'historical-webgl-oracle')
    for report in sorted(original.parent.glob('*result.json')):bind(report)
    selected_environment.update(AIGAME_ANIMATION_PROFILE='1',WGPU_BACKEND='vulkan')
    cases.append(dict(id=f'animation_draw::tests::{name}',target='player',fixture=str(fixture),
        originalAssertionId=f'crates/player/src/animation_draw.rs::{name}::1',hardwareGpu=True,environment=selected_environment))

runner = ROOT / 'scripts/engine/run-r16-original-animation-modes.py'
auditor = ROOT / 'scripts/engine/check-r16-original-animation-modes.py'
reference = ROOT / 'scripts/engine/reference-r16-original-animation-modes.mjs'
pending = [reference, ROOT / 'scripts/engine/rust-preservation.ts']
visited = set()
while pending:
    source = pending.pop().resolve()
    if source in visited:
        continue
    visited.add(source)
    bind(source)
    if source.suffix not in ('.ts', '.js', '.mjs'):
        continue
    for spec in re.findall(r'(?:from\s*|import\s*\(\s*|import\s*)[\'\"](\.[^\'\"]+)[\'\"]', source.read_text(encoding='utf8')):
        path = source.parent / spec
        candidates = [path, path.with_suffix('.ts')] if path.suffix == '.js' else [path]
        found = next((p for p in candidates if p.is_file()), None)
        assert found is not None, (source, spec)
        pending.append(found)
for directory in ('schemas', 'sdk/game-sdk'):
    for source in sorted((ROOT / directory).rglob('*')):
        if source.is_file():
            bind(source)
for p in (Path(__file__), runner, auditor, binding_path, Path(binding['snapshot']), Path(sys.executable), ROOT / 'docs/testing/ROUND-16-CRITERIA.md', ROOT / 'lib/roadmap.ts', ROOT / 'docs/design/ENGINE-FUNCTIONAL-PLAN.json'):
    bind(p)
node = Path(shutil.which('node')).resolve()
bind(node)
ledger = ROOT / 'artifacts/engine-functional/R16/P86-02/run-bu0j6lpg/result.json'
bind(ledger)
projection = out / 'fixture-projection.json'
write(projection, dict(projections=projections, copies=copies, allowedResourcePrefixes=['assets', 'animations', 'models'], historicalProjectSdkAdmission=False))
bind(projection)
scope = 'Six unchanged original animation_draw identities in seven owned native processes: layer, full-expression morph, node morph machine, ordinary and root-extracted retarget, analytic scene and root-motion world pose. Neutral resource and historical WebGL oracle bytes copied exactly; only resource-root/output paths relocated, direct snapshots byte-identical. Current 1682-input debug test binary reused, default installed hardware Vulkan adapter. Original assertions/criteria/limits unchanged. Private original animation-mode rendering/bounds/hash/rebuild evidence only; original mean0.1/fraction0.005 morph and root pixel difference<20 assertions unchanged, historical oracle bytes retained, no current WebGL acceptance inference: no historical project/public SDK admission, real window minimize, whole default suite, Studio main GPU/RSS/two-host qualification or formal roadmap acceptance.'
preparation = out / 'preparation-contract.json'
write(preparation, dict(identity='r16-original-player-animation-modes-preparation/1', cases=cases, inputs=inputs,
    referenceOutput=str(out / 'current-ts-reference.json'), command=[str(node), str(reference)], scope=scope))
bind(preparation)
with (out / 'reference-stdout.txt').open('xb') as stdout, (out / 'reference-stderr.txt').open('xb') as stderr:
    completed = subprocess.run([str(node), str(reference), str(preparation)], cwd=ROOT, stdout=stdout, stderr=stderr, timeout=60)
write(out / 'reference-outcome.json', dict(exitCode=completed.returncode, command=[str(node), str(reference), str(preparation)]))
assert completed.returncode == 0, str(out / 'reference-stderr.txt')
for p in out.glob('reference-*'):
    bind(p)
bind(out / 'current-ts-reference.json')
for p, h in inputs.items():
    assert digest(p) == h, p
contract = out / 'contract.json'
write(contract, dict(identity='r16-original-player-animation-modes-tests/1', cases=cases, inputs=inputs,
    testExecutable=binding['snapshot'], testExecutableSha256=binding['sha256'], testBuildBinding=str(binding_path),
    originalLedger=str(ledger), runner=str(runner), reference=str(out / 'current-ts-reference.json'),
    removedEnvironment=['VK_DRIVER_FILES', 'VK_ICD_FILENAMES', 'VK_ADD_DRIVER_FILES', 'VK_LOADER_DRIVERS_SELECT', 'VK_LOADER_DRIVERS_DISABLE'], scope=scope))
write(out / 'audit-contract.json', dict(identity='r16-original-player-animation-modes-evidence-audit/1', inputs={**inputs, str(contract): digest(contract)},
    receipt=str(out / 'result.json'), runner=str(runner), output=str(out / 'audit-result.json')))
print(json.dumps(dict(root=str(out), inputs=len(inputs), copies=len(copies), cases=len(cases))))
