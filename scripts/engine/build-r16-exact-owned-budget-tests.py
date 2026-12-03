"""Build current test-only budget correction in a copied private Release cache."""
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import time

ROOT = Path(__file__).resolve().parents[2]
OUT = Path(sys.argv[1]).resolve()
assert OUT.is_relative_to(ROOT / 'artifacts/engine-functional/r16-exact-owned-budget')
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))


def sha(p):
    with Path(p).open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def write(p, v):
    with Path(p).open('x', encoding='utf8') as f:
        json.dump(v, f, indent=2)


spec = read(OUT / 'contract.json')
prior_path = ROOT / spec['currentPlayerBuild']
prior = read(prior_path)
assert prior['status'] == 'PASS_CURRENT_PRIVATE_RELEASE_BUILD_ONLY'
source = Path(spec['source'])
before = Path(spec['before']['path'])
assert sha(before) == spec['before']['sha256']
assert source.read_text() == before.read_text().replace(spec['edit']['before'], spec['edit']['after'])
sources, changes = {}, []
for p, h in prior['sourceHashes'].items():
    current = sha(p)
    if current != h:
        assert Path(p) == source and h == sha(before), p
        changes.append(p)
    sources[p] = current
assert changes == [str(source)]
for p in [Path(__file__).resolve(), OUT / 'contract.json', before, prior_path,
          ROOT / spec['baseline'], ROOT / spec['historicalProposal']]:
    sources[str(p)] = sha(p)
protected = {**prior['protectedHashes'], prior['executable']: prior['executableSha256']}
for p, h in protected.items():
    assert sha(p) == h, p
assert subprocess.check_output(['rustc', '-Vv'], text=True).strip() == prior['versions']['rustc']
original_spec = read(ROOT / 'artifacts/engine-functional/r16-player-gpu-close-build/prepared-kh1Xoj/contract.json')
for key, h in original_spec['compileEnvironmentHashes'].items():
    value = os.environ.get(key)
    assert (None if value is None else hashlib.sha256(value.encode()).hexdigest()) == h
cache_root = prior_path.parent / 'cargo-target'
cache = {str(p.relative_to(cache_root)): sha(p) for p in cache_root.rglob('*') if p.is_file()}
write(OUT / 'cache-inputs.json', dict(source=str(cache_root), hashes=cache))
target = OUT / 'cargo-target'
shutil.copytree(cache_root, target, copy_function=shutil.copy2)
assert all(sha(target / p) == h for p, h in cache.items())
command = ['cargo', 'test', '--locked', '--offline', '--release', '-p', 'ai-game-player', '--bin',
           'ai-game-player', '--no-run', '--target-dir', str(target), '--message-format=json-render-diagnostics']
write(OUT / 'build-inputs.json', dict(sourceHashes=sources, protectedHashes=protected, command=command))
started = time.time_ns()
with (OUT / 'cargo.jsonl').open('xb') as stdout, (OUT / 'cargo-stderr.txt').open('xb') as stderr:
    process = subprocess.Popen(command, cwd=ROOT, stdout=stdout, stderr=stderr, creationflags=subprocess.CREATE_NO_WINDOW)
    write(OUT / 'build-started.json', dict(pid=process.pid, startedUnixNs=str(started), command=command))
    print(json.dumps(dict(status='COMPILING_PRIVATE_TEST_TARGET', pid=process.pid, root=str(OUT))), flush=True)
    code = process.wait()
write(OUT / 'build-outcome.json', dict(exitCode=code, elapsedSeconds=(time.time_ns() - started) / 1e9))
assert code == 0, str(OUT / 'cargo-stderr.txt')
rows = [json.loads(line) for line in (OUT / 'cargo.jsonl').read_text(encoding='utf8').splitlines()]
assert [r['success'] for r in rows if r.get('reason') == 'build-finished'] == [True]
players = [r for r in rows if r.get('reason') == 'compiler-artifact' and r['target']['name'] == 'ai-game-player' and r.get('executable')]
assert len(players) == 1
player = players[0]
assert not player['fresh'] and player['profile']['test'] and player['profile']['opt_level'] == '3'
for p, h in {**sources, **protected}.items():
    assert sha(p) == h, p
assert all(sha(cache_root / p) == h for p, h in cache.items()), 'Prior cache changed'
binary = OUT / 'current-player-tests.exe'
shutil.copyfile(player['executable'], binary)
proof = subprocess.check_output(['node', '--input-type=module', '-e',
    "import {retainedRustAssertions} from './scripts/engine/rust-preservation.ts'; console.log(JSON.stringify(retainedRustAssertions()));"], cwd=ROOT)
(OUT / 'assertion-preservation.json').write_bytes(proof)
binding = dict(status='PASS_CURRENT_TEST_BUILD_ONLY', executable=str(binary), executableSha256=sha(binary),
               sourceHashes=sources, protectedHashes=protected, compilerProfile=player['profile'], command=command,
               sourceChange='One test fixture setup expression; all original assertions and production budgets unchanged.',
               versions=prior['versions'], fresh=sum(r.get('reason') == 'compiler-artifact' and not r['fresh'] for r in rows),
               reused=sum(r.get('reason') == 'compiler-artifact' and r['fresh'] for r in rows),
               qualification='NOT_RUN', formalAdmission=False)
write(OUT / 'test-build-binding.json', binding)
print(json.dumps(dict(binding=str(OUT / 'test-build-binding.json'), status=binding['status'], fresh=binding['fresh'], reused=binding['reused'])), flush=True)
