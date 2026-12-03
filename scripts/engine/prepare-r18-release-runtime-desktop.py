"""Private A/B descriptor: replace only runtime and Player with pinned Release bytes."""
import hashlib
import json
from pathlib import Path
import shutil
import tempfile

ROOT = Path(__file__).resolve().parents[2]


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8'))


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def write(path, value):
    Path(path).write_text(json.dumps(value, indent=2) + '\n', encoding='utf-8')


basis = ROOT / 'artifacts/engine-functional/r18-pose-path/run-1uFP7h/record.json'
assert sha(basis) == 'fa3826c44c65e57cca1c95b9b92d1dad56f18ca81e5b252740b60b57b5660f31'
phase = ROOT / 'artifacts/engine-functional/r18-studio-phases/prepared-egXEBC'
prior = read(phase / 'prepared.json')
for p, h in prior['bindings'].items():
    assert sha(p) == h, p
profile = read(phase / 'profile.json')
desktop = read(profile['preparedDelivery']['path'])
release_path = ROOT / 'artifacts/engine-functional/r18-current-release/prepared-GDRGrJ/build-binding.json'
assert sha(release_path) == 'a8729d7757c083b8da8674ab3f7affaa8c4a191b2ff60bc13d41665d4ec2e393'
release = read(release_path)
for p, h in release['sourceHashes'].items():
    assert sha(p) == h, p
out = Path(tempfile.mkdtemp(prefix='release-runtime-', dir=phase.parent))
app = out / 'app'
original = Path(desktop['applicationRoot'])
for p, h in desktop['hashes'].items():
    source = Path(p)
    assert sha(source) == h, p
    target = app / source.relative_to(original)
    target.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(source, target)
replacements = []
for binary in release['executables']:
    source = Path(binary['path'])
    assert sha(source) == binary['sha256']
    target = app / 'target/debug' / (binary['name'] + '.exe')
    before = sha(target)
    shutil.copyfile(source, target)
    replacements.append({'target': str(target), 'beforeSha256': before,
                         'afterSha256': sha(target), 'releaseBinding': binary})
descriptor = dict(desktop)
descriptor.update(applicationRoot=str(app), hashes={str(p): sha(p) for p in app.rglob('*') if p.is_file()},
                  copied=desktop['copied'] | desktop['hashes'],
                  scope='Private development layout with current Release game-runtime and Player; other native helpers and ordinary Studio bundles unchanged. Not full Release Studio qualification.',
                  replacements=replacements, installed=False, activeClientReplaced=False)
prepared_path = out / 'desktop.json'
write(prepared_path, descriptor)
profile['preparedDelivery'] = {'path': str(prepared_path), 'sha256': sha(prepared_path)}
profile['runtimeBuildPair'] = {'basis': str(basis), 'sha256': sha(basis), 'replacements': replacements}
profile_path = out / 'profile.json'
write(profile_path, profile)
wrapper = (phase / 'main.mjs').read_text(encoding='utf-8')
old_output = json.dumps(str(phase / 'phases.json'))
assert wrapper.count(old_output) == 1
wrapper = wrapper.replace(old_output, json.dumps(str(out / 'phases.json')))
(out / 'main.mjs').write_text(wrapper, encoding='utf-8')
actor = (phase / 'actor.mjs').read_text(encoding='utf-8')
old_wrapper = json.dumps(str(phase / 'main.mjs'))
assert actor.count(old_wrapper) == 1
actor = actor.replace(old_wrapper, json.dumps(str(out / 'main.mjs')))
(out / 'actor.mjs').write_text(actor, encoding='utf-8')
shutil.copyfile(phase / 'worker-edits.json', out / 'worker-edits.json')
bindings = dict(prior['bindings'])
for p in [Path(__file__), basis, release_path, prepared_path, profile_path, out / 'actor.mjs', out / 'main.mjs', out / 'worker-edits.json']:
    bindings[str(p.resolve())] = sha(p)
bindings.update(descriptor['hashes'])
record = {**prior, 'status': 'PREPARED_NOT_EXECUTED', 'actor': str(out / 'actor.mjs'),
          'profile': str(profile_path), 'phaseOutput': str(out / 'phases.json'), 'bindings': bindings,
          'runtimePairScope': descriptor['scope'], 'replacements': replacements}
write(out / 'prepared.json', record)
print(json.dumps({'prepared': str(out / 'prepared.json'), 'actor': record['actor'], 'profile': record['profile']}))
