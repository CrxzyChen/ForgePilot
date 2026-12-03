"""Bind the real dev-profile headless runtime used by N11-03 paired replay."""
import json,subprocess,shutil,sys,re
from sources import ROOT,native_sources,write_new,sha
assert len(sys.argv)==2 and re.fullmatch('[a-z0-9-]+',sys.argv[1])
out=ROOT/('artifacts/engine-product/N11/build-runtime-'+sys.argv[1]);out.mkdir(exist_ok=False)
before=native_sources();write_new(out/'sources.json',before)
command=['cargo','build','--locked','--offline','-p','ai-game-runtime','--bin','game-runtime','--message-format=json']
write_new(out/'method.json',{'command':command,'scriptSha256':sha(__file__)})
with (out/'build.log').open('x',encoding='utf8') as log:
 run=subprocess.run(command,cwd=ROOT,stdout=log,stderr=subprocess.STDOUT)
after=native_sources();terminal={'exit':run.returncode,'sourcesUnchanged':before==after,'mismatches':[p for p in before.keys()|after.keys() if before.get(p)!=after.get(p)]}
write_new(out/'terminal.json',terminal);assert run.returncode==0 and before==after,terminal
products=[]
for line in (out/'build.log').read_text(encoding='utf8').splitlines():
 try:row=json.loads(line)
 except ValueError:continue
 if row.get('reason')=='compiler-artifact' and row.get('executable') and row['target']['name']=='game-runtime':products.append(row)
assert len(products)==1
shutil.copyfile(products[0]['executable'],out/'runtime.exe')
write_new(out/'binding.json',{'version':'n11-runtime-build/1','sources':before,'executable':'runtime.exe','sha256':sha(out/'runtime.exe'),'buildProfile':'dev','terminal':terminal,'command':command,'product':products[0],'buildLogSha256':sha(out/'build.log')})
print('BOUND '+str(out/'runtime.exe'),flush=True)
