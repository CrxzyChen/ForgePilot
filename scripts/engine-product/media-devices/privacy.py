"""Resolve ordinary Rendering visibility with rustc, preserving the four old controls."""
import argparse,json,subprocess
from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"layered"))
from sources import ROOT,native_sources,sha,write_new
p=argparse.ArgumentParser();p.add_argument('attempt');p.add_argument('--binding',required=True);a=p.parse_args()
build=ROOT/a.binding;binding=json.loads(build.read_bytes());before=native_sources()
assert binding['sources']==before and binding['buildProfile']=='release'
assert sha(build.parent/binding['executable'])==binding['sha256']
rows=[]
for line in (build.parent/'build.log').read_text(encoding='utf8').splitlines():
 try:r=json.loads(line)
 except ValueError:continue
 if r.get('reason')=='compiler-artifact' and r['target']['name']=='ai_game_rendering':rows.append(r)
assert len(rows)==1 and rows[0]['features']==[]
lib=Path(next(n for n in rows[0]['filenames'] if n.endswith('.rlib')))
out=ROOT/'artifacts/engine-product/N11'/('media-privacy-'+a.attempt);out.mkdir(exist_ok=False)
cases=[
 ('renderer_media','fn observe(r:&ai_game_rendering::Renderer){let _=&r.media;}fn main(){}','E0616'),
 ('private_media_module','use ai_game_rendering::gpu_wgpu::media;fn main(){}','E0603'),
 ('service_generation','fn main(){let s=ai_game_rendering::RenderingServer::default();let _=s.media_generation;}','E0616'),
 ('ordinary_media_dto','fn main(){let mut s=ai_game_rendering::RenderingServer::default();let _=s.media_clear(1);let _=s.media_observation();let _=ai_game_rendering::RenderingServer::media_frame;}',''),
]
policy=ROOT/'docs/development/contracts/N11-RENDERING-PUBLIC-API.json';inspection=[]
results=[]
for name,code,error in cases:
 source=out/(name+'.rs');source.write_text(code+'\n',encoding='utf8')
 command=['rustc','--edition','2024','--emit=metadata','--crate-name','n11_'+name,'-L','dependency='+str(lib.parent),'--extern','ai_game_rendering='+str(lib),str(source),'--out-dir',str(out)]
 r=subprocess.run(command,cwd=ROOT,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,encoding='utf8');log=out/(name+'.log');log.write_text(r.stdout,encoding='utf8')
 passed=(r.returncode!=0 and 'error['+error+']' in r.stdout) if error else r.returncode==0
 results.append(dict(name=name,status='PASS' if passed else 'FAIL',expectedCompilerError=error or None,exit=r.returncode,command=command,sourceSha256=sha(source),logSha256=sha(log)))
unchanged=before==native_sources()
report=dict(status='PASS' if unchanged and all(r['status']=='PASS' for r in results) else 'FAIL',cases=results,inspectionEntries=inspection,sourcesUnchanged=unchanged,ordinaryFeatures=rows[0]['features'],librarySha256=sha(lib),buildBindingSha256=sha(build),policySha256=sha(policy),scriptSha256=sha(__file__),scope='Four additive Media controls; original Rendering controls run separately without changes.')
write_new(out/'sources.json',before);write_new(out/'result.json',report)
print(report['status'],len(results),'ordinary release compiler controls',out)
assert report['status']=='PASS'
