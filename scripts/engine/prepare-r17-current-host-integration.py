"""Reuse verified current Studio/native outputs for the original four-host actor."""
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import tempfile

ROOT = Path(__file__).resolve().parents[2]
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))


def sha(p):
    with Path(p).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def save(p, value):
    p.write_text(json.dumps(value, indent=2, ensure_ascii=False) + '\n', encoding='utf8')


base = ROOT / 'artifacts/engine-functional/r17-current-host-integration'
base.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='prepared-', dir=base))
delivery_path = ROOT / 'artifacts/engine-functional/r17-current-authorization/prepared-v80a5wxc/prepared.json'
native_path = ROOT / 'artifacts/engine-functional/r16-current-public-audio/prepared-4SIzYA/host-build-binding.json'
delivery, native = read(delivery_path), read(native_path)
sources = {}


def bind(p, expected=None):
    p = Path(p).resolve()
    h = sha(p)
    assert expected is None or h == expected, 'CHANGED_INPUT:' + str(p)
    assert str(p) not in sources or sources[str(p)] == h
    sources[str(p)] = h


for p, h in {**delivery['sources'], **delivery['copied'], **delivery['hashes']}.items():
    bind(p, h)
assert native['status'] == 'PASS_CURRENT_PRIVATE_HOST_BINARIES'
for p, h in native['sourceHashes'].items():
    bind(p, h)
for p in [Path(__file__), delivery_path, native_path]:
    bind(p)
app = out / 'app'
shutil.copytree(delivery['applicationRoot'], app)
for key, name in [('player', 'ai-game-player'), ('runtime', 'game-runtime'), ('ui', 'ui-runtime-v2')]:
    p = Path(native[key])
    expected = native['binaries'][str(p)]
    bind(p, expected)
    shutil.copyfile(p, app / ('bin/' + name + '.exe'))
hashes = {str(p): sha(p) for p in app.rglob('*') if p.is_file()}
for p, h in hashes.items():
    rel = Path(p).relative_to(app)
    replacement = next((native[k] for k, n in [('player', 'ai-game-player'), ('runtime', 'game-runtime'), ('ui', 'ui-runtime-v2')] if rel.as_posix() == 'bin/' + n + '.exe'), None)
    source = Path(replacement) if replacement else Path(delivery['applicationRoot']) / rel
    assert sources[str(source)] == h, p
prepared = out / 'prepared.json'
save(prepared, dict(identity='r17-current-four-host-delivery/1', applicationRoot=str(app),
    runtimeExecutable=delivery['runtimeExecutable'], sources=sources, copied={}, hashes=hashes,
    nativeBuild=str(native_path), qualification='NOT_RUN', formalAdmission=False))
player_build = out / 'player-build.json'
save(player_build, dict(executableSha256=sha(app / 'bin/ai-game-player.exe'), sourceHashes=native['sourceHashes'],
    originalBuild=str(native_path), originalBuildSha256=sha(native_path), status='UNCHANGED_CURRENT_RELEASE_BUILD_REUSED',
    qualification='NOT_RUN', formalAdmission=False))
profile_path = ROOT / 'docs/testing/R17-HOST-INTEGRATION-v1.json'
profile = read(profile_path)
profile.update(preparedDelivery=str(prepared), playerBuild=str(player_build),
    binaryApplicability='Current unchanged Release source closure and executable bytes, reused from the recorded native build. No new native unit/device qualification.')
profile_target = out / 'profile.json'
save(profile_target, profile)
original = ROOT / 'scripts/engine/check-r17-host-integration.ts'
source = original.read_text(encoding='utf8')
patches = [
    ("'docs/testing/R17-HOST-INTEGRATION-v1.json'", json.dumps(str(profile_target))),
    ("const out = mkdtempSync(join(base, 'run-')), artifacts: string[] = [];", "const out = mkdtempSync(join(base, 'run-')), artifacts: string[] = [];\nprocess.env.AIGAME_COMPUTE_SERVICE_DIRECTORY = join(out, 'source-compute-owner');"),
    ('envelopeClient(seed.roots.mcp, transcript, prepared)', 'envelopeClient(seed.roots.mcp, transcript, { ...prepared, env: { AIGAME_COMPUTE_SERVICE_DIRECTORY: join(out, "bundled-compute-owner") } })'),
]
for before, after in patches:
    assert source.count(before) == 1, before
    source = source.replace(before, after)
source = re.sub(r"from '(\.[^']+)'", lambda m: 'from ' + json.dumps(os.path.relpath((original.parent / m.group(1)).resolve(), out).replace('\\', '/')), source)
actor = out / 'host-integration.ts'
actor.write_text(source, encoding='utf8')
save(out / 'method.json', dict(identity='r17-current-four-host-integration/1', status='FROZEN_BEFORE_EXECUTION',
    original=str(original), actor=str(actor), prepared=str(prepared),
    patches=[dict(before=a, after=b) for a, b in patches],
    scope='Same original completed source fixtures, 24 ticks/input recipe, component equality, source-unavailable portable execution, stale guards and ordinary MCP selection assertions. Only current verified delivery/build selection, separate compute owners and relocated imports.',
    hashes={str(p): sha(p) for p in [Path(__file__), original, actor, profile_path, profile_target, prepared, player_build]},
    copiedFilesVerified=len(hashes), nativeSourceDrift=[], qualification='NOT_RUN', formalAdmission=False))
print(json.dumps({'out': str(out), 'actor': str(actor), 'prepared': str(prepared)}))
