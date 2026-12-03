"""Same128-frame analysis, bound to the capture that includes explicit decoder spans."""
from pathlib import Path
import hashlib,json,runpy,sys,tempfile
p=Path('scripts/engine-product/analyze-native-call-task-128.py').resolve()
source=p.read_text(encoding='utf-8');code=source.replace('N08-NATIVE-CALL-TASK-128.json','N08-NATIVE-CALL-DECODER-128.json')
assert code!=source
out=Path(tempfile.mkdtemp(prefix='native-call-decoder128-driver-',dir='artifacts/engine-product/N08')).resolve()
generated=out/'analyze.py';generated.write_text(code,encoding='utf-8')
(out/'derivation.json').write_text(json.dumps(dict(source=str(p),sourceSha256=hashlib.sha256(p.read_bytes()).hexdigest(),generated=str(generated),generatedSha256=hashlib.sha256(generated.read_bytes()).hexdigest()),indent=2)+'\n',encoding='utf-8')
sys.argv=[str(generated),sys.argv[1]];runpy.run_path(str(generated),run_name='__main__')
