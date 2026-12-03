"""Full normal Workbench controls using current native binaries; no UI implementation edits."""
from pathlib import Path
import argparse,json,os,platform,shutil,subprocess,sys
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'layered'))
from sources import ROOT,native_sources,host_sources,sha,write_new
p=argparse.ArgumentParser();p.add_argument('attempt');p.add_argument('--binding',required=True);p.add_argument('--electron',required=True);p.add_argument('--prepare-only',action='store_true');a=p.parse_args()
out=ROOT/'artifacts/engine-product/N13'/('network-workbench-'+a.attempt);out.mkdir()
native=native_sources();host=host_sources();binding=ROOT/a.binding;b=json.loads(binding.read_bytes());assert b['sources']==native;assert sha(binding.parent/b['executable'])==b['sha256']
suffix='.exe' if platform.system()=='Windows' else '';binaries={}
for name in ['ai-game-player','game-runtime','studio-launcher']:
    destination=ROOT/'target/debug'/(name+suffix)
    if platform.system()!='Windows':
        source=binding.parent/(name+suffix);assert source.is_file();destination.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(source,destination)
    assert destination.is_file();binaries[str(destination)]=sha(destination)
profile=json.loads(subprocess.check_output([str(ROOT/'target/debug'/('ai-game-player'+suffix)),'--engine-capabilities']))
release_profile=json.loads(subprocess.check_output([str(binding.parent/b['executable']),'--engine-capabilities']))
assert profile['build']['sourceSha256']==release_profile['build']['sourceSha256']
write_new(out/'binding.json',dict(native=native,host=host,binaries=binaries,profile='current debug' if platform.system()=='Windows' else 'bound release staged in ordinary development resolver',engineProfile=profile,binding=str(binding)))
subprocess.run(['node','--input-type=module','-e',"import {composeProject} from './studio/project/template-composer.ts';import {resolve} from 'node:path';composeProject({destination:process.argv[1],templateRoot:resolve('templates'),name:'N13 Ordinary Workbench',namespace:'n13-workbench',engineVersion:'0.1.1',preset:'empty-2d'})",str(out/'project')],check=True)
original=ROOT/'artifacts/engine-product/N12/desktop-platforms-workbench-journey.cjs';harness=out/'journey.cjs';shutil.copyfile(original,harness)
env=os.environ.copy();env.pop('ELECTRON_RUN_AS_NODE',None);env.pop('AI_GAME_NETWORK_SESSION',None);env['NODE_OPTIONS']=''
env.update(AIGAME_STUDIO_ROOT=str(ROOT),AIGAME_STUDIO_USER_DATA=str(out/'user'),AIGAME_STUDIO_OPEN_PROJECT=str(out/'project'),N12_WORKBENCH_ENTRY=str((ROOT/a.electron/'main/main.js').resolve()),N12_WORKBENCH_EVIDENCE=str(out))
executable=ROOT/('node_modules/electron/dist/electron.exe' if platform.system()=='Windows' else 'node_modules/electron/dist/Electron.app/Contents/MacOS/Electron' if platform.system()=='Darwin' else 'node_modules/electron/dist/electron')
write_new(out/'launch.json',dict(executable=str(executable),harness=str(harness),environment={k:v for k,v in env.items() if k.startswith(('AIGAME_STUDIO_','N12_WORKBENCH_'))},originalHarnessSha256=sha(original),harnessSha256=sha(harness)))
if not a.prepare_only:
    with (out/'execution.log').open('x',encoding='utf8') as log:r=subprocess.run([str(executable),str(harness)],env=env,stdout=log,stderr=subprocess.STDOUT,timeout=270)
    unchanged=native_sources()==native and host_sources()==host and all(sha(Path(p))==h for p,h in binaries.items())
    write_new(out/'terminal.json',dict(exit=r.returncode,sourcesUnchanged=unchanged));assert r.returncode==0 and unchanged
    assert json.loads((out/'result.json').read_bytes())['status']=='PASS'
    print('PASS full Workbench',platform.system())
