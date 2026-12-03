"""Resume the prepared diagnostic, avoiding unrelated full-workspace downloads."""
from pathlib import Path
import hashlib,json,re,shutil,subprocess,sys
root=Path.cwd();out=Path(sys.argv[1]).resolve();iso=out/'isolated-root'
method=json.loads((out/'method.json').read_text(encoding='utf-8'));hashes=method['hashes'];copies=method['sourceCopies'];edits=method['edits']
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
def bind(p):p=Path(p).resolve();hashes[str(p)]=sha(p);return p
def write(p,r):p.write_text(json.dumps(r,indent=2),encoding='utf-8')
for p,h in hashes.items():assert sha(p)==h,p
bind(__file__)
source=root/'scripts/engine-product/build-native-tick-phases.py';code=source.read_text(encoding='utf-8').split('runs=[]\n',1)[1]
before="['metadata','--locked','--offline'";assert code.count(before)==1
code=code.replace(before,"['metadata','--no-deps','--locked','--offline'").replace("f'cargo-{i}.log'","f'cargo-checked-{i}.log'").replace("out/'failure.json'","out/'failure-checked.json'")
write(out/'resume-method.json',dict(source=str(source),sha256=sha(source),helper=str(Path(__file__).resolve()),helperSha256=sha(__file__),reason='Full metadata attempted unrelated uncached anstyle; --no-deps metadata avoids downloads, targeted builds remain --locked --offline. Original failure/log retained.'))
bind(out/'resume-method.json');runs=[]
exec(compile(code,str(source),'exec'))
