"""Run source-bound ordinary desktop paths without replacing prior evidence."""
from pathlib import Path
import json,sys,subprocess,os,zipfile
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'layered'))
from sources import ROOT,native_sources,host_sources,sha,write_new
attempt=sys.argv[1];binding=(ROOT/sys.argv[2]).resolve();out=ROOT/'artifacts/engine-product/N13'/('advanced-desktop-'+attempt);out.mkdir(exist_ok=False)
if os.name!='nt':
 active=[line for line in subprocess.check_output(['ps','-A','-o','pid=,comm='],text=True).splitlines()if line.split()and Path(line.split()[-1]).name in {'player','player.exe','ai-game-player','candidate-player','cargo','rustc','rust-lld'}]
 write_new(out/'native-preflight.json',active);assert not active,active
native=native_sources();host=host_sources();build=json.loads(binding.read_bytes());assert native==build['sources']
exe=binding.parent/build['executable'];assert sha(exe)==build['sha256'];exe.chmod(exe.stat().st_mode|0o100)
rows=[]
suites=[('advanced','scripts/engine-product/advanced-imaging/ordinary.mjs'),('original-tiers','scripts/engine-product/rendering-features/ordinary.mjs'),('original-mixed','scripts/engine-product/vertical/mixed.mjs')]
if '--advanced-only' in sys.argv:suites=suites[:1]
if '--skip-mixed' in sys.argv:suites=[s for s in suites if s[0]!='original-mixed']
if '--tiers-only' in sys.argv:suites=[s for s in suites if s[0]=='original-tiers']
for name,script in suites:
 command=['node',script,str(binding),attempt]
 with (out/(name+'.log')).open('x',encoding='utf8')as f:code=subprocess.call(command,cwd=ROOT,stdout=f,stderr=subprocess.STDOUT)
 rows.append({'name':name,'command':command,'exit':code});print(name,code,flush=True)
unchanged=native==native_sources()and host==host_sources()
report={'status':'PASS'if unchanged and all(r['exit']==0 for r in rows)else'FAIL','native':native,'host':host,'sourcesUnchanged':unchanged,'build':str(binding),'executableSha256':build['sha256'],'runs':rows,'scope':'Actual native windows: Player and Studio NativePreviewService. No full Electron, mobile, performance or device qualification.'}
write_new(out/'result.json',report)
folders=[out,binding.parent,ROOT/'artifacts/engine-product/N13'/('advanced-ordinary-'+attempt),ROOT/'artifacts/engine-product/N12'/('rendering-tiers-ordinary-'+attempt),ROOT/'artifacts/engine-product/N12'/('vertical-mixed-'+attempt)]
for arg in sys.argv[3:]:
 if arg.startswith('--include='):
  prior=arg.split('=',1)[1];assert all(c.isalnum()or c=='-'for c in prior)
  folders.extend([ROOT/'artifacts/engine-product/N13'/('advanced-desktop-'+prior),ROOT/'artifacts/engine-product/N13'/('advanced-ordinary-'+prior),ROOT/'artifacts/engine-product/N12'/('rendering-tiers-ordinary-'+prior),ROOT/'artifacts/engine-product/N12'/('vertical-mixed-'+prior)])
with zipfile.ZipFile(out.with_suffix('.zip'),'x',zipfile.ZIP_DEFLATED)as z:
 for folder in folders:
  if not folder.exists():continue
  for p in folder.rglob('*'):
   if p.is_file()and p.suffix in ('.json','.log','.png')and not any(x in ('project','stage')for x in p.relative_to(folder).parts):z.write(p,p.relative_to(ROOT).as_posix())
print(report['status'],out.with_suffix('.zip'),flush=True);assert report['status']=='PASS'
