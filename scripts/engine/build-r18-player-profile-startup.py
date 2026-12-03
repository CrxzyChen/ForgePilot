"""Build the final startup-count correction; reuse tests only for unchanged paths."""
import hashlib
import json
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
    previous = Path(sys.argv[1]).resolve()
    assert previous.is_relative_to(ROOT/'artifacts/engine-functional/r18-player-profile-window')
    prior = json.loads((previous/'build-binding.json').read_text())
    assert prior['status'] == 'PASS_TARGETED_BUILD_AND_TESTS'
    old_main = (previous/'main-capacity-candidate.rs').read_text()
    new_main = (ROOT/'crates/player/src/main.rs').read_text()
    old = '                    let smoke_ready = self.started\n'
    new = ('                    // Profile every actual presentation, including initialized Tick0\n'
           '                    // in warmup. Otherwise it consumes an uncounted GPU query pair.\n'
           '                    let smoke_ready = (self.started || self.gpu_profile_limit.is_some())\n')
    assert old_main.count(old) == 1 and old_main.replace(old, new) == new_main
    main_path = str(ROOT/'crates/player/src/main.rs')
    assert sha(previous/'main-capacity-candidate.rs') == prior['sourceHashes'][main_path]
    assert all(sha(p) == h for p, h in prior['sourceHashes'].items() if p != main_path)
    assert all(sha(p) == h for p, h in prior['protectedHashes'].items())
    assert sha(prior['testExecutable']) == prior['testExecutableSha256']
    out = previous/'final'
    out.mkdir()
    shutil.copy2(previous/'baseline.json', out/'baseline.json')
    sources = {**prior['sourceHashes'], main_path: sha(main_path)}
    for p in [__file__, 'docs/testing/R18-PLAYER-PROFILE-STARTUP-v1.json']:
        sources[str(Path(p).resolve())] = sha(p)
    cache, target = previous/'cargo-target', out/'cargo-target'
    inventory = {str(p.relative_to(cache)): sha(p) for p in cache.rglob('*') if p.is_file()}
    command = ['cargo', 'build', '--locked', '--offline', '--release', '-p', 'ai-game-player', '--bin', 'ai-game-player',
               '--target-dir', str(target), '--message-format=json-render-diagnostics']
    write(out/'contract.json', dict(command=command, sourceHashes=sources, protectedHashes=prior['protectedHashes'],
        previousBinding=dict(path=str(previous/'build-binding.json'), sha256=sha(previous/'build-binding.json')),
        exactSourceDelta=new, testReuse='30 executed tests cover unchanged complete-frame ledger/selection/watchdog, GPU decoder/capacity and real-device readback, worker-cost and control modules. The sole additional main-window readiness expression is verified by new actual window and CLI/smoke controls, not claimed covered by the old test executable.',
        qualification='NOT_RUN', formalAdmission=False))
    write(out/'cache-before.json', inventory)
    print('COPY_PRIVATE_VALIDATED_CACHE', flush=True)
    shutil.copytree(cache, target, copy_function=shutil.copy2)
    assert all(sha(target/p) == h for p, h in inventory.items())
    started = time.monotonic()
    with (out/'build-stdout.txt').open('xb') as so, (out/'build-stderr.txt').open('xb') as se:
        child = subprocess.Popen(command, cwd=ROOT, stdout=so, stderr=se, creationflags=subprocess.CREATE_NO_WINDOW)
        write(out/'build-started.json', dict(command=command, pid=child.pid))
        print(json.dumps(dict(stage='final-build', pid=child.pid)), flush=True)
        code = child.wait(timeout=900)
    write(out/'build-outcome.json', dict(exitCode=code, seconds=time.monotonic()-started))
    assert code == 0
    rows = [json.loads(line) for line in (out/'build-stdout.txt').read_text().splitlines()]
    assert [r['success'] for r in rows if r.get('reason') == 'build-finished'] == [True]
    built = [r for r in rows if r.get('executable') and r['target']['name'] == 'ai-game-player']
    assert len(built) == 1 and built[0]['profile']['opt_level'] == '3' and not built[0]['profile']['test']
    exe = out/'current-release-ai-game-player.exe'
    shutil.copy2(built[0]['executable'], exe)
    assert all(sha(p) == h for p, h in {**sources, **prior['protectedHashes']}.items())
    assert all(sha(cache/p) == h for p, h in inventory.items())
    write(out/'build-binding.json', dict(identity='r18-player-profile-startup-build/1', status='PASS_PRIVATE_RELEASE_BUILD',
        executable=str(exe), executableSha256=sha(exe), sourceHashes=sources, protectedHashes=prior['protectedHashes'],
        reusedScopedTests=dict(path=str(previous/'build-binding.json'), sha256=sha(previous/'build-binding.json'),
                              cases=prior['cases'], applicability=str(out/'contract.json')),
        qualification='NOT_RUN', formalAdmission=False))
    print(json.dumps(dict(status='PASS_PRIVATE_RELEASE_BUILD', path=str(out/'build-binding.json'))), flush=True)


if __name__ == '__main__':
    main()
