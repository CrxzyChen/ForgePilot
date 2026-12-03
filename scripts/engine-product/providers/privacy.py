"""Check provider handles and both generic consumers against ordinary release rlibs."""
import argparse, json, subprocess, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'layered'))
from sources import ROOT, native_sources, sha, write_new

p=argparse.ArgumentParser();p.add_argument('attempt');p.add_argument('--binding',required=True);a=p.parse_args()
build=ROOT/a.binding;binding=json.loads(build.read_bytes());before=native_sources()
assert binding['sources']==before and binding['buildProfile']=='release'
assert sha(build.parent/binding['executable'])==binding['sha256']
names={'ai_game_platform_api','ai_game_platform_drivers','ai_game_resources','ai_game_storage','ai_game_application'}
libraries={}
for line in (build.parent/'build.log').read_text(encoding='utf8').splitlines():
    try:row=json.loads(line)
    except ValueError:continue
    if row.get('reason')=='compiler-artifact' and row['target']['name'] in names:
        assert 'inspection' not in row['features']
        libraries[row['target']['name']]=Path(next(p for p in row['filenames'] if p.endswith('.rlib')))
assert set(libraries)==names
out=ROOT/'artifacts/engine-product/N12'/('providers-privacy-'+a.attempt);out.mkdir(exist_ok=False)
prefix='use ai_game_platform_drivers::files::*; '
cases=[
 ('read_field',prefix+'fn f(r:NativeRead){let _=r.0;} fn main(){}','E0616'),
 ('write_field',prefix+'fn f(r:NativeWrite){let _=r.0;} fn main(){}','E0616'),
 ('lease_field',prefix+'fn f(r:NativeLease){let _=r._file;} fn main(){}','E0616'),
 ('read_raw_file',prefix+'fn f(r:NativeRead)->std::fs::File {r} fn main(){}','E0308'),
 ('lease_raw_file',prefix+'fn f(r:NativeLease)->std::fs::File {r} fn main(){}','E0308'),
 ('write_raw_file',prefix+'fn f(r:NativeWrite)->std::fs::File {r} fn main(){}','E0308'),
 ('same_resources',prefix+'''use ai_game_platform_api::files::Files;
 fn consume<F:Files>(path:&F::Path){let _=ai_game_resources::source::read::<F>(path,1024,||false);}
 fn main(){let _=consume::<NativePackageFiles>;let _=consume::<ai_game_platform_drivers::stream_files::StreamFiles>;}''',''),
 ('same_storage_application','''use ai_game_platform_drivers::stream_files::*;
 struct C; impl ai_game_storage::Context for C {type Root=StreamAddress;type OwnedRoot=StreamPath;type Files=StreamFiles;}
 fn consume(root:&StreamAddress){let _=ai_game_storage::container::execute::<C>(Some(root),"game",&[]);}
 fn application(_:Option<ai_game_application::execution::ExecutionOwner<C>>){}
 fn main(){application(None);let _=consume;}''',''),
 ('system_port','''use ai_game_platform_api::system::System;
 fn main(){let _=ai_game_platform_drivers::system::NativeSystem::executable();let _=ai_game_platform_drivers::system::NativeSystem::data_home();}''',''),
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
print(report['status'],len(results),'ordinary provider compiler controls',out)
assert report['status']=='PASS'
