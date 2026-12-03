"""Run on the actual desktop target, with its window server and audio endpoint.
No cross-build, OS installation, CI dispatch or qualification is inferred.
Usage: python3 scripts/engine-product/desktop-platforms/target.py <unique-attempt>
Requires the pinned Rust toolchain/native dependencies, Node24 and npm ci first.
"""
from pathlib import Path
import argparse,json,platform,shutil,subprocess,sys
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'layered'))
from sources import ROOT,native_sources,host_sources,sha,write_new
p=argparse.ArgumentParser();p.add_argument('attempt');a=p.parse_args()
assert a.attempt and all(c.islower() or c.isdigit() or c=='-' for c in a.attempt)
out=ROOT/'artifacts/engine-product/N12'/('desktop-platforms-target-'+a.attempt);out.mkdir(parents=True,exist_ok=False)
native=native_sources();host=host_sources();runs=[];status='FAIL'
def run(name,cmd):
    with (out/(name+'.log')).open('x',encoding='utf8') as log:r=subprocess.run(cmd,cwd=ROOT,stdout=log,stderr=subprocess.STDOUT)
    runs.append(dict(name=name,command=cmd,exit=r.returncode,logSha256=sha(out/(name+'.log'))))
    assert r.returncode==0,(name,r.returncode)
try:
    run('build',['cargo','build','--release','--locked','-p','ai-game-player','-p','ai-game-runtime','-p','studio-launcher','--bin','ai-game-player','--bin','game-runtime','--bin','studio-launcher','--message-format=json'])
    assert native_sources()==native and host_sources()==host
    products=[]
    for line in (out/'build.log').read_text(encoding='utf8').splitlines():
        try:r=json.loads(line)
        except ValueError:continue
        if r.get('reason')=='compiler-artifact' and r.get('executable'):products.append(r)
    selected={}
    for name in ['ai-game-player','game-runtime','studio-launcher']:
        rows=[r for r in products if r['target']['name']==name and not r['profile']['test']];assert len(rows)==1
        source=Path(rows[0]['executable']);target=out/(name+source.suffix if platform.system()=='Windows' else name)
        shutil.copy2(source,target);selected[name]=target
    binary=selected['ai-game-player']
    probe=subprocess.run([str(binary),'--native-target-profile'],capture_output=True,text=True,check=True)
    facts=json.loads(probe.stdout);assert facts['os']=={'Windows':'windows','Linux':'linux','Darwin':'macos'}[platform.system()]
    write_new(out/'profile.json',facts)
    binding=dict(version='n11-build/1',executable=binary.name,sha256=sha(binary),buildProfile='release',sources=native,terminal=dict(exit=0,sourcesUnchanged=True,mismatches=[]))
    write_new(out/'binding.json',binding)
    run('source',['node','scripts/engine-product/desktop-platforms/source.mjs','target-'+a.attempt])
    run('templates',['node','scripts/engine-product/desktop-platforms/templates.mjs','target-'+a.attempt])
    run('headless',['node','scripts/engine-product/desktop-platforms/headless.mjs',str(selected['game-runtime']),'target-'+a.attempt])
    for suite in ['atlas','audio','rendering-features']:
        run(suite,['node','scripts/engine-product/'+suite+'/ordinary.mjs',str(out/'binding.json'),'target-'+a.attempt])
    run('export',['node','scripts/engine-product/desktop-platforms/export.mjs',str(out/'binding.json'),'target-'+a.attempt])
    assert native_sources()==native and host_sources()==host
    status='PASS_CURRENT_TARGET_SCENARIOS'
finally:
    write_new(out/'result.json',dict(status=status,os=platform.system(),arch=platform.machine(),runs=runs,native=native,host=host,sourcesUnchanged=native_sources()==native and host_sources()==host,scope='Current target scenarios only. Cross-target checkpoint comparison, interactive physical input and installation/signing are separate evidence; A1/A2 are not inferred from this status.',performance='NOT_QUALIFIED',deviceMatrix='NOT_QUALIFIED'))
