"""N12-11: original tests/ignores, provider provenance and final evidence binding."""
from pathlib import Path
import argparse, hashlib, json, sys, zipfile
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'layered'))
from sources import ROOT, native_sources, host_sources, sha, write_new

p=argparse.ArgumentParser();p.add_argument('attempt');p.add_argument('--profile');a=p.parse_args()
base=ROOT/'artifacts/engine-product/N12/desktop-platforms-before-01'
out=base.parent/('desktop-platforms-audit-'+a.attempt);out.mkdir(exist_ok=False)
before=json.loads((base/'native.json').read_bytes());after=native_sources();host=host_sources()
retired={'crates/platform/drivers/src/audio/wasapi.rs':'crates/platform/drivers/src/audio/endpoint.rs'}
assert set(before)-set(after)==set(retired), 'Only the replaced endpoint owner may be removed'
parser=ROOT/'scripts/r10/architecture-rust-assertions.py';scope={'__file__':str(parser)}
exec(parser.read_text(encoding='utf8').split('before={};after={};results=[];failures=[]')[0],scope)
rows=[];typescript=[]
with zipfile.ZipFile(base/'source.zip') as z:
    for path in before:
        if not path.endswith('.rs'):continue
        old=z.read(path).decode('utf8').replace('\r\n','\n');new=(ROOT/retired.get(path,path)).read_text(encoding='utf8')
        current=scope['functions'](path,new)
        for name,body in scope['functions'](path,old).items():
            assert name in current,name
            original=scope['assertions'](body)
            assert original==scope['assertions'](current[name]),name
            rows.append({'id':name,'assertions':len(original)})
        assert old.count('#[ignore')==new.count('#[ignore'),path
    for path in json.loads((base/'host.json').read_bytes()):
        if path.endswith('.test.ts'):
            assert z.read(path)==(ROOT/path).read_bytes(),path
            typescript.append(path)
provenance=None
if a.profile:
    files=set()
    for name in ['crates','schemas','studio/compiler','studio/contracts','sdk','third-party/rapier2d','third-party/rapier3d','third-party/parry3d','third-party/recastnavigation-rs','third-party/wgpu-hal','third-party/cpal']:
        for path in (ROOT/name).rglob('*'):
            if path.is_file() and not set(path.relative_to(ROOT).parts)&{'target','node_modules','.git'} and path.suffix in {'.rs','.wgsl','.toml','.json','.ts','.c','.cpp','.h','.hpp','.lock'}:
                files.add(path)
    files.update(ROOT/name for name in ['Cargo.toml','Cargo.lock','rust-toolchain.toml','.cargo/config.toml'])
    digest=hashlib.sha256()
    # Rust Path::Ord compares normalized path components lexicographically.
    for path in sorted(files,key=lambda p:p.parts):
        name=path.relative_to(ROOT).as_posix().encode();data=path.read_bytes()
        digest.update(len(name).to_bytes(8,'little'));digest.update(name)
        digest.update(len(data).to_bytes(8,'little'));digest.update(data)
    profile=json.loads((ROOT/a.profile).read_bytes())
    assert profile['build']['sourceSha256']==digest.hexdigest(),(profile['build']['sourceSha256'],digest.hexdigest())
    provenance={'profile':a.profile,'sourceSha256':digest.hexdigest(),'files':len(files)}
report=dict(status='PASS',testDeclarations=len(rows),assertions=sum(r['assertions'] for r in rows),originalRustTests=rows,unchangedOriginalTsTests=typescript,provenance=provenance,changedNative=[p for p in before if before[p]!=after.get(p)],addedNative=sorted(set(after)-set(before)),native=after,host=host,inputs={str(parser.relative_to(ROOT)):sha(parser),str(Path(__file__).resolve().relative_to(ROOT)):sha(__file__),str((base/'source.zip').relative_to(ROOT)):sha(base/'source.zip')})
write_new(out/'result.json',report)
print('PASS',len(rows),'original Rust tests',report['assertions'],'assertions',len(typescript),'unchanged TS tests',provenance)
