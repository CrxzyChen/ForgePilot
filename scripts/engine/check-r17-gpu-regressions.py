import hashlib,json,re,subprocess,tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2];BASE=ROOT/'artifacts/engine-functional/r17-player-gpu-diagnostics'
out=Path(tempfile.mkdtemp(prefix='regressions-',dir=BASE))
def sha(p):
 with p.open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
sources=[Path(__file__),ROOT/'Cargo.toml',ROOT/'Cargo.lock',ROOT/'crates/player/Cargo.toml',*sorted((ROOT/'crates').rglob('*.rs'))]
hashes={str(p):sha(p) for p in sources};rows=[]
for name,total in [('renderer_gpu_diagnostics',3),('player_control_stdio::tests',9),('renderer_diagnostics::tests',6),('window_gpu_profile::tests',4),('resource_decode_',21)]:
 path=out/(name.replace(':','-')+'.txt')
 with path.open('w',encoding='utf-8') as log:
  r=subprocess.run(['cargo','test','-p','ai-game-player','--bin','ai-game-player',name,'--','--include-ignored','--nocapture'],cwd=ROOT,stdout=log,stderr=subprocess.STDOUT,timeout=600)
 text=path.read_text(encoding='utf-8');passed=len(re.findall(r'^test \S+ \.\.\. ok$',text,re.M))
 rows.append(dict(filter=name,exitCode=r.returncode,passed=passed,expected=total,path=str(path)))
 (out/'observations.json').write_text(json.dumps(rows,indent=2)+'\n')
 assert r.returncode==0 and passed==total and f'test result: ok. {total} passed; 0 failed; 0 ignored;' in text,text[-6000:]
for p,h in hashes.items():assert sha(Path(p))==h,p
hashes.update({row['path']:sha(Path(row['path'])) for row in rows})
result=dict(status='PASS',cases=rows,hashes=hashes,qualification='NOT_RUN',formalAdmission=False)
path=out/'result.json';path.write_text(json.dumps(result,indent=2)+'\n',encoding='utf-8');print(json.dumps(dict(path=str(path),status='PASS',counts={r['filter']:r['passed'] for r in rows})))
