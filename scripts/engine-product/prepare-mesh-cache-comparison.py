"""Preserve the last validated ordinary binary and bind the candidate build."""
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

root=Path(__file__).resolve().parents[2]
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8'))
write=lambda p,v:Path(p).write_text(json.dumps(v,indent=2),encoding='utf-8')
if sys.argv[1]=='prepare':
    base=Path(tempfile.mkdtemp(prefix='native-mesh-cache-comparison-',dir=root/'artifacts/engine-product/N08'))
    prior=root/'artifacts/engine-product/N08/native-preview-integration-uHNSkC'; receipt=read(prior/'result.json')
    before=base/'before';before.mkdir();binary=before/'ai-game-player.exe'
    original=root/'target/release/ai-game-player.exe';assert sha(original)==receipt['hashes'][str(original)]
    shutil.copyfile(original,binary)
    hashes={}
    for path,expected in receipt['hashes'].items():
        snapshot=prior/'sources'/Path(path).relative_to(root)
        assert sha(snapshot)==expected,path
        hashes[str(snapshot)]=expected
    write(before/'build-binding.json',dict(executable=str(binary),executableSha256=sha(binary),sourceHashes=hashes,protectedHashes={str(prior/'result.json'):sha(prior/'result.json')}))
    package=root/'artifacts/engine-product/N08/player-commit-endpoint-B7HBsa/fixture/mixed/engine-profile.player.json'
    write(before/'baseline.json',dict(package=dict(path=str(package),sha256=sha(package))))
    print(json.dumps(dict(base=str(base),before=str(before))))
elif sys.argv[1]=='build':
    base=Path(sys.argv[2]).resolve();assert base.is_relative_to(root/'artifacts/engine-product/N08')
    after=base/'after';after.mkdir()
    paths=[root/p for p in subprocess.check_output(['rg','--files','crates','third-party'],cwd=root,text=True,encoding='utf-8').splitlines() if Path(p).suffix in {'.rs','.wgsl','.toml','.lock'}]
    paths += [root/'Cargo.toml',root/'Cargo.lock',Path(__file__).resolve(),root/'docs/development/contracts/N08-PARSED-MESH-REUSE.json',root/'docs/development/contracts/N08-IMMUTABLE-MESH-REUSE.json',root/'docs/development/contracts/N08-NATIVE-PRESENTATION-COALESCING.json']
    hashes={str(p):sha(p) for p in paths}
    command=['cargo','build','--locked','--release','-p','ai-game-player','--bin','ai-game-player']
    write(after/'build-start.json',dict(command=command,hashes=hashes))
    with (after/'build.log').open('xb') as log:
        result=subprocess.run(command,cwd=root,stdout=log,stderr=subprocess.STDOUT,creationflags=subprocess.CREATE_NO_WINDOW)
    assert result.returncode==0,'BUILD_FAILED'
    for path,expected in hashes.items():assert sha(path)==expected,path
    binary=after/'ai-game-player.exe';shutil.copyfile(root/'target/release/ai-game-player.exe',binary)
    write(after/'build-binding.json',dict(executable=str(binary),executableSha256=sha(binary),sourceHashes=hashes,protectedHashes={}))
    shutil.copyfile(base/'before/baseline.json',after/'baseline.json')
    print(json.dumps(dict(status='BUILT_NOT_RUN',after=str(after))))
else:raise ValueError('prepare or build required')
