"""Explicit GPU resource checks; no ignored test is counted as executed."""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
import time

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r16-sprite-resource-budget'
BASE.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='current-', dir=BASE))
sources = [ROOT / 'Cargo.toml', ROOT / 'Cargo.lock', Path(__file__),
           ROOT / 'docs/design/R16-SPRITE-RESOURCE-BUDGET-v1.json',
           *sorted((ROOT / 'crates').rglob('*.rs')),
           *sorted((ROOT / 'crates').rglob('Cargo.toml'))]


def sha(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


hashes = {str(p): sha(p) for p in sources}
commands = []
for name in ['sprite_resource_budget_tests', 'native_sprite_gpu_tests',
             'native_mesh_instances::tests', 'native_primitive_instances::tests',
             'renderer_diagnostics::tests']:
    commands.append((name, ['cargo', 'test', '--locked', '--offline', '-p', 'ai-game-player',
                           '--bin', 'ai-game-player', name, '--', '--include-ignored',
                           '--nocapture', '--test-threads=1']))
commands.append(('build', ['cargo', 'build', '--locked', '--offline', '-p', 'ai-game-player', '--bin', 'ai-game-player']))
env = os.environ.copy()
env['AIGAME_SPRITE_BUDGET_ARTIFACTS'] = str(out / 'gpu')
rows = []
for index, (name, command) in enumerate(commands):
    log = out / f'{index}.log'
    start = time.time()
    with log.open('wb') as stream:
        result = subprocess.run(command, cwd=ROOT, env=env, stdout=stream, stderr=subprocess.STDOUT)
    text = log.read_text(encoding='utf8', errors='replace')
    counts = re.findall(r'test result: (ok|FAILED)\. (\d+) passed; (\d+) failed; (\d+) ignored;', text)
    valid = result.returncode == 0 and (name == 'build' or len(counts) == 1 and counts[0][0] == 'ok' and int(counts[0][1]) > 0 and counts[0][2:] == ('0', '0'))
    rows.append(dict(name=name, command=command, exitCode=result.returncode, elapsedSeconds=time.time()-start,
                     log=str(log), logSha256=sha(log), counts=counts, status='PASS' if valid else 'FAIL'))
    (out / 'progress.json').write_text(json.dumps(rows, indent=2)+'\n')
    print(json.dumps(rows[-1]), flush=True)
    if not valid:
        break
changed = [p for p, digest in hashes.items() if sha(Path(p)) != digest]
report = dict(identity='r16-sprite-resource-budget-checks/1',
              status='PASS' if len(rows) == len(commands) and all(r['status'] == 'PASS' for r in rows) and not changed else 'FAIL',
              commands=rows, hashes=hashes, changedInputs=changed,
              gpuArtifacts={str(p): sha(p) for p in (out/'gpu').rglob('*') if p.is_file()},
              binary=dict(path=str(ROOT/'target/debug/ai-game-player.exe'), sha256=sha(ROOT/'target/debug/ai-game-player.exe')),
              qualification='NOT_RUN', formalAdmission=False)
(out/'result.json').write_text(json.dumps(report, indent=2)+'\n')
print(json.dumps(dict(path=str(out/'result.json'), status=report['status'])), flush=True)
raise SystemExit(report['status'] != 'PASS')
