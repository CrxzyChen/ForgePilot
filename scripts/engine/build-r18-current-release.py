"""Build both current native Release executables in a private copied Cargo cache."""
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import time

ROOT = Path(__file__).resolve().parents[2]


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8-sig'))


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def write(path, value):
    with Path(path).open('x', encoding='utf8') as stream:
        json.dump(value, stream, indent=2)


def main():
    base = Path(sys.argv[1]).resolve()
    assert base.is_relative_to(ROOT / 'artifacts/engine-functional/r18-current-release')
    spec = read(base / 'contract.json')
    assert spec['identity'] == 'r18-current-private-release-build/1' and spec['status'] == 'FROZEN_BEFORE_BUILD'
    assert Path(spec['root']).resolve() == ROOT
    assert sha(spec['prior']['path']) == spec['prior']['sha256']
    prior = read(spec['prior']['path'])
    source = Path(spec['cacheSource']).resolve(); target = Path(spec['target']).resolve()
    assert source == Path(prior['cargoOutputExecutable']).resolve().parent.parent
    assert source.is_relative_to(ROOT / 'artifacts') and source.is_dir()
    assert target == base / 'cargo-target' and not target.exists(), 'One-shot private target already exists'
    assert not (base / 'build-started.json').exists()
    # Check the live PID plus birth before doing any large cache copy or compile.
    status = read(ROOT / spec['liveWorkloadGuard'])
    live_ref = status['currentLongRunExecution']
    live = read(live_ref['path'])
    import psutil
    owner = live['process']
    try:
        process = psutil.Process(owner['pid'])
        if process.create_time() == owner['birth'] and process.is_running():
            raise RuntimeError('LIVE_STUDIO_LONG_RUN: poll its existing exec handle before compiling')
    except psutil.NoSuchProcess:
        pass
    assert spec['versions']['rustc'] == subprocess.check_output(['rustc', '-Vv'], text=True).strip()
    assert spec['versions']['cargo'] == subprocess.check_output(['cargo', '--version'], text=True).strip()
    for p, h in {**spec['sourceHashes'], **spec['protectedHashes']}.items():
        assert sha(p) == h, p
    for key, expected in spec['compileEnvironmentHashes'].items():
        actual = None if os.environ.get(key) is None else hashlib.sha256(os.environ[key].encode()).hexdigest()
        assert actual == expected, key
    assert '--release' in spec['command'] and '--locked' in spec['command'] and '--offline' in spec['command']
    assert spec['command'][spec['command'].index('--target-dir') + 1] == str(target)
    cache = {str(p.relative_to(source)): sha(p) for p in source.rglob('*') if p.is_file()}
    write(base / 'cache-inputs.json', dict(source=str(source), hashes=cache))
    shutil.copytree(source, target, copy_function=shutil.copy2)
    assert all(sha(target / p) == h for p, h in cache.items())
    started = time.time_ns()
    with (base / 'cargo.jsonl').open('xb') as stdout, (base / 'cargo-stderr.txt').open('xb') as stderr:
        child = subprocess.Popen(spec['command'], cwd=ROOT, stdout=stdout, stderr=stderr,
                                 creationflags=subprocess.CREATE_NO_WINDOW)
        write(base / 'build-started.json', dict(pid=child.pid, birth=psutil.Process(child.pid).create_time(),
              startedUnixNs=str(started), command=spec['command']))
        print(json.dumps(dict(status='BUILD_RUNNING', pid=child.pid, out=str(base))), flush=True)
        code = child.wait()
    write(base / 'build-outcome.json', dict(exitCode=code, elapsedSeconds=(time.time_ns()-started)/1e9))
    assert code == 0, str(base / 'cargo-stderr.txt')
    rows = [json.loads(line) for line in (base / 'cargo.jsonl').read_text(encoding='utf8').splitlines()]
    assert [r['success'] for r in rows if r.get('reason') == 'build-finished'] == [True]
    executables = []
    for name in spec['expectedExecutables']:
        found = [r for r in rows if r.get('reason') == 'compiler-artifact' and r['target']['name'] == name and r.get('executable')]
        assert len(found) == 1
        item = found[0]; profile = item['profile']
        assert not profile['test'] and profile['opt_level'] == '3'
        assert not profile['debug_assertions'] and not profile['overflow_checks']
        path = Path(item['executable']).resolve()
        assert path == target / 'release' / (name + '.exe')
        copied = base / ('current-release-' + name + '.exe'); shutil.copyfile(path, copied)
        executables.append(dict(name=name, path=str(copied), sha256=sha(copied), cargoOutputExecutable=str(path),
                                compilerProfile=profile, features=item['features'], fresh=item['fresh']))
    for p, h in {**spec['sourceHashes'], **spec['protectedHashes']}.items():
        assert sha(p) == h, p
    assert all(sha(source / p) == h for p, h in cache.items()), 'PRIOR_CACHE_CHANGED'
    result = dict(identity=spec['identity'], status='PASS_CURRENT_PRIVATE_RELEASE_BUILD_ONLY',
                  executables=executables, sourceHashes=spec['sourceHashes'], protectedHashes=spec['protectedHashes'],
                  contract=dict(path=str(base / 'contract.json'), sha256=sha(base / 'contract.json')),
                  versions=spec['versions'], command=spec['command'],
                  cacheInventory=dict(path=str(base / 'cache-inputs.json'), sha256=sha(base / 'cache-inputs.json')),
                  freshCompilerArtifacts=sum(r.get('reason') == 'compiler-artifact' and not r['fresh'] for r in rows),
                  reusedCompilerArtifacts=sum(r.get('reason') == 'compiler-artifact' and r['fresh'] for r in rows),
                  nativeOriginalTestsExecuted=0, runtimeAdmission='NOT_RUN', qualification='NOT_RUN', formalAdmission=False,
                  scope=spec['scope'])
    write(base / 'build-binding.json', result)
    print(json.dumps(dict(path=str(base / 'build-binding.json'), sha256=sha(base / 'build-binding.json'),
                          status=result['status'], executables=executables)), flush=True)


if __name__ == '__main__':
    main()
