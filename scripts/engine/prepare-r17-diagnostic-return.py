import hashlib
import json
from pathlib import Path
import shutil
import tempfile
ROOT=Path(__file__).resolve().parents[2]
def read(p): return json.loads((ROOT/p).read_text(encoding='utf-8-sig'))
def sha(p):
    with (ROOT/p).open('rb') as f: return hashlib.file_digest(f,'sha256').hexdigest()
baseline_path='artifacts/engine-functional/R17/P88-02-diagnostic-return/run-jHTv4q/result.json'
r=read(baseline_path); assert r['scope']=='BASELINE' and r['status']=='FAIL' and len(r['cases'])==len(r['failures'])==2 and not r['skips'] and not r['changedInputs']
for p,h in {**r['hashes'],**r['artifactHashes']}.items(): assert sha(p)==h,p
observations=read(next(iter(r['artifactHashes'])))['observations']
assert len(observations)==2 and sum(o['status']=='ACCEPTED' and o['returnedBytes']>1048576 and o['rows']==16000 for p in observations for o in p['outcomes'])==4
prior='artifacts/engine-functional/r17-changeset-diff-record/record-3_0hlpzc/record.json'; old=read(prior)
assert old['status']=='RECORDED_AND_POST_WRITE_VERIFIED' and sha(old['statusDocument']['receipt'])==old['statusDocument']['receiptSha256']
base=ROOT/'artifacts/engine-functional/r17-diagnostic-return-preparation'; base.mkdir(parents=True,exist_ok=True); out=Path(tempfile.mkdtemp(prefix='prepared-',dir=base)); rel=str(out.relative_to(ROOT)).replace('\\','/')
p='studio/workspace/studio-language-service.ts'; shutil.copyfile(ROOT/p,out/'language-service-before.ts')
contracts=['docs/design/R17-DIAGNOSTIC-RETURN-CONTRACT-v1.json','docs/design/R17-DIAGNOSTIC-COMPILER-BINDINGS-v2.json']
result=dict(identity='r17-diagnostic-return-preparation/1',status='FROZEN_BEFORE_PRODUCT_EDITS',priorRecord=dict(receipt=prior,receiptSha256=sha(prior)),baseline=dict(receipt=baseline_path,receiptSha256=sha(baseline_path)),acceptedBefore=4,contracts=[dict(receipt=p,receiptSha256=sha(p)) for p in contracts],changes=[dict(path=p,beforeSha256=sha(p),beforeSnapshot=rel+'/language-service-before.ts')],newProductPaths=['studio/workspace/diagnostic-return-admission.ts'],qualification='NOT_RUN',formalAdmission=False)
(out/'preparation.json').write_text(json.dumps(result,indent=2)+'\n',encoding='utf-8'); print(json.dumps(dict(preparation=rel+'/preparation.json',acceptedBefore=4)))
