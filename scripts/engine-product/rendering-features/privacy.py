"""Check rendering feature policy privacy against ordinary release rlibs."""
import argparse, json, subprocess, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'layered'))
from sources import ROOT, native_sources, sha, write_new

p=argparse.ArgumentParser();p.add_argument('attempt');p.add_argument('--binding',required=True);a=p.parse_args()
build=ROOT/a.binding;binding=json.loads(build.read_bytes());before=native_sources()
assert binding['sources']==before and binding['buildProfile']=='release'
assert sha(build.parent/binding['executable'])==binding['sha256']
names={'ai_game_rendering'}
libraries={}
for line in (build.parent/'build.log').read_text(encoding='utf8').splitlines():
    try:row=json.loads(line)
    except ValueError:continue
    if row.get('reason')=='compiler-artifact' and row['target']['name'] in names:
        assert 'inspection' not in row['features']
        libraries[row['target']['name']]=Path(next(p for p in row['filenames'] if p.endswith('.rlib')))
assert set(libraries)==names
out=ROOT/'artifacts/engine-product/N12'/('rendering-tiers-privacy-'+a.attempt);out.mkdir(exist_ok=False)
cases=[
 ('request_owner','fn main(){let s=ai_game_rendering::RenderingServer::default();let _=s.features;}','E0616'),
 ('actual_owner','fn f(r:&ai_game_rendering::Renderer){let _=&r.feature_selection;}fn main(){}','E0616'),
 ('terminal_error','fn f(r:&ai_game_rendering::Renderer){let _=&r.feature_error;}fn main(){}','E0616'),
 ('selected_constructor','fn main(){let _=ai_game_rendering::Renderer::create_selected;}','E0624'),
 ('offscreen_owner','fn f(s:&ai_game_rendering::OffscreenScene){let _=&s.renderer;}fn main(){}','E0616'),
 ('public_selection','fn main(){let mut s=ai_game_rendering::RenderingServer::default();s.select_features(None).unwrap();let _=s.feature_selection();let _=ai_game_rendering::OffscreenScene::from_snapshot_selected;let _=ai_game_rendering::OffscreenScene::feature_selection;let _=ai_game_rendering::diagnostics::snapshot::render_snapshot_with_features;}',''),
]
results=[]
for name,code,error in cases:
    source=out/(name+'.rs');source.write_text(code+'\n',encoding='utf8')
    command=['rustc','--edition','2024','--emit=metadata','--crate-name','n12_'+name,'-L','dependency='+str(next(iter(libraries.values())).parent)]
    for library,path in libraries.items():command+=['--extern',library+'='+str(path)]
    command += [str(source),'--out-dir',str(out)]
    r=subprocess.run(command,cwd=ROOT,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,encoding='utf8')
    log=out/(name+'.log');log.write_text(r.stdout,encoding='utf8')
    passed=(r.returncode!=0 and 'error['+error+']' in r.stdout) if error else r.returncode==0
    results.append(dict(name=name,status='PASS' if passed else 'FAIL',expectedCompilerError=error or None,exit=r.returncode,command=command,sourceSha256=sha(source),logSha256=sha(log)))
unchanged=before==native_sources()
report=dict(status='PASS' if unchanged and all(r['status']=='PASS' for r in results) else 'FAIL',cases=results,sourcesUnchanged=unchanged,ordinaryFeatures='NO_INSPECTION',libraryHashes={n:sha(p) for n,p in libraries.items()},buildBindingSha256=sha(build),scriptSha256=sha(__file__))
write_new(out/'sources.json',before);write_new(out/'result.json',report)
print(report['status'],len(results),'ordinary rendering feature compiler controls',out)
assert report['status']=='PASS'
