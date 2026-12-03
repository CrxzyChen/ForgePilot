"""Real GPU feature acceptance plus original fixed-pixel/lifetime oracles, unchanged."""
from pathlib import Path
import json,os,re,subprocess,sys
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'layered'))
from sources import ROOT,native_sources,sha,write_new
out=ROOT/'artifacts/engine-product/N12'/('rendering-tiers-gpu-suite-'+sys.argv[1]);out.mkdir(exist_ok=False)
before=native_sources();runs=[]
for name,key in [('selected_features_pixels_errors_recovery_and_retirement','AIGAME_RENDER_FEATURE_EVIDENCE'),('hdr_range_exposure_ui_resize_and_retirement','AIGAME_IMAGING_EVIDENCE'),('spatial_pixels_versions_and_lifecycle','AIGAME_SPATIAL_EVIDENCE'),('hdr_statistics_adapt_pause_reset_preserve_hud_and_retire','AIGAME_EXPOSURE_EVIDENCE'),('depth_geometry_six_views_match_immediate_with_live_updates','AIGAME_DEPTH_ENCODING_EVIDENCE')]:
 env=dict(os.environ);env[key]=str(out/name)
 cmd=['cargo','test','--locked','--offline','-p','ai-game-rendering','--lib',name,'--','--ignored','--test-threads=1']
 log=out/(name+'.log')
 with log.open('x',encoding='utf8') as f:p=subprocess.run(cmd,cwd=ROOT,env=env,stdout=f,stderr=subprocess.STDOUT)
 content=log.read_text(encoding='utf8');cases=[dict(name=n,status=s) for n,s in re.findall(r'^test (.+) \.\.\. (ok|FAILED|ignored[^\r\n]*)$',content,re.M)]
 runs.append(dict(name=name,exit=p.returncode,cases=cases,log=log.relative_to(ROOT).as_posix(),sha256=sha(log)))
 print(name,p.returncode,len(cases),flush=True)
unchanged=before==native_sources()
report=dict(status='PASS' if unchanged and all(x['exit']==0 and len(x['cases'])==1 and x['cases'][0]['status']=='ok' for x in runs) else 'FAIL',runs=runs,native=before,sourcesUnchanged=unchanged,scriptSha256=sha(__file__),scope='Local real GPU functionality, fixed pixels and lifetime; not physical device matrix or performance')
write_new(out/'result.json',report);assert report['status']=='PASS'
