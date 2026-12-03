"""Selected native target accounting checks with exact logs and source bindings."""
import hashlib, json, os, re, subprocess, tempfile
from pathlib import Path
ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r17-player-frame-targets'
BASE.mkdir(exist_ok=True)
OUT = Path(tempfile.mkdtemp(prefix='checks-', dir=BASE))
def sha(path):
    with path.open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()
inputs = [Path(__file__), ROOT/'docs/design/R17-PLAYER-FRAME-TARGETS-v1.json', ROOT/'Cargo.toml', ROOT/'Cargo.lock',
    *sorted((ROOT/'crates').rglob('Cargo.toml')), *sorted((ROOT/'crates').rglob('*.rs')), *sorted((ROOT/'crates').rglob('*.wgsl'))]
hashes = {str(p):sha(p) for p in inputs}
env = os.environ.copy(); env['AIGAME_FRAME_TARGET_ARTIFACTS'] = str(OUT/'gpu')
cases = []
for name, selection, count, ignored in [('targets', 'renderer_frame_targets::tests::', 2, True),
        ('protocol', 'player_control_stdio::tests::', 13, False),
        ('request-lifecycle', 'renderer_diagnostics::tests::', None, False)]:
    command=['cargo','test','-p','ai-game-player','--bin','ai-game-player',selection,'--','--test-threads=1']
    if ignored: command.append('--include-ignored')
    result=subprocess.run(command,cwd=ROOT,env=env,stdout=subprocess.PIPE,stderr=subprocess.STDOUT)
    log=OUT/(name+'.log');log.write_bytes(result.stdout)
    text=result.stdout.decode('utf-8',errors='replace')
    match=re.search(r'test result: ok\. (\d+) passed; (\d+) failed; (\d+) ignored;',text)
    passed=int(match[1]) if match else 0
    ok=result.returncode==0 and match is not None and passed>0 and int(match[2])==0 and int(match[3])==0 and (count is None or passed==count)
    cases.append(dict(id=name,command=command,exitCode=result.returncode,passed=passed,expected=count,status='PASS' if ok else 'FAIL',log=str(log),sha256=sha(log)))
    print(json.dumps(cases[-1]),flush=True)
changed=[p for p,h in hashes.items() if sha(Path(p))!=h]
result=dict(identity='r17-player-frame-target-checks/1',status='PASS' if not changed and all(c['status']=='PASS' for c in cases) else 'FAIL',
    cases=cases,hashes=hashes,changedInputs=changed,artifacts={str(p):sha(p) for p in OUT.rglob('*') if p.is_file()},qualification='NOT_RUN',formalAdmission=False)
path=OUT/'result.json';path.write_text(json.dumps(result,indent=2)+'\n',encoding='utf-8');print(json.dumps(dict(path=str(path),status=result['status'])))
raise SystemExit(result['status']!='PASS')
