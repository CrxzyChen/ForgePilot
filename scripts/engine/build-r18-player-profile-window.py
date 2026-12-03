"""Private native build and targeted tests for the 4200-presentation collector."""
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import time

ROOT = Path(__file__).resolve().parents[2]


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def write(path, value):
    with Path(path).open('x', encoding='utf8') as stream:
        json.dump(value, stream, indent=2)


def main():
    out = Path(sys.argv[1]).resolve()
    assert out.is_relative_to(ROOT / 'artifacts/engine-functional/r18-player-profile-window')
    baseline = json.loads((out / 'baseline.json').read_text())
    binding = Path(baseline['binding']['path'])
    assert sha(binding) == baseline['binding']['sha256']
    prior = json.loads(binding.read_text())
    old = next(e for e in prior['executables'] if e['name'] == 'ai-game-player')
    cache = Path(old['cargoOutputExecutable']).parent.parent
    target = out / 'cargo-target'
    assert not target.exists()
    sources = {p: sha(p) for p in prior['sourceHashes']}
    for p in [__file__, 'docs/testing/R18-PLAYER-PROFILE-WINDOW-v1.json']:
        sources[str(Path(p).resolve())] = sha(p)
    protected = {**baseline['protected'], old['path']: old['sha256']}
    for p in ['target/debug/ai-game-player.exe', 'target/release/ai-game-player.exe']:
        if Path(p).exists():
            protected[p] = sha(p)
    versions = {name: subprocess.check_output(cmd, text=True).strip() for name, cmd in [
        ('rustc', ['rustc', '-Vv']), ('cargo', ['cargo', '--version'])]}
    assert versions['rustc'] == prior['versions']['rustc']
    inventory = {str(p.relative_to(cache)): sha(p) for p in cache.rglob('*') if p.is_file()}
    write(out / 'build-contract.json', dict(identity='r18-player-profile-window-build/1',
        sources=sources, protected=protected, versions=versions, cache=str(cache), target=str(target),
        environment={k: os.environ.get(k) for k in ['RUSTFLAGS', 'CARGO_ENCODED_RUSTFLAGS']},
        qualification='NOT_RUN', formalAdmission=False))
    write(out / 'cache-before.json', inventory)
    print('COPY_PRIVATE_RELEASE_CACHE', flush=True)
    shutil.copytree(cache, target, copy_function=shutil.copy2)
    assert all(sha(target / p) == h for p, h in inventory.items())

    def run(name, command, timeout=900):
        started = time.monotonic()
        with (out / (name + '-stdout.txt')).open('xb') as stdout, (out / (name + '-stderr.txt')).open('xb') as stderr:
            child = subprocess.Popen(command, cwd=ROOT, stdout=stdout, stderr=stderr,
                                     creationflags=subprocess.CREATE_NO_WINDOW)
            write(out / (name + '-started.json'), dict(command=command, pid=child.pid))
            print(json.dumps(dict(stage=name, pid=child.pid)), flush=True)
            code = child.wait(timeout=timeout)
        write(out / (name + '-outcome.json'), dict(exitCode=code, seconds=time.monotonic()-started))
        assert code == 0, name + ' failed; inspect retained logs'
        return (out / (name + '-stdout.txt')).read_text(encoding='utf8')

    args = ['--locked', '--offline', '--release', '-p', 'ai-game-player', '--bin', 'ai-game-player',
            '--target-dir', str(target), '--message-format=json-render-diagnostics']
    build_rows = [json.loads(line) for line in run('build', ['cargo', 'build', *args]).splitlines()]
    assert [r['success'] for r in build_rows if r.get('reason') == 'build-finished'] == [True]
    exe = [r for r in build_rows if r.get('executable') and r['target']['name'] == 'ai-game-player']
    assert len(exe) == 1 and not exe[0]['profile']['test'] and exe[0]['profile']['opt_level'] == '3'
    copied = out / 'current-release-ai-game-player.exe'
    shutil.copy2(exe[0]['executable'], copied)
    test_rows = [json.loads(line) for line in run('test-build', ['cargo', 'test', *args, '--no-run']).splitlines()]
    tests = [r for r in test_rows if r.get('executable') and r['profile']['test']]
    assert len(tests) == 1
    test_exe = tests[0]['executable']
    cases = []
    hardware = 'window_gpu_profile::tests::qualification_4200_pairs_read_back_on_real_hardware'
    for name, filter in [('cpu', 'complete_frame_profile::tests::'), ('gpu', 'window_gpu_profile::tests::'),
                         ('worker', 'worker_cost_profile::tests::'), ('control', 'player_control_stdio::tests::')]:
        output = run('test-' + name, [test_exe, filter, '--skip', hardware, '--nocapture', '--test-threads=1'], 90)
        assert 'test result: ok.' in output and '0 failed; 0 ignored;' in output and 'running 0 tests' not in output
        cases.extend(line.split(' ... ')[0][5:] for line in output.splitlines() if line.startswith('test ') and line.endswith(' ... ok'))
    output = run('test-hardware', [test_exe, hardware, '--ignored', '--exact', '--nocapture', '--test-threads=1'], 60)
    assert '1 passed; 0 failed; 0 ignored;' in output
    cases.append(hardware)
    assert len(cases) == len(set(cases))
    assert all(sha(p) == h for p, h in {**sources, **protected}.items())
    assert all(sha(cache / p) == h for p, h in inventory.items())
    write(out / 'build-binding.json', dict(identity='r18-player-profile-window-build/1', status='PASS_TARGETED_BUILD_AND_TESTS',
        executable=str(copied), executableSha256=sha(copied), sourceHashes=sources, protectedHashes=protected,
        testExecutable=test_exe, testExecutableSha256=sha(test_exe), cases=cases, versions=versions,
        artifacts={str(p): sha(p) for p in out.glob('*.txt')}, qualification='NOT_RUN', formalAdmission=False))
    print(json.dumps(dict(status='PASS_TARGETED_BUILD_AND_TESTS', cases=len(cases), path=str(out/'build-binding.json'))), flush=True)


if __name__ == '__main__':
    main()
