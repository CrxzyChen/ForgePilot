"""Supply the original world-test registry omitted by the older runtime clone."""
from pathlib import Path
import hashlib,json,shutil,subprocess,re,sys
root=Path.cwd();out=Path(sys.argv[1]).resolve();iso=out/'isolated-root'
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
method=json.loads((out/'method.json').read_text(encoding='utf-8'));hashes=method['hashes']
for p,h in {**hashes,**method['generatedHashes']}.items():assert sha(p)==h,p
fixture=root/'fixtures/authoring/tank-arena/capabilities/components.json'
destination=iso/fixture.relative_to(root);assert not destination.exists()
destination.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(fixture,destination)
assert sha(destination)==sha(fixture)
source=root/'scripts/engine-product/build-world-commit-phases.py'
supplement=dict(source=str(fixture),sha256=sha(fixture),copy=str(destination),
                reason='World unit tests compile an existing include_bytes registry not needed by the prior runtime-only clone. Restore the exact original fixture, keep failed compiler log and assertions.',
                builder=str(source),builderSha256=sha(source),resume=str(Path(__file__).resolve()),resumeSha256=sha(__file__))
(out/'fixture-supplement.json').write_text(json.dumps(supplement,indent=2),encoding='utf-8')
for p in [fixture,destination,Path(__file__),out/'fixture-supplement.json']:hashes[str(p.resolve())]=sha(p)
ordinary=root/'target/release/game-runtime.exe'
ordinary_hash=json.loads((root/'artifacts/engine-product/N08/native-tick-phases-build-hlqqqcqw/method.json').read_text(encoding='utf-8'))['ordinaryBinarySha256']
assert sha(ordinary)==ordinary_hash
code=source.read_text(encoding='utf-8').split('runs=[]\n',1)[1]
code=code.replace("f'cargo-{stage}.log'","f'cargo-resumed-{stage}.log'").replace("out/'runs.json'","out/'runs-resumed.json'")
runs=[]
exec(compile(code,str(source),'exec'))
