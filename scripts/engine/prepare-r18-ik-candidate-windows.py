"""Copy the verified post-port app and install only the private current pair."""
import hashlib
import json
from pathlib import Path
import shutil
import sys
import tempfile

ROOT=Path(__file__).resolve().parents[2]
def read(p):return json.loads(Path(p).read_text(encoding='utf-8-sig'))
def sha(p):return hashlib.sha256(Path(p).read_bytes()).hexdigest()
def write(p,v):
    with p.open('x',encoding='utf8')as f:json.dump(v,f,ensure_ascii=False,indent=2)
def replace(s,a,b):
    assert s.count(a)==1,a
    return s.replace(a,b)

build_path=Path(sys.argv[1]).resolve();build=read(build_path)
assert build['status']=='PASS_CURRENT_PRIVATE_RELEASE_BUILD_ONLY'
for p,h in {**build['sourceHashes'],**build['protectedHashes']}.items():assert sha(p)==h,p
prior=ROOT/'artifacts/engine-functional/r18-post-port-studio-phases/prepared-Wp8pyx'
prepared=read(prior/'prepared.json');profile=read(prior/'profile.json')
for p,h in prepared['bindings'].items():assert sha(p)==h,p
assert read(prior/'renderer-review.json')['recoveries']==5
desktop=read(profile['preparedDelivery']['path']);original=Path(desktop['applicationRoot'])
base=ROOT/'artifacts/engine-functional/r18-ik-candidate-windows';base.mkdir(exist_ok=True)
out=Path(tempfile.mkdtemp(prefix='prepared-',dir=base));app=out/'app'
for p,h in desktop['hashes'].items():
    source=Path(p);assert sha(source)==h,p
    target=app/source.relative_to(original)
    assert target.resolve().is_relative_to(app.resolve())
    target.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(source,target)
replacements=[]
for binary in build['executables']:
    assert sha(binary['path'])==binary['sha256']
    target=app/'target/debug'/(binary['name']+'.exe')
    previous=sha(target);shutil.copyfile(binary['path'],target)
    assert sha(target)==binary['sha256']
    replacements.append(dict(target=str(target),beforeSha256=previous,afterSha256=sha(target),releaseBinding=binary))
assert {r['releaseBinding']['name']for r in replacements}=={'game-runtime','ai-game-player'}
desktop.update(applicationRoot=str(app),nativeRuntime=next(b for b in build['executables']if b['name']=='game-runtime'),hashes={str(p):sha(p)for p in app.rglob('*')if p.is_file()},scope='Unchanged verified post-port Studio bundles with current isolated Release runtime/Player. Existing absolute worker bundle references remain bound to the identical prior private worker files. Other native helpers remain historical development builds; not full Release or numerical qualification.')
write(out/'delivery.json',desktop)
policy=ROOT/'docs/testing/R18-IK-CANDIDATE-INTEGRATION-v1.json'
bindings={**prepared['bindings'],**build['sourceHashes'],**desktop['hashes']}
for p in [Path(__file__).resolve(),build_path,prior/'prepared.json',prior/'renderer-review.json',policy,out/'delivery.json']:bindings[str(p)]=sha(p)
manifest={}
for preset in ['2d','3d','mixed']:
    folder=out/preset;folder.mkdir()
    config={**profile,'identity':'r18-ik-candidate-window/1','preparedDelivery':dict(path=str(out/'delivery.json'),sha256=sha(out/'delivery.json')),'candidateIntegration':dict(path=str(policy),sha256=sha(policy))}
    write(folder/'profile.json',config)
    wrapper=(prior/'main.mjs').read_text(encoding='utf8')
    wrapper=replace(wrapper,json.dumps(str(prior/'phases.json')),json.dumps(str(folder/'phases.json')))
    wrapper=replace(wrapper,(original/'dist/electron/r18-phases-prepared-Wp8pyx/main.js').as_uri(),(app/'dist/electron/r18-phases-prepared-Wp8pyx/main.js').as_uri())
    (folder/'main.mjs').write_text(wrapper,encoding='utf8')
    actor=(prior/'actor.mjs').read_text(encoding='utf8')
    edits=[("'r18-post-port-studio-phase-diagnostic/1'","'r18-ik-candidate-window/1'"),("resolve('artifacts/engine-functional/r18-post-port-studio-phases')","resolve('artifacts/engine-functional/r18-ik-candidate-windows')"),(json.dumps(str(prior/'main.mjs')),json.dumps(str(folder/'main.mjs'))),("preflight?['mixed']:selectedPreset?","preflight?[selectedPreset??'mixed']:selectedPreset?")]
    for a,b in edits:actor=replace(actor,a,b)
    (folder/'actor.mjs').write_text(actor,encoding='utf8')
    write(folder/'actor-edits.json',dict(parent=str(prior/'actor.mjs'),sha256=sha(prior/'actor.mjs'),edits=edits,originalAssertionsPreserved=True))
    for name in ['edits.json','worker-edits.json','ui-edits.json','renderer-edits.json']:shutil.copyfile(prior/name,folder/name)
    local={**bindings,**{str(p):sha(p)for p in folder.iterdir()if p.is_file()}}
    record={**prepared,'identity':'r18-ik-candidate-window/1','actor':str(folder/'actor.mjs'),'profile':str(folder/'profile.json'),'phaseOutput':str(folder/'phases.json'),'bindings':local,'currentNativeReplacements':replacements,'currentNativeBuild':dict(path=str(build_path),sha256=sha(build_path)),'scope':desktop['scope'],'originalCases':read(policy)['originalCases'],'formalAdmission':False,'qualification':'NOT_RUN'}
    write(folder/'prepared.json',record)
    manifest[preset]=dict(prepared=str(folder/'prepared.json'),actor=record['actor'],profile=record['profile'])
for p,h in bindings.items():assert sha(p)==h,p
write(out/'manifest.json',manifest)
print(json.dumps(dict(out=str(out),manifest=str(out/'manifest.json'),presets=manifest)),flush=True)
