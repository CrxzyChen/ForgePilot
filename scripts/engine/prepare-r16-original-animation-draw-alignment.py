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
BASE = ROOT / 'artifacts/engine-functional/r16-original-player-animation-draw-tests'
BASE.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='aligned-', dir=BASE))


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
    ('frame_batch_pixels_match_uncached', 'AIGAME_FRAME_BATCH_FIXTURE', 'p51-morph-viewport-5ZXOmY/native-fixture.json', 'root'),
    ('renders_authored_project', 'AIGAME_AUTHORED_ANIMATION_PROJECT', 'p50-edited-native-6sRpze/project/projectSnapshot.json', 'direct'),
]
cases, projections, copies = [], [], []
for index, (name, env, relative, mode) in enumerate(entries):
    folder = out / f'case-{index}'
    folder.mkdir()
    original = ROOT / 'artifacts' / relative
    data = json.loads(original.read_text(encoding='utf8'))
    relocations = []
    sources = [(original.parent, [], folder / 'resources')] if mode == 'direct' else ([(Path(data['root']), ['root'], folder / 'resources')] if mode == 'root' else [(Path(item['root']), ['scenarios', i, 'root'], folder / item['kind']) for i,item in enumerate(data['scenarios'])])
    for old_root, tokens, resource_root in sources:
        resource_root.mkdir()
        for prefix in ('assets', 'animations', 'models'):
            for source in sorted((old_root / prefix).rglob('*')):
                if not source.is_file():
                    continue
                assert not source.is_symlink()
                destination = resource_root / source.relative_to(old_root)
                destination.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(source, destination)
                bind(source)
                bind(destination)
                assert digest(source) == digest(destination)
                copies.append(dict(case=index, source=str(source), copy=str(destination), sha256=digest(source)))
        if tokens:
            target = data
            for token in tokens[:-1]: target = target[token]
            prior = target[tokens[-1]]
            target[tokens[-1]] = str(resource_root)
            relocations.append(dict(tokens=tokens, before=prior, after=str(resource_root)))
    if mode == 'direct':
        fixture = sources[0][2] / 'projectSnapshot.json'
        shutil.copyfile(original, fixture)
        bind(original);bind(fixture)
        projections.append(dict(case=index, source=str(original), copy=str(fixture), relocations=[], bytesExact=True))
        selected_environment = {env: str(sources[0][2])}
        provenance = original.parent.parent / 'result.json'
        assert provenance.exists()
        bind(provenance)
    else:
        if mode == 'scenarios':
            prior = data['output']
            data['output'] = str(folder)
            relocations.append(dict(tokens=['output'], before=prior, after=str(folder)))
        fixture = folder / 'fixture.json'
        write(fixture, data)
        bind(original);bind(fixture)
        projections.append(dict(case=index, source=str(original), copy=str(fixture), relocations=relocations, bytesExact=False))
        selected_environment = {env: str(fixture)}
    for report in sorted(original.parent.glob('*result.json')): bind(report)
    selected_environment.update(AIGAME_ANIMATION_PROFILE='1', WGPU_BACKEND='vulkan')
    cases.append(dict(id=f'animation_draw::tests::{name}', target='player', fixture=str(fixture),
        originalAssertionId=f'crates/player/src/animation_draw.rs::{name}::1', hardwareGpu=True,
        environment=selected_environment))

runner = ROOT / 'scripts/engine/run-r16-original-animation-draw-alignment.py'
auditor = ROOT / 'scripts/engine/check-r16-original-animation-draw-alignment.py'
reference = ROOT / 'scripts/engine/reference-r16-original-animation-draw-alignment.mjs'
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
for name in ('result.json','audit-result.json'):
    bind(BASE / 'prepared-alamkr0u' / name)
ledger = ROOT / 'artifacts/engine-functional/R16/P86-02/run-bu0j6lpg/result.json'
bind(ledger)
projection = out / 'fixture-projection.json'
write(projection, dict(projections=projections, copies=copies, allowedResourcePrefixes=['assets', 'animations', 'models'], historicalProjectSdkAdmission=False))
bind(projection)
scope = 'Two unchanged original identities on independently copied already-existing intended skinned morph and authored edited clip neutral resources. Previous mapped-node fixture reached LAST=(0,0), outside the original skinned35counter purpose; previous authored0/30 clip returns same pose by authored key data. Those failures remain preserved/unaccepted variant results; no source/oracle/tick/counter/budget/threshold rewrite. Only new independent intended fixture selection; only private resource-root and output paths relocated, direct snapshots byte-identical. Historical MCP authoring provenance retained but not re-executed or admitted. Current 1682-input debug test binary reused, default installed hardware Vulkan adapter. Original assertions/criteria/limits unchanged. Private original draw/batching/authored/IK/edited definition/skeleton evidence only: no historical project/public SDK admission, real window minimize, whole default suite, Studio main GPU/RSS/two-host qualification or formal roadmap acceptance.'
preparation = out / 'preparation-contract.json'
write(preparation, dict(identity='r16-original-player-animation-draw-alignment-preparation/1', cases=cases, inputs=inputs,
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
write(contract, dict(identity='r16-original-player-animation-draw-alignment-tests/1', cases=cases, inputs=inputs,
    testExecutable=binding['snapshot'], testExecutableSha256=binding['sha256'], testBuildBinding=str(binding_path),
    originalLedger=str(ledger), runner=str(runner), reference=str(out / 'current-ts-reference.json'),
    removedEnvironment=['VK_DRIVER_FILES', 'VK_ICD_FILENAMES', 'VK_ADD_DRIVER_FILES', 'VK_LOADER_DRIVERS_SELECT', 'VK_LOADER_DRIVERS_DISABLE'], scope=scope))
write(out / 'audit-contract.json', dict(identity='r16-original-player-animation-draw-alignment-evidence-audit/1', inputs={**inputs, str(contract): digest(contract)},
    receipt=str(out / 'result.json'), runner=str(runner), output=str(out / 'audit-result.json')))
print(json.dumps(dict(root=str(out), inputs=len(inputs), copies=len(copies), cases=len(cases))))
