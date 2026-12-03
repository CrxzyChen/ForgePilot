"""Build the ordinary Studio and prepare the maintained 39-cycle actor, no run."""
import hashlib
import importlib.util
import json
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
ADAPTER = ROOT/'scripts/engine/run-r16-memory-lifecycle.py'
spec = importlib.util.spec_from_file_location('original_lifecycle', ADAPTER)
adapter = importlib.util.module_from_spec(spec); spec.loader.exec_module(adapter)
out = Path(tempfile.mkdtemp(prefix='studio-memory-candidate-', dir=ROOT/'artifacts/engine-product/N08'))
generated, manifest = out/'prepare.ts', out/'original-method.json'
source, edits = adapter.specialize(adapter.ORIGINAL.read_text(encoding='utf8'), manifest, generated)
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
assert source.count('await runEngineGate(') == 1
# Run the original fixture/probe preparation and the original isolated build.
# No gate or workload is represented as passing by this preparation command.
source = source[:source.index('await runEngineGate(')] + '''
const built = await processRun(process.execPath, ['scripts/build-electron.mjs'],
  {...process.env,AIGAME_STUDIO_BUILD_OUTPUT:buildRoot}, 'build', 300000);
assert.equal(built.exit, 0, built.stderr);
const candidatePath = join(out, 'candidate.json');
writeFileSync(candidatePath, JSON.stringify({identity:'engine-studio-memory-candidate/1',
  status:'PREPARED_NOT_RUN',appRoot,root,entry,electron,node:process.execPath,
  sources:Object.fromEntries([...inputs,process.argv[1]!].map(p=>[resolve(p),hashFile(p)])),
  binaries:Object.fromEntries(allFiles(buildRoot).map(p=>[p,hashFile(p)])),
  fixture:Object.fromEntries(allFiles(root).filter(p=>!p.includes('.aigame')).map(p=>[p,hashFile(p)])),
  qualification:'NOT_RUN',installed:false,activeClientReplaced:false},null,2));
console.log(JSON.stringify({candidate:candidatePath}));
'''
generated.write_text(source, encoding='utf8')
manifest.write_text(json.dumps(dict(identity=adapter.IDENTITY, contractSha256=sha(adapter.CONTRACT),
    warmupCycles=9, measuredCycles=30, qualification='NOT_RUN', generatedSha256=sha(generated),
    originalSha256=sha(adapter.ORIGINAL), patches=edits, preparationOnly=True,
    hashes={str(p):sha(p) for p in [Path(__file__).resolve(),ADAPTER,adapter.ORIGINAL,adapter.CONTRACT,adapter.EVALUATOR,
        ROOT/'docs/development/contracts/N08-STUDIO-RENDERER-CAPACITY.md']}), indent=2), encoding='utf8')
print(json.dumps(dict(method=str(manifest), workloadStarted=False)), flush=True)
sys.exit(subprocess.run(['node', str(generated), '1', str(Path(sys.argv[1]).resolve())], cwd=ROOT).returncode)
