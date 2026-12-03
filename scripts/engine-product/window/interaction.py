from pathlib import Path
import json,re,subprocess,sys
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'layered'))
from sources import ROOT,native_sources,sha,write_new
out=ROOT/'artifacts/engine-product/N12'/('window-interaction-'+sys.argv[1]);out.mkdir(exist_ok=False)
before=native_sources();command=['cargo','test','--locked','--offline','-p','ai-game-interaction','--all-targets','--','--test-threads=1']
with (out/'run.log').open('x',encoding='utf8') as f:r=subprocess.run(command,cwd=ROOT,stdout=f,stderr=subprocess.STDOUT)
log=(out/'run.log').read_text(encoding='utf8');cases=[dict(name=n,status=s) for n,s in re.findall(r'^test (.+) \.\.\. (ok|FAILED|ignored[^\r\n]*)$',log,re.M)]
after=native_sources();status='PASS' if r.returncode==0 and cases and all(c['status']=='ok' for c in cases) and before==after else 'FAIL'
write_new(out/'result.json',dict(status=status,command=command,exit=r.returncode,cases=cases,sourcesUnchanged=before==after,sources=before,logSha256=sha(out/'run.log'),scriptSha256=sha(__file__)))
print(status,len(cases),'Interaction tests',out);assert status=='PASS'
