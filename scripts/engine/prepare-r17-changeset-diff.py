import hashlib
import json
from pathlib import Path
import shutil
import tempfile

ROOT=Path(__file__).resolve().parents[2]
def read(p): return json.loads((ROOT/p).read_text(encoding='utf-8-sig'))
def sha(p):
    with (ROOT/p).open('rb') as f: return hashlib.file_digest(f,'sha256').hexdigest()
baseline_path='artifacts/engine-functional/R17/P88-01-changeset-diff/run-0gnCAp/result.json'
b=read(baseline_path); assert b['status']=='FAIL' and len(b['cases'])==len(b['failures'])==4 and not b['skips'] and not b['changedInputs']
for p,h in {**b['hashes'],**b['artifactHashes']}.items(): assert sha(p)==h,p
observations=read(next(iter(b['artifactHashes'])))['observations']
assert len(observations)==4 and sum(o['status']=='ACCEPTED' and o['previewBytes']>262144 for p in observations for o in p['outcomes'])==8
prior='artifacts/engine-functional/r17-changeset-source-record/record-o22ksta9/record.json'; r=read(prior)
assert r['status']=='RECORDED_AND_POST_WRITE_VERIFIED' and sha(r['statusDocument']['receipt'])==r['statusDocument']['receiptSha256']
base=ROOT/'artifacts/engine-functional/r17-changeset-diff-preparation'; base.mkdir(parents=True,exist_ok=True); out=Path(tempfile.mkdtemp(prefix='prepared-',dir=base)); rel=str(out.relative_to(ROOT)).replace('\\','/')
p='studio/workspace/changesets/index.ts'; shutil.copyfile(ROOT/p,out/'index-before.ts')
contracts=['docs/design/R17-CHANGESET-DIFF-CONTRACT-v1.json','docs/design/R17-DIFF-BASELINE-INPUT-CORRECTION-v2.json']
result=dict(identity='r17-changeset-diff-preparation/1',status='FROZEN_BEFORE_PRODUCT_EDITS',priorRecord=dict(receipt=prior,receiptSha256=sha(prior)),baseline=dict(receipt=baseline_path,receiptSha256=sha(baseline_path)),acceptedBefore=8,contracts=[dict(receipt=p,receiptSha256=sha(p)) for p in contracts],changes=[dict(path=p,beforeSha256=sha(p),beforeSnapshot=rel+'/index-before.ts')],newProductPaths=['studio/workspace/changesets/diff-admission.ts'],qualification='NOT_RUN',formalAdmission=False)
(out/'preparation.json').write_text(json.dumps(result,indent=2)+'\n',encoding='utf-8'); print(json.dumps(dict(preparation=rel+'/preparation.json',acceptedBefore=8)))
