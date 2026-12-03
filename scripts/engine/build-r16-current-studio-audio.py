"""Compile current private host executables using the already-owned Cargo target."""
import hashlib
import json
import os
import shutil
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BASE = Path(sys.argv[1]).resolve()
def read(p): return json.loads(Path(p).read_text(encoding='utf8'))
def sha(p):
    with Path(p).open('rb') as f: return hashlib.file_digest(f, 'sha256').hexdigest()
def write(p, value):
    with Path(p).open('x', encoding='utf8') as f: json.dump(value, f, indent=2)
spec = read(BASE / 'contract.json')
assert spec['identity'] == 'r16-current-studio-audio-build/1' and spec['status'] == 'FROZEN_BEFORE_BUILD'
assert Path(spec['root']) == ROOT and Path(spec['out']) == BASE
prior = read(spec['priorPath'])
assert spec['target'] == prior['command'][prior['command'].index('--target-dir') + 1]
assert Path(spec['target']).is_relative_to(ROOT / 'artifacts/engine-functional')
def verify():
    for p, h in {**spec['sourceHashes'], **spec['protectedHashes']}.items(): assert sha(ROOT / p) == h, p
    assert sha(spec['player']) == spec['playerSha256']
    for key, expected in spec['compileEnvironmentHashes'].items():
        assert (None if os.environ.get(key) is None else hashlib.sha256(os.environ[key].encode()).hexdigest()) == expected
verify()
assert not (BASE / 'build-started.json').exists()
started = time.time_ns()
with (BASE / 'cargo.jsonl').open('xb') as stdout, (BASE / 'cargo-stderr.txt').open('xb') as stderr:
    child = subprocess.Popen(spec['command'], cwd=ROOT, stdout=stdout, stderr=stderr, creationflags=subprocess.CREATE_NO_WINDOW)
    write(BASE / 'build-started.json', dict(pid=child.pid, command=spec['command'], startedUnixNs=str(started), status='RUNNING'))
    code = child.wait()
write(BASE / 'build-outcome.json', dict(status='TERMINAL', exitCode=code, elapsedSeconds=(time.time_ns()-started)/1e9))
assert code == 0
rows = [json.loads(line) for line in (BASE / 'cargo.jsonl').read_text(encoding='utf8').splitlines()]
assert [r['success'] for r in rows if r['reason'] == 'build-finished'] == [True]
verify()
bin_dir = BASE / 'bin'; bin_dir.mkdir()
binaries = {spec['player']: spec['playerSha256']}
profiles = {}
for name in ['game-runtime', 'ui-runtime-v2']:
    items = [r for r in rows if r['reason'] == 'compiler-artifact' and r.get('executable') and r['target']['name'] == name]
    assert len(items) == 1 and not items[0]['fresh']
    item = items[0]
    assert item['profile']['opt_level'] == '3' and not item['profile']['test'] and not item['profile']['debug_assertions']
    assert Path(item['executable']).resolve() == Path(spec['target']) / 'release' / (name + '.exe')
    destination = bin_dir / (name + '.exe'); shutil.copyfile(item['executable'], destination)
    binaries[str(destination)] = sha(destination); profiles[name] = item['profile']
binding = dict(identity=spec['identity'], status='PASS_CURRENT_PRIVATE_HOST_BINARIES', runtime=str(bin_dir/'game-runtime.exe'), ui=str(bin_dir/'ui-runtime-v2.exe'), player=spec['player'], binaries=binaries, sourceHashes=spec['sourceHashes'], compilerProfiles=profiles, protectedHashes=spec['protectedHashes'], nativeOriginalTestsExecuted=0, qualification='NOT_RUN', formalAdmission=False)
write(BASE/'build-binding.json', binding)
print(json.dumps(dict(status=binding['status'], binding=str(BASE/'build-binding.json'), binaries=list(binaries))), flush=True)
