"""Check device, mapping and FFI privacy against ordinary release rlibs."""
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
out=ROOT/'artifacts/engine-product/N12'/('input-privacy-'+a.attempt);out.mkdir(exist_ok=False)
cases=[
 ('xinput_ffi','fn main(){let _=ai_game_platform_drivers::input::xinput::sample;}','E0603'),
 ('raw_slot','fn main(){let p=ai_game_platform_drivers::input::Gamepads::default();let _=p.slots;}','E0616'),
 ('fake_backend','fn main(){let p=ai_game_platform_drivers::input::Gamepads::default();let _=p.output;}','E0616'),
 ('mapping_revision','fn main(){let mut a=ai_game_interaction::actions::Actions::new(vec![],None);a.mapping_revision=7;}','E0616'),
 ('touch_identity','fn main(){let p=ai_game_platform_drivers::input::touch::Devices::default();let _=p.ids;}','E0616'),
 ('device_context','fn main(){let p=ai_game_interaction::devices::Devices::default();let _=p.values;}','E0616'),
 ('public_contract','fn main(){let _=ai_game_platform_api::input::devices::CONTRACT;let mut p=ai_game_platform_drivers::input::Gamepads::default();let _=p.devices();p.stop_all();let _=ai_game_interaction::devices::deadzone(0.1,false,0.15);}',''),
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
print(report['status'],len(results),'ordinary input compiler controls',out)
assert report['status']=='PASS'
