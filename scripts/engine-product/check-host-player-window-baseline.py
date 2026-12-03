"""Reuse original window-cost assertions under the active plan and current build."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
base = ROOT/'scripts/engine/check-r16-player-window-performance.ts'
contract = ROOT/'docs/development/contracts/N08-HOST-PERFORMANCE-BASELINE.json'
build_path = Path(sys.argv[1]).resolve()
build = json.loads(build_path.read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
assert build['identity'] == 'engine-current-player-functional-build/1'
assert build['status'] == 'PASS' and build['changedInputs'] == []
for p, h in {**build['hashes'], **build['binaries']}.items():
    assert sha(ROOT/p) == h, p
assert sha(build['log']) == build['logHash']
out = Path(tempfile.mkdtemp(prefix='host-player-baseline-method-', dir=ROOT/'artifacts/engine-product/N08'))
adapter = out/'build.json'
adapter.write_text(json.dumps(dict(identity='host-player-build-adapter/1', status='PASS', changedInputs=[], hashes=build['hashes'], artifactHashes={**build['binaries'], str(build_path):sha(build_path), build['log']:build['logHash']}), indent=2), encoding='utf8')
source = original = base.read_text(encoding='utf8')
edits = []


def change(before, after):
    global source
    assert source.count(before) == 1, before
    source = source.replace(before, after)
    edits.append(dict(before=before, after=after))


for module in ['./audio2-public-fixture.ts', '../../studio/workspace/player-build-service.ts', './window-process-observation.ts', '../r10/native-runtime-sources.ts', './reference-machine.ts', './evidence.ts', '../../docs/design/R16-MEASUREMENT-CONTRACT.json']:
    change("from '"+module+"'", 'from '+json.dumps((base.parent/module).resolve().as_uri()))
change("const base = 'artifacts/engine-functional/r16-player-window-performance';", "const base = 'artifacts/engine-product/N08/host-player-window-baseline';")
change("await runEngineGate('R16', 'r16-game-ui-audio/1', 'player-window-performance',", "await runEngineGate('N08', 'engine-product-development/1', 'host-player-window-baseline',")
change('entryPoints: [process.argv[1]!]', 'entryPoints: ['+json.dumps(str(base))+']')
bound = [Path(__file__).resolve(), base, contract, out/'method.json', build_path]
change('[process.argv[1]!, buildPath,', '['+','.join(json.dumps(str(p)) for p in bound)+',process.argv[1]!, buildPath,')
reverse = source
for edit in reversed(edits):
    assert reverse.count(edit['after']) == 1
    reverse = reverse.replace(edit['after'], edit['before'])
assert reverse == original
entry = out/'driver.mts'
entry.write_text(source, encoding='utf8')
(out/'method.json').write_text(json.dumps(dict(identity='host-player-window-baseline-specialization/1', original=str(base), originalSha256=sha(base), generatedSha256=sha(entry), build=str(build_path), buildAdapter=str(adapter), edits=edits, assertions='All original assertion expressions unchanged; only import/output/identity/input bindings adapted.', qualification='NOT_RUN'), indent=2), encoding='utf8')
run = subprocess.Popen(['node', str(entry), str(adapter)], cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding='utf8', creationflags=subprocess.CREATE_NO_WINDOW)
with (out/'output.txt').open('w', encoding='utf8') as log:
    for line in run.stdout:
        log.write(line)
        log.flush()
        print(line, end='', flush=True)
code = run.wait()
(out/'process.json').write_text(json.dumps(dict(exit=code, qualification='NOT_RUN')), encoding='utf8')
sys.exit(code)
