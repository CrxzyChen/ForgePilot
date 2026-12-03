"""Check provider handles and both generic consumers against ordinary release rlibs."""
import argparse, json, subprocess, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'layered'))
from sources import ROOT, native_sources, sha, write_new

p=argparse.ArgumentParser();p.add_argument('attempt');p.add_argument('--binding',required=True);a=p.parse_args()
build=ROOT/a.binding;binding=json.loads(build.read_bytes());before=native_sources()
assert binding['sources']==before and binding['buildProfile']=='release'
assert sha(build.parent/binding['executable'])==binding['sha256']
names={'ai_game_platform_api','ai_game_platform_drivers','ai_game_ui','ai_game_interaction','ai_game_presentation'}
libraries={}
for line in (build.parent/'build.log').read_text(encoding='utf8').splitlines():
    try:row=json.loads(line)
    except ValueError:continue
    if row.get('reason')=='compiler-artifact' and row['target']['name'] in names:
        assert 'inspection' not in row['features']
        libraries[row['target']['name']]=Path(next(p for p in row['filenames'] if p.endswith('.rlib')))
assert set(libraries)==names
out=ROOT/'artifacts/engine-product/N12'/('window-privacy-'+a.attempt);out.mkdir(exist_ok=False)
cases=[
 ('text_ticket_forge','fn main(){let _=ai_game_interaction::text::Ticket(1);}','E0603'),
 ('text_session_state','fn main(){let mut s=ai_game_interaction::text::Session::default();s.focused=true;}','E0616'),
 ('document_selection','fn main(){let mut d=ai_game_ui::edit::Document::default();d.selection=1..2;}','E0616'),
 ('document_text','fn main(){let d=ai_game_ui::edit::Document::default();let _=d.text;}','E0616'),
 ('candidate_rect','fn main(){let mut e=ai_game_presentation::views::text_entry::TextEntry::default();e.candidate=[0.;4];}','E0616'),
 ('display_registry','fn main(){let d=ai_game_platform_drivers::window::ports::Displays::default();let _=d.monitors;}','E0616'),
 ('clipboard_native_module','fn main(){let _=ai_game_platform_drivers::window::clipboard::native::read;}','E0603'),
 ('public_contract','fn main(){let _=ai_game_platform_api::input::INPUT_CONTRACT;let mut e=ai_game_presentation::views::text_entry::TextEntry::default();e.place([1.,2.,3.,4.]).unwrap();e.input.focus();e.text(1,ai_game_interaction::text::Event::KeyText("中文".into())).unwrap();assert_eq!(e.document.text(),"中文");}',''),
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
print(report['status'],len(results),'ordinary window compiler controls',out)
assert report['status']=='PASS'
