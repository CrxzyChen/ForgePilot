"""Build the error-scope fix in a copied private cache; preserve prior artifacts."""
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import time

ROOT = Path(__file__).resolve().parents[2]
PRIOR = ROOT/'artifacts/engine-functional/r16-player-gpu-close-build/prepared-kh1Xoj'
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))


def sha(p):
    with Path(p).open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def write(p, value):
    with Path(p).open('x', encoding='utf8') as f:
        json.dump(value, f, indent=2)


prior = read(PRIOR/'build-binding.json')
assert prior['status'] == 'PASS_CURRENT_PRIVATE_RELEASE_BUILD_ONLY'
sources, differences = {}, []
for p, h in prior['sourceHashes'].items():
    current = sha(p)
    if current != h:
        assert Path(p).resolve() == ROOT/'crates/player/src/window_gpu_profile.rs', p
        assert sha(PRIOR/'product-source-snapshot/window_gpu_profile.rs') == h
        differences.append(dict(path=p, previous=h, current=current))
    sources[p] = current
assert len(differences) == 1
for p in [Path(__file__), ROOT/'artifacts/engine-functional/r16-gpu-readback-fault-probe/run-q7cjq54j/result.json']:
    sources[str(p.resolve())] = sha(p)
protected = {**prior['protectedHashes'], prior['executable']:prior['executableSha256']}
for p, h in protected.items(): assert sha(p) == h, p
spec = read(PRIOR/'contract.json')
for key, h in spec['compileEnvironmentHashes'].items():
    assert (None if os.environ.get(key) is None else hashlib.sha256(os.environ[key].encode()).hexdigest()) == h
assert subprocess.check_output(['rustc', '-Vv'], text=True).strip() == prior['versions']['rustc']
base = ROOT/'artifacts/engine-functional/r16-player-gpu-error-scope-build'
base.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='prepared-', dir=base))
target = out/'cargo-target'
cache = {str(p.relative_to(PRIOR/'cargo-target')):sha(p) for p in (PRIOR/'cargo-target').rglob('*') if p.is_file()}
write(out/'cache-inputs.json', dict(source=str(PRIOR/'cargo-target'), hashes=cache))
shutil.copytree(PRIOR/'cargo-target', target, copy_function=shutil.copy2)
assert all(sha(target/p) == h for p, h in cache.items())
args = ['cargo', 'build', '--locked', '--offline', '--release', '-p', 'ai-game-player', '--bin', 'ai-game-player',
        '--target-dir', str(target), '--message-format=json-render-diagnostics']
contract = dict(identity='r16-private-player-error-scope-build/1', status='FROZEN_BEFORE_BUILD', command=args,
    sourceHashes=sources, protectedHashes=protected, differences=differences, prior=str(PRIOR/'build-binding.json'),
    cacheInventory=str(out/'cache-inputs.json'), cacheInventorySha256=sha(out/'cache-inputs.json'),
    scope='Independent byte-for-byte copy of the previous private Cargo cache, then a fresh Player compilation under the unchanged Release profile. No hardlinks or original target mutations. Reused artifacts are explicitly inventoried; not an empty-target build.')
write(out/'contract.json', contract)
started = time.time_ns()
with (out/'cargo.jsonl').open('xb') as stdout, (out/'cargo-stderr.txt').open('xb') as stderr:
    process = subprocess.Popen(args, cwd=ROOT, stdout=stdout, stderr=stderr, creationflags=subprocess.CREATE_NO_WINDOW)
    write(out/'build-started.json', dict(pid=process.pid, command=args, startedUnixNs=str(started)))
    code = process.wait()
write(out/'build-outcome.json', dict(exitCode=code, elapsedSeconds=(time.time_ns()-started)/1e9))
assert code == 0, str(out/'cargo-stderr.txt')
rows = [json.loads(line) for line in (out/'cargo.jsonl').read_text(encoding='utf8').splitlines()]
assert [r['success'] for r in rows if r.get('reason') == 'build-finished'] == [True]
players = [r for r in rows if r.get('reason') == 'compiler-artifact' and r['target']['name'] == 'ai-game-player' and r.get('executable')]
assert len(players) == 1
player = players[0]
assert not player['fresh'] and not player['profile']['test'] and player['profile']['opt_level'] == '3'
assert not player['profile']['debug_assertions'] and not player['profile']['overflow_checks']
assert Path(player['executable']).resolve() == target/'release/ai-game-player.exe'
for p, h in {**sources, **protected}.items(): assert sha(p) == h, p
assert all(sha(PRIOR/'cargo-target'/p) == h for p, h in cache.items()), 'ORIGINAL_CACHE_CHANGED'
binary = out/'current-release-player.exe'
shutil.copyfile(player['executable'], binary)
binding = dict(identity=contract['identity'], status='PASS_CURRENT_PRIVATE_RELEASE_BUILD_ONLY', executable=str(binary),
    executableSha256=sha(binary), cargoOutputExecutable=player['executable'], compilerProfile=player['profile'],
    sourceHashes=sources, protectedHashes=protected, versions=prior['versions'], command=args,
    reusedCompilerArtifacts=sum(r.get('reason') == 'compiler-artifact' and r['fresh'] for r in rows),
    freshCompilerArtifacts=sum(r.get('reason') == 'compiler-artifact' and not r['fresh'] for r in rows),
    productSourceChanged=True, qualification='NOT_RUN', formalAdmission=False, scope=contract['scope'])
write(out/'build-binding.json', binding)
print(json.dumps(dict(path=str(out/'build-binding.json'), status=binding['status'], fresh=binding['freshCompilerArtifacts'], reused=binding['reusedCompilerArtifacts'])), flush=True)
