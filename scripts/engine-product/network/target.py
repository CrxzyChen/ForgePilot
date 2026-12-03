"""Native target build and real ordinary Player/Studio networking; no cross-build."""
from pathlib import Path
import argparse,json,platform,shutil,subprocess,sys
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'layered'))
from sources import ROOT,native_sources,host_sources,sha,write_new
p=argparse.ArgumentParser();p.add_argument('attempt');p.add_argument('--build-only',action='store_true');a=p.parse_args()
assert a.attempt and all(c.islower() or c.isdigit() or c=='-' for c in a.attempt)
out=ROOT/'artifacts/engine-product/N13'/('network-target-'+a.attempt);out.mkdir(parents=True,exist_ok=False)
native=native_sources();host=host_sources();runs=[];status='FAIL'
def run(name,cmd):
    with (out/(name+'.log')).open('x',encoding='utf8') as log:r=subprocess.run(cmd,cwd=ROOT,stdout=log,stderr=subprocess.STDOUT)
    runs.append(dict(name=name,command=cmd,exit=r.returncode,sha256=sha(out/(name+'.log'))));assert r.returncode==0,(name,r.returncode)
try:
    run('build',['cargo','build','--release','--locked','--offline','-p','ai-game-player','-p','ai-game-runtime','-p','studio-launcher','--bin','ai-game-player','--bin','game-runtime','--bin','studio-launcher','--message-format=json'])
    assert native_sources()==native and host_sources()==host
    rows=[]
    for line in (out/'build.log').read_text(encoding='utf8').splitlines():
        try:r=json.loads(line)
        except ValueError:continue
        if r.get('reason')=='compiler-artifact' and r.get('executable'):rows.append(r)
    binaries={}
    for name in ['ai-game-player','game-runtime','studio-launcher']:
        products=[r for r in rows if r['target']['name']==name and not r['profile']['test']];assert len(products)==1
        path=Path(products[0]['executable']);target=out/path.name;shutil.copy2(path,target);binaries[name]=dict(path=str(target),sha256=sha(target))
    binding=dict(version='n11-build/1',executable=Path(binaries['ai-game-player']['path']).name,sha256=binaries['ai-game-player']['sha256'],buildProfile='release',sources=native,terminal=dict(exit=0,sourcesUnchanged=True,mismatches=[]))
    write_new(out/'binding.json',binding)
    if not a.build_only:
        run('network',['node','scripts/engine-product/network/ordinary.mjs',str(out/'binding.json'),a.attempt])
        run('headless',['node','scripts/engine-product/desktop-platforms/headless.mjs',binaries['game-runtime']['path'],'n13-'+a.attempt])
        status='PASS_CURRENT_TARGET_FUNCTIONAL'
    else:status='BUILT_NOT_RUN'
finally:
    write_new(out/'result.json',dict(status=status,os=platform.system(),arch=platform.machine(),native=native,host=host,runs=runs,sourcesUnchanged=native_sources()==native and host_sources()==host,performance='NOT_QUALIFIED',devices='NOT_QUALIFIED'))
