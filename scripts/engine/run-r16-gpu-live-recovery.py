"""One fixed original input journey with explicit existing device-loss injection."""
import ast
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import traceback

ROOT = Path(__file__).resolve().parents[2]
common = Path('scripts/engine/run-r16-player-gpu-close.py')
nodes = ast.parse(common.read_text(encoding='utf8')).body
exec(compile(ast.Module(body=[n for n in nodes if isinstance(n, ast.FunctionDef)], type_ignores=[]), str(common), 'exec'))
binding_path = ROOT/'artifacts/engine-functional/r16-player-gpu-error-scope-build/prepared-8iip8ij7/build-binding.json'
binding = read(binding_path)
assert binding['status'] == 'PASS_CURRENT_PRIVATE_RELEASE_BUILD_ONLY'
hashes = {**binding['sourceHashes'], **binding['protectedHashes'], binding['executable']:binding['executableSha256']}
old = read(ROOT/'artifacts/engine-functional/R16/player-input-latency/run-eRylwR/result.json')
package = Path(next(p for p in old['hashes'] if p.endswith('input-latency.player.json')))
hashes.update({p:h for p,h in old['hashes'].items() if Path(p).resolve().is_relative_to(package.parent.resolve())})
for p, h in hashes.items(): assert sha(p) == h, p
helper = 'scripts/engine/measure-r16-player-input-latency.py'
wrapper = 'scripts/engine/measure-r16-player-frame-observation.py'
for p in [helper, wrapper, common, binding_path, Path(__file__), ROOT/'docs/testing/R16-GPU-CAPACITY-RECOVERY-v1.json',
          ROOT/'scripts/engine/check-r16-player-input-latency-evidence.py', ROOT/'scripts/engine/r16_gpu_close_audit.py']:
    hashes[str(Path(p).resolve())] = sha(p)
base = ROOT/'artifacts/engine-functional/r16-gpu-live-recovery'
base.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
folder = out/'journey'; folder.mkdir()
command = [sys.executable, '-X', 'utf8', wrapper, helper, binding['executable'], str(package), str(folder), 'on']
before = hardware()
report = dict(identity='r16-gpu-live-recovery/1', status='RUNNING', hashes=hashes, command=command,
    injection={'AIGAME_PLAYER_SMOKE_DEVICE_LOSS_AT_FRAME':'60'}, destination=str(folder), hardwareBefore=before,
    qualification='NOT_RUN', formalAdmission=False)
(out/'preactor.json').write_text(json.dumps(report,indent=2)+'\n',encoding='utf8')
try:
    env = os.environ.copy(); env.pop('AI_GAME_PLAYER_OBSERVE_UI_WORK', None)
    env['AIGAME_PLAYER_SMOKE_DEVICE_LOSS_AT_FRAME'] = '60'
    result = subprocess.run(command,cwd=ROOT,env=env,capture_output=True,text=True,encoding='utf8',timeout=90,creationflags=subprocess.CREATE_NO_WINDOW)
    (folder/'process.json').write_text(json.dumps(dict(command=command,exit=result.returncode,stdout=result.stdout,stderr=result.stderr),indent=2)+'\n',encoding='utf8')
    raw = read(folder/'result.json')
    assert result.returncode == 0 and raw['status'] == 'PASS' and raw['failures'] == [] and raw['dpi'] == 1
    ended = [r for r in raw['trace'] if r['stage']=='window-loop-ended']; assert len(ended)==1
    gpu = ended[0]['details']['gpuFrameTimings']
    assert gpu['status']=='INCOMPLETE' and len(gpu['lostSegments'])==1 and gpu['samples']
    assert {s['deviceGeneration'] for s in gpu['samples']} == {2}
    assert {s['deviceGeneration'] for s in gpu['lostSegments'][0]['samples']} == {1}
    assert raw['close']['close']['completedMs'] <= 2000
    report.update(status='COLLECTED_SCOPED_RECOVERY', actions=len(raw['actions']),p95UpperBoundMs=raw['p95UpperBoundMs'],
        closeMs=raw['close']['close']['completedMs'],currentQueries=gpu['queryPairs'],lostQueries=gpu['lostSegments'][0]['queryPairs'])
except Exception: report.update(status='FAIL',error=traceback.format_exc())
report['hardwareAfter']=hardware()
report['changedInputs']=[p for p,h in hashes.items() if sha(p)!=h]
if report['changedInputs'] or report['hardwareAfter']!=before: report['status']='FAIL_IDENTITY_CHANGED'
report['artifactHashes']={str(p):sha(p) for p in out.rglob('*') if p.is_file()}
(out/'result.json').write_text(json.dumps(report,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(path=str(out/'result.json'),status=report['status'],error=report.get('error'))),flush=True)
sys.exit(report['status']!='COLLECTED_SCOPED_RECOVERY')
