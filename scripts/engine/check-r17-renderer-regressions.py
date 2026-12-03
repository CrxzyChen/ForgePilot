import hashlib,json,re,subprocess,tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2];BASE=ROOT/'artifacts/engine-functional/r17-player-renderer-diagnostics'
out=Path(tempfile.mkdtemp(prefix='regressions-',dir=BASE));binary=ROOT/'target/debug/deps/ai_game_player-892f807d1a20105e.exe'
def sha(p):
 with p.open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
sources=[Path(__file__),ROOT/'Cargo.toml',ROOT/'Cargo.lock',ROOT/'crates/player/Cargo.toml',*sorted((ROOT/'crates').rglob('*.rs')),binary]
hashes={str(p):sha(p) for p in sources};rows=[]
terminal=BASE/'renderer-unit-final.txt';text=terminal.read_text(encoding='utf-8-sig')
assert re.search(r'test result: ok\. 6 passed; 0 failed; 0 ignored;',text)
rows.append(dict(filter='renderer_diagnostics::tests',path=str(terminal),exitCode=0,execution='cargo test terminal log; caller verifies terminal exit0'))
for filter in ['player_control_stdio::tests','resource_decode_']:
 r=subprocess.run([str(binary),filter,'--nocapture'],cwd=ROOT,capture_output=True,text=True,encoding='utf-8',timeout=60)
 path=out/(filter.replace(':','-')+'.txt');path.write_text(r.stdout+r.stderr,encoding='utf-8')
 assert r.returncode==0 and re.search(r'test result: ok\. [1-9]\d* passed; 0 failed; 0 ignored;',r.stdout),r.stdout+r.stderr
 rows.append(dict(filter=filter,path=str(path),exitCode=r.returncode))
for p,h in hashes.items():assert sha(Path(p))==h,p
hashes.update({str(Path(row['path'])):sha(Path(row['path'])) for row in rows})
result=dict(status='PASS',cases=rows,hashes=hashes,qualification='NOT_RUN',formalAdmission=False)
path=out/'result.json';path.write_text(json.dumps(result,indent=2)+'\n',encoding='utf-8');print(json.dumps(dict(path=str(path),status='PASS',counts={row['filter']:len(re.findall(r'^test \S+ \.\.\. ok$',Path(row['path']).read_text(encoding='utf-8-sig'),re.M)) for row in rows})))
