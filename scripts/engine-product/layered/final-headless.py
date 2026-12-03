"""Same real Frontier package through old/final shared application, deterministic CPU observation."""
from pathlib import Path
import json,subprocess,argparse
from sources import ROOT,sha,native_sources,host_sources,write_new
p=argparse.ArgumentParser();p.add_argument('attempt');a=p.parse_args();b=ROOT/'artifacts/engine-product/N11';out=b/('final-headless-'+a.attempt);out.mkdir(exist_ok=False)
jr=lambda p:json.loads(p.read_bytes());n=native_sources();h=host_sources();assert n==jr(b/'final-before-01/native.json') and h==jr(b/'final-before-01/host.json')
package=b/'ordinary/overall-baseline-player-02/stage/player.json';assert package.is_file()
request=out/'request.json';write_new(request,dict(ticks=180,inputs=[dict(tick=1,action='game-7f6be94fca:act/route-6',phase='value',value=1),dict(tick=13,action='game-7f6be94fca:act/route-6',phase='value',value=0)]))
pins={p.relative_to(ROOT).as_posix():sha(p) for p in [Path(__file__).resolve(),package,request]};results={};runs=[]
for variant,build in [('baseline','build-ordinary-baseline-01'),('final','build-ordinary-application-final-01')]:
 binding=b/build/'binding.json';v=jr(binding);exe=b/build/v['executable'];assert sha(exe)==v['sha256'];pins[binding.relative_to(ROOT).as_posix()]=sha(binding)
 dest=out/(variant+'.json');cmd=[str(exe),'--package',str(package),'--observe-runtime',str(dest),'--request',str(request)]
 r=subprocess.run(cmd,cwd=ROOT,capture_output=True,timeout=90,creationflags=subprocess.CREATE_NO_WINDOW);(out/(variant+'.stdout')).write_bytes(r.stdout);(out/(variant+'.stderr')).write_bytes(r.stderr)
 runs.append(dict(variant=variant,exit=r.returncode,binding=binding.relative_to(ROOT).as_posix(),binarySha256=v['sha256'],command=cmd,processRetired=True))
 if r.returncode==0:results[variant]=jr(dest);pins[dest.relative_to(ROOT).as_posix()]=sha(dest)
status='PASS_EXACT_HEADLESS_PARITY' if len(results)==2 and results['baseline']==results['final'] and results['final']['tick']==180 and results['final']['status']=='completed' else 'FAIL'
write_new(out/'inputs.json',pins);write_new(out/'result.json',dict(status=status,runs=runs,ticks=180,inputChanges=2,exactOutputEquality=results.get('baseline')==results.get('final') if len(results)==2 else False,sourcesUnchanged=n==native_sources() and h==host_sources(),scope='Same authored Frontier package and typed inputs through explicit Player --observe-runtime and shared application; full output JSON compared without normalization. No window, GPU timing or human input claim.'))
print('HEADLESS',status,out)
raise SystemExit(0 if status=='PASS_EXACT_HEADLESS_PARITY' else 1)
