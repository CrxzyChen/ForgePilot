"""Prepare current isolated native delivery, preserving all historical inputs."""
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[2]


def read(p):
    return json.loads((ROOT / p).read_text(encoding='utf8'))


def sha(p):
    return hashlib.sha256((ROOT / p).read_bytes()).hexdigest()


def prepare():
    profile_path = 'docs/testing/R17-NATIVE-LAUNCHER-TAIL-v1.json'
    profile = read(profile_path)
    old_path, build_path = profile['preparedBaseline'], profile['currentPlayerBuild']
    old, build = read(old_path), read(build_path)
    assert old['status'] == 'PREPARED_NOT_MEASURED'
    assert build['status'] == 'PASS_CURRENT_PRIVATE_RELEASE_BUILD_ONLY'
    assert sha(build['executable']) == build['executableSha256']
    for p, h in {**build['sourceHashes'], **build['protectedHashes']}.items():
        assert sha(p) == h, p
    matrix = read(old['completedNodeMatrix'])
    assert matrix['status'] == 'COLLECTED' and len(matrix['cells']) == 18
    assert not matrix['changedInputs'] and 'active' not in matrix
    resource = read(old['resourceReceipt'])
    assert resource['status'] == 'PASS'
    allowed = {str((ROOT / p).resolve()): p for p in profile['playerSourceReplacement']}
    historical = {**old['hashes'], **resource['hashes'], **resource['artifactHashes']}
    drift = {str((ROOT / p).resolve()): h for p, h in historical.items() if sha(p) != h}
    assert set(drift) == set(allowed), drift
    replacements = []
    for p, old_hash in drift.items():
        snapshot = ROOT / profile['oldPlayerSourceSnapshot'] / Path(p).name
        assert sha(snapshot) == old_hash
        assert build['sourceHashes'][p] == sha(p)
        replacements.append(dict(path=p, oldSha256=old_hash, currentSha256=sha(p), historicalSnapshot=str(snapshot)))
    for key in ['baselineActor', 'tailActor', 'nativeAdapter']:
        assert sha(profile[key]['path']) == profile[key]['sha256'], key
    parent = ROOT / 'artifacts/engine-functional/r17-native-launcher-tail'
    parent.mkdir(parents=True, exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix='prepared-', dir=parent))
    app, prior_app = out / 'app', Path(old['applicationRoot'])
    app.mkdir()
    # Copy executable module URLs into one coherent installation root.
    shutil.copytree(prior_app / 'dist', app / 'dist')
    shutil.copytree(prior_app / 'bin', app / 'bin')
    shutil.copy2(build['executable'], app / 'bin/ai-game-player.exe')
    for name in ['assets', 'schemas', 'templates', 'third-party']:
        # Copy resources too: no junction retargeting or mutation of prior roots.
        shutil.copytree(prior_app / name, app / name)
    shutil.copy2(prior_app / 'package.json', app / 'package.json')
    runtime = old['runtimeExecutable']
    import os
    env = dict(os.environ, ELECTRON_RUN_AS_NODE='1', NODE_OPTIONS='', NODE_PATH='')
    versions = json.loads(subprocess.check_output([runtime, '-p', 'JSON.stringify(process.versions)'],
                                                env=env, creationflags=subprocess.CREATE_NO_WINDOW, timeout=15))
    assert versions == old['runtimeVersions']
    sources = [*historical, *build['sourceHashes'], *build['protectedHashes'], old_path, build_path,
               profile_path, str(Path(__file__).resolve()), profile['tailActor']['path'],
               profile['baselineActor']['path'], profile['nativeAdapter']['path']]
    sources.extend(str(p) for p in app.rglob('*') if p.is_file())
    sources.extend(r['historicalSnapshot'] for r in replacements)
    hashes = {str((ROOT / p).resolve()): sha(p) for p in sources}
    # Historical drift is exact and fully replaced by the current compiled Player;
    # all other old resources and product/tool inputs must still match byte for byte.
    for p, h in historical.items():
        if str((ROOT / p).resolve()) not in allowed:
            assert sha(p) == h, p
    for p, h in build['sourceHashes'].items():
        assert sha(p) == h, p
    result = dict(identity=profile['identity'], status='PREPARED_NOT_MEASURED',
                  applicationRoot=str(app), runtimeExecutable=runtime, runtimeVersions=versions,
                  preparedBaseline=old_path, currentPlayerBuild=build_path,
                  sourceReplacement=replacements, hashes=hashes, qualification='NOT_RUN', formalAdmission=False)
    target = out / 'prepared.json'
    target.write_text(json.dumps(result, indent=2) + '\n', encoding='utf8')
    print(json.dumps(dict(prepared=str(target), status=result['status'], bindings=len(hashes))), flush=True)


if __name__ == '__main__':
    prepare()
