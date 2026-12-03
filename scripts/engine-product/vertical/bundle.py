"""Archive current target evidence without changing historical results."""
from pathlib import Path
import json,sys,subprocess,tarfile,re,os,stat
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'layered'))
from sources import ROOT,native_sources,host_sources,sha,write_new
target=sys.argv[1];assert target in ['linux','macos'];base=ROOT/'artifacts/engine-product/N12'
assert (base/f'vertical-{target}-simulation-01.exit').read_text().strip()=='0'
assert (base/f'vertical-{target}-mixed-01.exit').read_text().strip()=='0'
assert (base/f'vertical-{target}-export-01.exit').read_text().strip()=='0'
bound=base/('desktop-platforms-target-ubuntu-05' if target=='linux' else 'desktop-platforms-target-macos-06')
b=json.loads((bound/'binding.json').read_bytes());native,host=native_sources(),host_sources();assert native==b['sources'] and sha(bound/b['executable'])==b['sha256']
out=base/f'vertical-target-{target}-01';out.mkdir()
processes=subprocess.check_output(['ps','-A','-o','pid=,comm='],text=True)
live=[l.strip() for l in processes.splitlines() if Path(l.strip().split(maxsplit=1)[-1]).name in ['ai-game-player','candidate-player','player','game-runtime']]
assert not live,live
helper=None
if target=='linux':
 p=ROOT/'node_modules/electron/dist/chrome-sandbox';s=p.stat();helper={'uid':s.st_uid,'gid':s.st_gid,'mode':oct(stat.S_IMODE(s.st_mode)),'sha256':sha(p)}
 assert (s.st_uid,s.st_gid,stat.S_IMODE(s.st_mode))==(1000,1000,0o755)
scripts=[ROOT/'scripts/engine-product'/suite/name for suite,name in [('physics','ordinary.mjs'),('physics','fixture.mjs'),('navigation','ordinary.mjs'),('navigation','fixture.mjs'),('vertical','fixture.mjs'),('vertical','mixed.mjs'),('vertical','export.mjs'),('vertical','generate.mjs')]]
write_new(out/'sources.json',{'status':'PASS','native':native,'host':host,'scripts':{p.relative_to(ROOT).as_posix():sha(p) for p in scripts},'binding':str(bound/'binding.json'),'releasePlayerSha256':b['sha256'],'profile':json.loads(subprocess.check_output([str(bound/b['executable']),'--engine-capabilities'])),'retiredProcesses':live,'linuxHelper':helper})
prefixes=[f'physics-ordinary-vertical-{target}-01',f'navigation-ordinary-vertical-{target}-01',f'vertical-mixed-{target}-01',f'vertical-export-{target}-01',f'vertical-generated-{target}-01',f'vertical-target-{target}-01',f'vertical-{target}-']
included=[];omitted=[]
for entry in sorted(base.iterdir()):
 if not any(entry.name.startswith(p) for p in prefixes):continue
 for p in sorted(entry.rglob('*')) if entry.is_dir() else [entry]:
  if not p.is_file():continue
  row={'path':p.relative_to(base).as_posix(),'sha256':sha(p),'bytes':p.stat().st_size}
  (included if p.suffix.lower() in ['.json','.log','.exit','.ts','.mjs','.md','.png'] else omitted).append(row)
archive=base/f'vertical-evidence-{target}-01.tar.gz'
with tarfile.open(archive,'x:gz') as z:
 for row in included:z.add(base/row['path'],arcname=row['path'])
write_new(base/f'vertical-evidence-{target}-01.json',{'status':'PASS','archive':archive.name,'sha256':sha(archive),'bytes':archive.stat().st_size,'included':included,'omittedBinaryFiles':omitted,'scope':'All selected raw reports/saves/project source/logs; binary assets and executables retain hashes and source/binary bindings, not re-downloaded.'})
print(json.dumps({'status':'PASS','archive':str(archive),'sha256':sha(archive),'bytes':archive.stat().st_size,'files':len(included)}))
