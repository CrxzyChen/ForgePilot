"""Measure only the newly available DPI; preserve original mixed PASS/FAIL matrix."""
import ast
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import traceback
import hashlib
from r16_gpu_close_audit import audit

ROOT = Path(__file__).resolve().parents[2]
common = Path('scripts/engine/run-r16-player-gpu-close.py')
nodes = ast.parse(common.read_text(encoding='utf8')).body
exec(compile(ast.Module(body=[n for n in nodes if isinstance(n, ast.FunctionDef)], type_ignores=[]), str(common), 'exec'))
original_path = ROOT/'artifacts/engine-functional/r16-player-gpu-close/run-vjo_i894/result.json'
original = read(original_path)
assert original['status'] == 'FAIL' and len(original['cases']) == 12 and len(original['failures']) == 6
assert all(c['status'] == ('PASS' if c['dpi'] == 1 else 'FAIL') for c in original['cases'])
hashes = {**original['hashes'], **original['artifactHashes']}
for p, h in hashes.items():
    assert sha(p) == h, p
binding = read(original['nativeBuild'])
binary = binding['executable']
original_launch = read(Path(original['cases'][0]['destination'])/'player-launch.json')
package = original_launch['original'][2]
helper = 'scripts/engine/measure-r16-player-input-latency-dpi150.py'
wrapper = 'scripts/engine/measure-r16-player-gpu-close-dpi150.py'
for p in [original_path, Path(__file__), helper, wrapper, 'docs/testing/R16-PLAYER-GPU-CLOSE-DPI150-v1.json']:
    hashes[str(Path(p).resolve())] = sha(p)
base = ROOT/'artifacts/engine-functional/r16-player-gpu-close-dpi150'
base.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
before = hardware()
report = dict(identity='r16-player-gpu-close-dpi150/1', status='RUNNING', originalMatrix=str(original_path),
    hashes=hashes, nativeBuild=original['nativeBuild'], hardwareBefore=before, cases=[], failures=[], skips=[],
    qualification='NOT_RUN', formalAdmission=False, missingCurrentDpi=[192])
(out/'preactor.json').write_text(json.dumps(report, indent=2)+'\n', encoding='utf8')
for repetition in range(3):
    for observed in [False, True]:
        case = dict(id=f'dpi-1.5-rep-{repetition}-observed-{observed}', dpi=1.5, repetition=repetition, observed=observed, status='FAIL')
        folder = out/case['id']
        folder.mkdir()
        case['destination'] = str(folder)
        report['cases'].append(case)
        try:
            env = os.environ.copy()
            env.pop('AI_GAME_PLAYER_OBSERVE_UI_WORK', None)
            command = [sys.executable, '-X', 'utf8', wrapper, helper, binary, package, str(folder), 'on' if observed else 'off']
            process = subprocess.run(command, cwd=ROOT, env=env, capture_output=True, text=True, encoding='utf8', timeout=90, creationflags=subprocess.CREATE_NO_WINDOW)
            (folder/'process.json').write_text(json.dumps(dict(command=command, exit=process.returncode, stdout=process.stdout,
                stderr=process.stderr, profileFrames=3600 if observed else None, uiObservation=env.get('AI_GAME_PLAYER_OBSERVE_UI_WORK')), indent=2)+'\n', encoding='utf8')
            assert process.returncode == 0, process.stderr
            raw = read(folder/'result.json')
            assert raw['status'] == 'PASS' and not raw['failures'] and raw['dpi'] == 1.5 and len(raw['actions']) == 20
            measured = audit(raw, observed, read(package)['project']['id'])
            case.update(status='PASS', pid=raw['pid'], birth=raw['birthFileTime100ns'], actions=20,
                p95UpperBoundMs=raw['p95UpperBoundMs'], gpuAudit=measured)
        except Exception:
            case['error'] = traceback.format_exc()
            report['failures'].append(case['id'])
        print(json.dumps(case), flush=True)
        (out/'progress.json').write_text(json.dumps(report, indent=2)+'\n', encoding='utf8')
report['hardwareAfter'] = hardware()
report['changedInputs'] = [p for p, h in hashes.items() if sha(p) != h]
report['artifactHashes'] = {str(p):sha(p) for p in out.rglob('*') if p.is_file()}
report['status'] = 'PASS_SCOPED_COLLECTION' if not report['failures'] and not report['changedInputs'] and report['hardwareAfter'] == before else 'FAIL'
(out/'result.json').write_text(json.dumps(report, indent=2)+'\n', encoding='utf8')
print(json.dumps(dict(path=str(out/'result.json'), status=report['status'])), flush=True)
sys.exit(report['status'] != 'PASS_SCOPED_COLLECTION')
