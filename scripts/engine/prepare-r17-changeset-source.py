import hashlib
import json
from pathlib import Path
import shutil
import tempfile

ROOT = Path(__file__).resolve().parents[2]
def read(p): return json.loads((ROOT/p).read_text(encoding='utf-8-sig'))
def sha(p):
    with (ROOT/p).open('rb') as f: return hashlib.file_digest(f,'sha256').hexdigest()
baseline_path='artifacts/engine-functional/R17/P88-01-changeset-source/run-iD8PoB/result.json'
b=read(baseline_path); assert b['status']=='FAIL' and len(b['cases'])==len(b['failures'])==5 and not b['skips'] and not b['changedInputs']
for p,h in {**b['hashes'],**b['artifactHashes']}.items(): assert sha(p)==h,p
o=read(next(iter(b['artifactHashes'])))['observations']; assert all(x['status']=='ACCEPTED' for p in o for x in p['outcomes'])
base=ROOT/'artifacts/engine-functional/r17-changeset-source-preparation'; base.mkdir(parents=True,exist_ok=True); out=Path(tempfile.mkdtemp(prefix='prepared-',dir=base)); rel=str(out.relative_to(ROOT)).replace('\\','/')
p='studio/workspace/changesets/index.ts'; shutil.copyfile(ROOT/p,out/'index-before.ts'); contract='docs/design/R17-CHANGESET-SOURCE-CONTRACT-v1.json'
r=dict(identity='r17-changeset-source-preparation/1',status='FROZEN_BEFORE_PRODUCT_EDITS',baseline=dict(receipt=baseline_path,receiptSha256=sha(baseline_path)),acceptedBefore=10,contract=dict(receipt=contract,receiptSha256=sha(contract)),changes=[dict(path=p,beforeSha256=sha(p),beforeSnapshot=rel+'/index-before.ts')],newProductPaths=['studio/workspace/changesets/source-snapshot.ts'],qualification='NOT_RUN',formalAdmission=False)
(out/'preparation.json').write_text(json.dumps(r,indent=2)+'\n',encoding='utf8'); print(json.dumps(dict(preparation=rel+'/preparation.json',acceptedBefore=10)))
