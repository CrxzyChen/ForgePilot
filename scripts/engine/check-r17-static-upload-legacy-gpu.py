"""Explicitly run unchanged imported-image and material AO GPU regressions."""
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile

ROOT=Path(__file__).resolve().parents[2]
prior=Path(sys.argv[1]).resolve()
record=json.loads(prior.read_text(encoding='utf8'))
def sha(p):
 with Path(p).open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
assert record['status']=='PASS' and len(record['binaries'])==1
binary,digest=next(iter(record['binaries'].items()));assert sha(binary)==digest
out=Path(tempfile.mkdtemp(prefix='legacy-gpu-',dir=ROOT/'artifacts/engine-functional/r17-static-upload-events'))
hashes={str(prior):sha(prior),str(Path(__file__)):sha(__file__),**record['hashes']}
for p,h in hashes.items():assert sha(p)==h,p
env=os.environ.copy();env['AIGAME_STATIC_RESOURCE_ARTIFACTS']=str(out)
cases=[]
for name in ['static_glb::tests::embedded_image_gpu_residency','material_data_binding::tests::native_occlusion_affects_only_ambient']:
 command=[binary,name,'--ignored','--exact','--test-threads=1','--nocapture']
 result=subprocess.run(command,cwd=ROOT,env=env,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,timeout=120)
 log=out/(name.split('::')[0]+'.log');log.write_bytes(result.stdout)
 text=result.stdout.decode('utf8',errors='replace')
 assert result.returncode==0 and '1 passed; 0 failed; 0 ignored' in text,text
 for path in re.findall(r'AO GPU evidence: (.+) \(27 cases\)',text):
  shutil.copytree(Path(path),out/'material-ao')
 cases.append({'name':name,'status':'PASS','command':command,'exitCode':result.returncode,'log':str(log),'sha256':sha(log)})
for p,h in hashes.items():assert sha(p)==h,p
images=list((out/'material-ao').glob('*.png'));assert len(images)==27
data={'identity':'r17-static-upload-legacy-gpu/1','status':'PASS','cases':cases,'materialAoImages':len(images),'hashes':hashes,'binary':{'path':binary,'sha256':digest},'artifacts':{str(p):sha(p) for p in out.rglob('*') if p.is_file()},'qualification':'NOT_RUN','formalAdmission':False}
(out/'result.json').write_text(json.dumps(data,indent=2)+'\n',encoding='utf8')
print(json.dumps({'record':str(out/'result.json'),'status':'PASS','cases':len(cases),'materialAoImages':len(images)}))
