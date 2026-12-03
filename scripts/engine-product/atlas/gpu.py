"""Explicit atlas GPU controls with frozen original pixels and current source binding."""
from pathlib import Path
import json,os,re,subprocess,sys
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'layered'))
from sources import ROOT,native_sources,sha,write_new
attempt=sys.argv[1];out=ROOT/'artifacts/engine-product/N12'/('atlas-gpu-'+attempt);out.mkdir(exist_ok=False)
before=native_sources();write_new(out/'sources.json',before)
reference=ROOT/'artifacts/engine-product/N12/atlas-pixels-before-02'
binding=json.loads((reference/'binding.json').read_bytes())
# The exact original pixel files are immutable, including their original source receipt.
fixed={str(p.relative_to(ROOT)):sha(p) for p in reference.iterdir() if p.is_file()}
env=dict(os.environ,AIGAME_ATLAS_PIXELS=str(out/'pixels'),AIGAME_ATLAS_REFERENCE=str(reference),AIGAME_ATLAS_OWNER=str(out/'owner'))
cmd=['cargo','test','--locked','--offline','-p','ai-game-rendering','--lib','glyph_atlas','--','--include-ignored','--test-threads=1']
with (out/'run.log').open('x',encoding='utf8') as log:r=subprocess.run(cmd,cwd=ROOT,env=env,stdout=log,stderr=subprocess.STDOUT)
log=(out/'run.log').read_text(encoding='utf8');cases=[dict(name=n,status=s) for n,s in re.findall(r'^test (.+) \.\.\. (ok|FAILED|ignored[^\r\n]*)$',log,re.M)]
unchanged=before==native_sources() and all(sha(ROOT/p)==h for p,h in fixed.items())
status='PASS' if r.returncode==0 and len(cases)==4 and all(c['status']=='ok' for c in cases) and unchanged else 'FAIL'
artifacts={p.relative_to(ROOT).as_posix():sha(p) for p in out.rglob('*') if p.is_file()}
write_new(out/'result.json',dict(status=status,command=cmd,cases=cases,sourcesUnchanged=unchanged,native=before,reference=fixed,artifacts=artifacts,performance='NOT_QUALIFIED',devices='NOT_QUALIFIED'))
print(status,'4 explicit atlas controls',out);assert status=='PASS'
