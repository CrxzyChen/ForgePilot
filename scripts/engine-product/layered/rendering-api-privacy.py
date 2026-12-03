"""Resolve ordinary Rendering visibility with rustc, preserving the four old controls."""
import argparse,json,subprocess
from pathlib import Path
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
out=ROOT/'artifacts/engine-product/N11'/('api-privacy-'+a.attempt);out.mkdir(exist_ok=False)
cases=[
 ('server_owner','fn main(){ let s=ai_game_rendering::RenderingServer::default(); let _=s.renderer; }','E0616'),
 ('renderer_scene','fn observe(r:&ai_game_rendering::Renderer){ let _=&r.scene; } fn main(){}','E0616'),
 ('gpu_module','use ai_game_rendering::gpu_wgpu; fn main(){}','E0603'),
 ('test_inspection','fn main(){ let s=ai_game_rendering::RenderingServer::default(); let _=s.inspect_renderer(); }','E0599'),
 ('batch_allocation','fn main(){ let _=ai_game_rendering::animation_gpu_batch::Batch::palette; }','E0603'),
 ('gpu_cache_fields','fn observe(r:&mut ai_game_rendering::render_resources::RenderResources){r.gpu.static_mesh_budget=0;r.gpu.texture_cache.clear();} fn main(){}','E0603'),
 ('visual_owner','fn main(){let _=ai_game_rendering::visual::render::RenderService::default();}','E0603'),
 ('raw_constructor','fn main(){let _=ai_game_rendering::Renderer::create_with_surface;}','E0624'),
 ('inspection_modules','use ai_game_rendering::inspection::modules::animation_gpu_batch; fn main(){}','E0433'),
 ('ordinary_service_data','fn main(){let mut service=ai_game_rendering::RenderingServer::default(); service.invalidate_draws(); let _:Option<ai_game_rendering::data::controller::Identity>=None; let _=ai_game_rendering::data::ui_texture::payload([16,16],8192,0).unwrap(); let _=ai_game_rendering::data::environment::TYPE;}',''),
]
policy=ROOT/'docs/development/contracts/N11-RENDERING-PUBLIC-API.json'
for name in json.loads(policy.read_bytes())['privateModules']:
 cases.append(('alias_'+name,'use ai_game_rendering::'+name+'; fn main(){}','E0603'))
inspection=json.loads(policy.read_bytes())['inspectionEntries']
for entry in inspection:
 if entry['kind']=='fn':
  cases.append((entry['compilerCase'],'fn main(){let _=ai_game_rendering::'+entry['owner']+'::'+entry['name']+';}','E0599'))
assert len({name for name,_,_ in cases})==len(cases),'Duplicate compiler control'
assert all(entry['compilerCase'] in {name for name,_,_ in cases} for entry in inspection),'Inspection entry lacks a compiler control'
results=[]
for name,code,error in cases:
 source=out/(name+'.rs');source.write_text(code+'\n',encoding='utf8')
 command=['rustc','--edition','2024','--emit=metadata','--crate-name','n11_'+name,'-L','dependency='+str(lib.parent),'--extern','ai_game_rendering='+str(lib),str(source),'--out-dir',str(out)]
 r=subprocess.run(command,cwd=ROOT,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,encoding='utf8');log=out/(name+'.log');log.write_text(r.stdout,encoding='utf8')
 passed=(r.returncode!=0 and 'error['+error+']' in r.stdout) if error else r.returncode==0
 results.append(dict(name=name,status='PASS' if passed else 'FAIL',expectedCompilerError=error or None,exit=r.returncode,command=command,sourceSha256=sha(source),logSha256=sha(log)))
unchanged=before==native_sources()
report=dict(status='PASS' if unchanged and all(r['status']=='PASS' for r in results) else 'FAIL',cases=results,inspectionEntries=inspection,sourcesUnchanged=unchanged,ordinaryFeatures=rows[0]['features'],librarySha256=sha(lib),buildBindingSha256=sha(build),policySha256=sha(policy),scriptSha256=sha(__file__),scope='All original 35 controls retained, plus every reviewed inspection method; the original inspection module control covers its export. No GPU or performance qualification.')
write_new(out/'sources.json',before);write_new(out/'result.json',report)
print(report['status'],len(results),'ordinary release compiler controls',out)
assert report['status']=='PASS'
