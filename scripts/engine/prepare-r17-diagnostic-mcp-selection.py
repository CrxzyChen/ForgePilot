import hashlib
import json
from pathlib import Path
import shutil
import tempfile
ROOT=Path(__file__).resolve().parents[2]
def read(p): return json.loads((ROOT/p).read_text(encoding='utf-8-sig'))
def sha(p):
    with (ROOT/p).open('rb') as f: return hashlib.file_digest(f,'sha256').hexdigest()
p='artifacts/engine-functional/R17/P88-02-diagnostic-mcp-selection/run-tsbCAD/result.json'; r=read(p)
assert r['scope']=='BASELINE' and r['status']=='FAIL' and len(r['cases'])==len(r['failures'])==1 and not r['skips'] and not r['changedInputs']
for f,h in {**r['hashes'],**r['artifactHashes']}.items(): assert sha(f)==h,f
observations=read(next(iter(r['artifactHashes'])))['observations']; assert len(observations)==1 and observations[0]['pathAdvertised'] is False
base=ROOT/'artifacts/engine-functional/r17-diagnostic-mcp-preparation'; base.mkdir(parents=True,exist_ok=True); out=Path(tempfile.mkdtemp(prefix='prepared-',dir=base)); rel=str(out.relative_to(ROOT)).replace('\\','/')
source='studio/server/engine-mcp-server.ts'; shutil.copyfile(ROOT/source,out/'mcp-before.ts'); contract='docs/design/R17-DIAGNOSTIC-MCP-SELECTION-v1.json'
result=dict(identity='r17-diagnostic-mcp-preparation/1',status='FROZEN_BEFORE_MCP_PRODUCT_EDITS',baseline=dict(receipt=p,receiptSha256=sha(p)),contract=dict(receipt=contract,receiptSha256=sha(contract)),changes=[dict(path=source,beforeSha256=sha(source),beforeSnapshot=rel+'/mcp-before.ts')],qualification='NOT_RUN',formalAdmission=False)
(out/'preparation.json').write_text(json.dumps(result,indent=2)+'\n',encoding='utf-8'); print(json.dumps(dict(preparation=rel+'/preparation.json')))
