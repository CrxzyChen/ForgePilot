"""The existing full Rust regression records Interaction sources but not its test target."""
import json,re,subprocess,sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'layered'))
from sources import ROOT,native_sources,write_new
out=ROOT/'artifacts/engine-product/N12'/('atlas-interaction-'+sys.argv[1]);out.mkdir(exist_ok=False)
before=native_sources();cmd=['cargo','test','--locked','--offline','-p','ai-game-interaction','--all-targets','--','--test-threads=1']
r=subprocess.run(cmd,cwd=ROOT,capture_output=True,text=True,encoding='utf8');log=r.stdout+r.stderr;(out/'run.log').write_text(log,encoding='utf8')
cases=[{'name':n,'status':s} for n,s in re.findall(r'^test (.+) \.\.\. (ok|FAILED|ignored[^\r\n]*)$',log,re.M)]
report=dict(status='PASS' if r.returncode==0 and cases and all(c['status']=='ok' for c in cases) and before==native_sources() else 'FAIL',sources=before,sourcesUnchanged=before==native_sources(),command=cmd,cases=cases)
write_new(out/'result.json',report);assert report['status']=='PASS';print('PASS',len(cases),'Interaction cases')
