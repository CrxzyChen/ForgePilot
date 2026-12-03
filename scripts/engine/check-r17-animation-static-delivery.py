"""Check new harnesses and prove applicability of unchanged host/UI evidence."""
import hashlib,json,subprocess,tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
BASE=ROOT/'artifacts/engine-functional/r17-animation-static-delivery'
out=Path(tempfile.mkdtemp(prefix='checks-',dir=BASE))
def sha(p):
 with Path(p).open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def read(p):return json.loads(Path(p).read_text(encoding='utf8'))
prior=ROOT/'artifacts/engine-functional/r17-animation-source-workbench/checks-nccefh30/result.json'
d=read(prior);assert d['status']=='PASS' and not d['changedInputs']
for p,h in d['hashes'].items():assert sha(p)==h,p
reused=[]
for case in d['cases']:
 if case['id']=='actual-dependency-guard':continue
 assert case['status']=='PASS' and case['exitCode']==0 and sha(case['log'])==case['sha256']
 reused.append(case)
assert len(reused)==4
files=['scripts/engine/check-r17-animation-static-command.mjs','scripts/engine/check-r17-animation-static-workbench.mjs','scripts/engine/prepare-r17-animation-static-delivery.mjs']
inputs=[Path(__file__),prior,ROOT/'docs/design/R17-ANIMATION-STATIC-DELIVERY-v1.json',*[ROOT/p for p in files]]
hashes={str(p):sha(p) for p in inputs};cases=[]
commands=[['node','--check',p] for p in files]+[['node','node_modules/oxlint/bin/oxlint',*files]]
for i,command in enumerate(commands):
 log=out/f'check-{i}.log'
 with log.open('wb') as output:result=subprocess.run(command,cwd=ROOT,stdout=output,stderr=subprocess.STDOUT,timeout=60)
 cases.append({'command':command,'exitCode':result.returncode,'log':str(log),'sha256':sha(log),'status':'PASS' if result.returncode==0 else 'FAIL'})
changed=[p for p,h in hashes.items() if sha(p)!=h]
record={'identity':'r17-animation-static-delivery-checks/1','status':'PASS' if all(c['status']=='PASS' for c in cases) and not changed else 'FAIL','cases':cases,'reused':{'path':str(prior),'sha256':sha(prior),'exactUnchangedInputs':len(d['hashes']),'cases':reused,'scope':'Unchanged TypeScript host/UI and tools only. Native dependency guard is supplied by parent native audit, not reused from this old check.'},'hashes':hashes,'changedInputs':changed,'qualification':'NOT_RUN','formalAdmission':False}
(out/'result.json').write_text(json.dumps(record,indent=2)+'\n',encoding='utf8');print(json.dumps({'path':str(out/'result.json'),'status':record['status'],'newChecks':len(cases),'reusedChecks':len(reused)}));raise SystemExit(record['status']!='PASS')
