from pathlib import Path
import subprocess,sys,re
from sources import *
import argparse
p=argparse.ArgumentParser();p.add_argument('attempt');p.add_argument('--compiler-command',required=True);a=p.parse_args()
out=ROOT/('artifacts/engine-product/N11/text-device-probe-'+a.attempt);out.mkdir(exist_ok=False);current=native_sources();write_new(out/'sources.json',current)
compiler=(ROOT/a.compiler_command).read_text(encoding='utf-8-sig')
libs={name:Path(path) for name,path in re.findall(r'--extern (ai_game_text|ai_game_rendering|pollster|wgpu|serde_json)=([^ ]+)',compiler)}
assert len(libs)==5
(out/'player-compiler-command.txt').write_text(compiler,encoding='utf8')
cmd=['rustc','--edition=2024','-C','opt-level=3','-L','dependency='+str(ROOT/'target/debug/deps'),'scripts/engine-product/layered/text-device-probe.rs','-o',str(out/'probe.exe')]
for value in re.findall(r'-L (native=[^ ]+)',compiler):cmd+=['-L',value]
for name,path in libs.items():cmd+=['--extern',name+'='+str(path)]
write_new(out/'build-inputs.json',{'libraries':{str(p):sha(p) for p in libs.values()},'command':cmd,'probeSha256':sha(ROOT/'scripts/engine-product/layered/text-device-probe.rs')})
with (out/'build.log').open('x',encoding='utf8') as f:r=subprocess.run(cmd,cwd=ROOT,stdout=f,stderr=subprocess.STDOUT)
print('compile',r.returncode,flush=True)
if r.returncode:print((out/'build.log').read_text());sys.exit(r.returncode)
with (out/'run.log').open('x',encoding='utf8') as f:r=subprocess.run([str(out/'probe.exe'),str(out/'pixels')],cwd=ROOT,stdout=f,stderr=subprocess.STDOUT,timeout=180)
log=(out/'run.log').read_text(encoding='utf8');print(log)
write_new(out/'result.json',{'status':'PASS' if r.returncode==0 and log.count('PASS dpi=')==3 else 'FAIL','exit':r.returncode,'sourcesUnchanged':current==native_sources(),'executableSha256':sha(out/'probe.exe'),'pixels':{p.name:sha(p) for p in (out/'pixels').glob('*.png')},'log':log,'scope':'Actual new physical GPU devices, retained exact alpha Arc, 120 warm frames, source-bound current libraries. Offscreen scales are not physical monitor DPI qualification.'})
