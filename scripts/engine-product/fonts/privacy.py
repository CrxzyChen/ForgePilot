"""Ordinary release visibility checks for immutable font/byte and CPU glyph owners."""
import argparse,json,subprocess,sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'layered'))
from sources import ROOT,native_sources,sha,write_new
p=argparse.ArgumentParser();p.add_argument('attempt');p.add_argument('--binding',required=True);a=p.parse_args()
build=ROOT/a.binding;binding=json.loads(build.read_bytes());before=native_sources()
assert binding['sources']==before and binding['buildProfile']=='release'
libraries={}
for line in (build.parent/'build.log').read_text(encoding='utf8').splitlines():
    try:r=json.loads(line)
    except ValueError:continue
    if r.get('reason')=='compiler-artifact' and r['target']['name'] in ['ai_game_text','ai_game_resources']:
        assert 'inspection' not in r['features'];libraries[r['target']['name']]=Path(next(n for n in r['filenames'] if n.endswith('.rlib')))
assert len(libraries)==2
out=ROOT/'artifacts/engine-product/N12'/('fonts-privacy-'+a.attempt);out.mkdir(exist_ok=False)
cases=[
 ('font_bytes','fn f(v:&ai_game_text::project::Fonts){let _=&v.faces;} fn main(){}','E0616'),
 ('font_order','fn f(v:&mut ai_game_text::project::Fonts){v.order.clear();} fn main(){}','E0616'),
 ('font_face','fn f(v:&ai_game_text::project::Fonts){let _=v.face("bad");} fn main(){}','E0624'),
 ('glyph_cache','fn f(v:&mut ai_game_text::TextServer){v.entries.clear();} fn main(){}','E0616'),
 ('byte_lease','fn f(v:&ai_game_resources::bytes::Lease){let _=&v.bytes;} fn main(){}','E0616'),
 ('public_owner','fn f(v:std::sync::Arc<ai_game_text::project::Fonts>){let mut server=ai_game_text::TextServer::with_fonts(v,false);let _=server.residency();let _=server.close();} fn main(){}',''),
]
rows=[]
for name,code,error in cases:
    source=out/(name+'.rs');source.write_text(code,encoding='utf8')
    cmd=['rustc','--edition','2024','--emit=metadata','--crate-name','n12_fonts_'+name,'-L','dependency='+str(libraries['ai_game_text'].parent)]
    for name_,lib in libraries.items():cmd.extend(['--extern',name_+'='+str(lib)])
    cmd.extend([str(source),'--out-dir',str(out)])
    r=subprocess.run(cmd,cwd=ROOT,capture_output=True,text=True,encoding='utf8');(out/(name+'.log')).write_text(r.stdout+r.stderr,encoding='utf8')
    passed=(r.returncode!=0 and ('error['+error+']') in r.stderr) if error else r.returncode==0
    rows.append(dict(name=name,status='PASS' if passed else 'FAIL',exit=r.returncode,expected=error))
report=dict(status='PASS' if all(r['status']=='PASS' for r in rows) and before==native_sources() else 'FAIL',cases=rows,sourcesUnchanged=before==native_sources(),buildBindingSha256=sha(build),inputs={str(lib.relative_to(ROOT)):sha(lib) for lib in libraries.values()})
write_new(out/'result.json',report);assert report['status']=='PASS';print('PASS',len(rows),'font ownership compiler cases')
