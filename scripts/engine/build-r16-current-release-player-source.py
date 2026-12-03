"""Compile the frozen current Player into an isolated Cargo target once."""
import hashlib, json, os, shutil, subprocess, sys, time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BASE = Path(sys.argv[1]).resolve()
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))

def sha(p):
    with Path(p).open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()

def write(p, value):
    with Path(p).open('x', encoding='utf8') as f:
        json.dump(value, f, indent=2)

spec = read(BASE / 'contract.json')
assert spec['identity'] == 'r16-current-private-release-player-source-build/1'
assert spec['status'] == 'FROZEN_BEFORE_BUILD'
assert Path(spec['root']).resolve() == ROOT
target = Path(spec['target']).resolve()
assert target.is_relative_to(BASE) and target == BASE / 'cargo-target'
assert not any(target.iterdir()), 'PRIVATE_TARGET_MUST_START_EMPTY'
assert not (BASE / 'build-started.json').exists(), 'ONE_SHOT_ALREADY_STARTED'
for p, h in spec['sourceHashes'].items():
    assert sha(p) == h, p
for p, h in spec['protectedHashes'].items():
    assert sha(ROOT / p) == h, p
for key, expected in spec['compileEnvironmentHashes'].items():
    actual = None if os.environ.get(key) is None else hashlib.sha256(os.environ[key].encode('utf8')).hexdigest()
    assert actual == expected, key
started = time.time_ns()
with (BASE / 'cargo.jsonl').open('xb') as stdout, (BASE / 'cargo-stderr.txt').open('xb') as stderr:
    process = subprocess.Popen(spec['command'], cwd=ROOT, stdout=stdout, stderr=stderr, creationflags=subprocess.CREATE_NO_WINDOW)
    write(BASE / 'build-started.json', dict(status='RUNNING', cargoPid=process.pid, command=spec['command'],
        contractSha256=sha(BASE / 'contract.json'), startedUnixNs=str(started)))
    code = process.wait()
write(BASE / 'build-outcome.json', dict(status='TERMINAL', cargoPid=process.pid, exitCode=code,
    completedUnixNs=str(time.time_ns()), elapsedSeconds=(time.time_ns()-started)/1e9))
assert code == 0, str(BASE / 'cargo-stderr.txt')
rows = [json.loads(line) for line in (BASE / 'cargo.jsonl').read_text(encoding='utf8').splitlines()]
assert len([r for r in rows if r.get('reason') == 'build-finished']) == 1
assert next(r for r in rows if r.get('reason') == 'build-finished')['success'] is True
artifacts = [r for r in rows if r.get('reason') == 'compiler-artifact' and r.get('executable')
    and r['target']['name'] == 'ai-game-player' and not r['profile']['test']]
assert len(artifacts) == 1
item = artifacts[0]
assert item['fresh'] is False
assert item['profile']['opt_level'] == '3' and item['profile']['debug_assertions'] is False and item['profile']['overflow_checks'] is False
assert Path(item['executable']).resolve() == Path(spec['expectedExecutable']).resolve()
for p, h in spec['sourceHashes'].items():
    assert sha(p) == h, p
for p, h in spec['protectedHashes'].items():
    assert sha(ROOT / p) == h, p
snapshot = BASE / 'current-release-player.exe'
assert not snapshot.exists()
shutil.copyfile(item['executable'], snapshot)
binding = dict(identity=spec['identity'], status='PASS_CURRENT_PRIVATE_RELEASE_BUILD_ONLY',
    executable=str(snapshot), executableSha256=sha(snapshot), cargoOutputExecutable=item['executable'],
    compilerProfile=item['profile'], features=item['features'], command=spec['command'], versions=spec['versions'],
    sourceHashes=spec['sourceHashes'], protectedHashes=spec['protectedHashes'],
    compilerArtifactCount=sum(r.get('reason') == 'compiler-artifact' for r in rows),
    nativeOriginalTestsExecuted=0, ordinaryRuntimeActors=0, installedSdkRuntimeAdmission='NOT_RUN',
    productSourceChanged=spec.get('productSourceChanged', False), qualification='NOT_RUN', formalAdmission=False, scope=spec['scope'])
write(BASE / 'build-binding.json', binding)
print(json.dumps(dict(status=binding['status'], executable=str(snapshot), executableSha256=binding['executableSha256'],
    sourceInputs=len(spec['sourceHashes']), compilerArtifacts=binding['compilerArtifactCount'], qualification='NOT_RUN')), flush=True)
