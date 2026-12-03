"""Bind the original R17 authorization actor to a verified current private build."""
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


base = ROOT / 'artifacts/engine-functional/r17-current-authorization'
base.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='prepared-', dir=base))
build_path = ROOT / 'artifacts/engine-functional/r16-retired-input-feedback/build-1f37ep9k/result.json'
prior_path = ROOT / 'artifacts/engine-functional/r17-mcp-output-native/prepared-hSm0EL/prepared.json'
build, prior = read(build_path), read(prior_path)
assert build['status'] == 'PASS'
assert build['failures'] == build['skips'] == build['changedInputs'] == []
sources = {}


def bind(p, expected=None):
    p = Path(p).resolve()
    digest = sha(p)
    assert expected is None or digest == expected, 'CHANGED_INPUT:' + str(p)
    assert str(p) not in sources or sources[str(p)] == digest
    sources[str(p)] = digest


for p, h in {**build['hashes'], **build['artifactHashes']}.items():
    bind(p, h)
for p in [Path(__file__), build_path, prior_path]:
    bind(p)
old_inputs = {str(Path(p).resolve()): h for p, h in {**prior['sources'], **prior['hashes']}.items()}
for p in ['crates/engine-mcp/src/main.rs', 'crates/engine-mcp/Cargo.toml']:
    bind(ROOT / p, old_inputs[str(ROOT / p)])

app = out / 'app'
app.mkdir()
original_app = Path(build['cases'][0]['details']['appRoot'])
shutil.copytree(original_app / 'dist', app / 'dist')
for name in ['assets', 'schemas', 'templates', 'third-party']:
    for p in (ROOT / name).rglob('*'):
        if p.is_file():
            bind(p)
    shutil.copytree(ROOT / name, app / name)
bind(ROOT / 'package.json')
shutil.copyfile(ROOT / 'package.json', app / 'package.json')
(app / 'bin').mkdir()
launcher = Path(prior['applicationRoot']) / 'bin/aigame-mcp.exe'
bind(launcher, old_inputs[str(launcher)])
shutil.copyfile(launcher, app / 'bin/aigame-mcp.exe')
# Preserve the original source/bundled actor's authoring binary equality. These
# are observed helper bytes, not a claim of a fresh Cargo/runtime qualification.
for name in ['kernelctl', 'game-runtime', 'ai-game-player', 'studio-compute-guard', 'ui-runtime-v2']:
    p = ROOT / ('target/debug/' + name + '.exe')
    bind(p)
    shutil.copyfile(p, app / ('bin/' + name + '.exe'))
runtime = ROOT / 'node_modules/electron/dist/electron.exe'
bind(runtime)
prepared = out / 'prepared.json'
save(prepared, dict(identity='r17-current-authorization-delivery/1',
    applicationRoot=str(app), runtimeExecutable=str(runtime), sources=sources, copied={},
    hashes={str(p): sha(p) for p in app.rglob('*') if p.is_file()},
    nativeScope='Original authoring helper binaries hash-bound on both paths; unchanged Rust launcher source reused. No new Cargo, device or performance qualification.',
    qualification='NOT_RUN', formalAdmission=False))
profile_path = ROOT / 'docs/testing/R17-AUTHORIZATION-INTEGRATION-v1.json'
profile = read(profile_path)
profile['preparedDelivery'] = str(prepared)
profile['adaptation'] = 'Current build substitution only; original 15 cases, 72 operations, assertions and fixture unchanged.'
profile_target = out / 'profile.json'
save(profile_target, profile)
original = ROOT / 'scripts/engine/check-r17-authorization-integration.mjs'
source = original.read_text(encoding='utf8')
old = "'docs/testing/R17-AUTHORIZATION-INTEGRATION-v1.json'"
assert source.count(old) == 1
source = source.replace(old, json.dumps(str(profile_target)))
source = re.sub(r"from '(\.[^']+)'", lambda m: 'from ' + json.dumps(os.path.relpath((original.parent / m.group(1)).resolve(), out).replace('\\', '/')), source)
actor = out / 'baseline.mjs'
actor.write_text(source, encoding='utf8')
save(out / 'method.json', dict(identity='r17-current-authorization/1', status='FROZEN_BEFORE_EXECUTION',
    original=str(original), actor=str(actor), prepared=str(prepared),
    scope='Original authorization integration against current bound Studio build; baseline has no review-protocol adaptation.',
    hashes={str(p): sha(p) for p in [Path(__file__), original, profile_path, profile_target, actor, prepared]},
    qualification='NOT_RUN', formalAdmission=False))
print(json.dumps({'out': str(out), 'actor': str(actor), 'prepared': str(prepared)}))
