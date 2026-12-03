"""Verify privacy against the exact ordinary release library, without test features."""
import json,subprocess
from pathlib import Path
from sources import ROOT,native_sources,sha,write_new
build=ROOT/'artifacts/engine-product/N11/build-ordinary-rendering-owner-02';binding=json.loads((build/'binding.json').read_bytes());assert binding['sources']==native_sources()
rows=[]
for line in (build/'build.log').read_text(encoding='utf8').splitlines():
 try:r=json.loads(line)
 except ValueError:continue
 if r.get('reason')=='compiler-artifact' and r['target']['name']=='ai_game_rendering':rows.append(r)
assert len(rows)==1 and 'inspection' not in rows[0]['features'];lib=Path(next(n for n in rows[0]['filenames'] if n.endswith('.rlib')))
out=ROOT/'artifacts/engine-product/N11/rendering-owner-privacy-02';out.mkdir(exist_ok=False)
cases=[
 ('server_owner','fn main(){ let s=ai_game_rendering::RenderingServer::default(); let _=s.renderer; }','E0616'),
 ('renderer_scene','fn observe(r:&ai_game_rendering::Renderer){ let _=&r.scene; } fn main(){}','E0616'),
 ('gpu_module','use ai_game_rendering::gpu_wgpu; fn main(){}','E0603'),
 ('test_inspection','fn main(){ let s=ai_game_rendering::RenderingServer::default(); let _=s.inspect_renderer(); }','E0599'),
]
results=[]
for name,code,error in cases:
 source=out/(name+'.rs');source.write_text(code,encoding='utf8')
 command=['rustc','--edition','2024','--emit=metadata','--crate-name','n11_'+name,'-L','dependency='+str(lib.parent),'--extern','ai_game_rendering='+str(lib),str(source),'--out-dir',str(out)]
 r=subprocess.run(command,cwd=ROOT,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,encoding='utf8');(out/(name+'.log')).write_text(r.stdout,encoding='utf8')
 results.append({'name':name,'status':'PASS' if r.returncode!=0 and 'error['+error+']' in r.stdout else 'FAIL','expectedCompilerError':error,'exit':r.returncode,'command':command,'logSha256':sha(out/(name+'.log'))})
result={'status':'PASS' if all(r['status']=='PASS' for r in results) else 'FAIL','cases':results,'ordinaryFeatures':rows[0]['features'],'librarySha256':sha(lib),'buildBindingSha256':sha(build/'binding.json'),'sourcesUnchanged':binding['sources']==native_sources()};write_new(out/'result.json',result);print(result['status'],len(results),'ordinary compilation negative controls');assert result['status']=='PASS' and result['sourcesUnchanged']
