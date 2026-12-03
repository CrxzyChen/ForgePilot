"""Retain original ordinary Player cases with current Release binary admission."""
import hashlib
import json
import tempfile
import argparse
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
def read(p): return json.loads((ROOT/p).read_text(encoding='utf8'))
def sha(p):
    with (ROOT/p).open('rb') as stream: return hashlib.file_digest(stream, 'sha256').hexdigest()
def verify(hashes):
    for p, h in hashes.items(): assert sha(p) == h, p

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--build-binding', type=Path, default=ROOT/'artifacts/engine-functional/r16-current-public-audio/prepared-Ak33UA/build-binding.json')
parser.add_argument('--delivery', type=Path, default=ROOT/'artifacts/engine-functional/R16/current-public-audio2-delivery/run-3A9bLo/result.json')
args = parser.parse_args()
binding_path = (ROOT/args.build_binding).resolve()
binding = read(binding_path)
assert binding['status'] == 'PASS_CURRENT_PRIVATE_RELEASE_BUILD_ONLY'
verify(binding['sourceHashes'])
assert sha(binding['executable']) == binding['executableSha256']
historical = ROOT/'artifacts/engine-functional/R16/ordinary-audio2-loopback/run-uzMhML/result.json'
prior = read(historical)
observer = next(p for p in prior['artifactHashes'] if p.endswith('wasapi-loopback-observer.exe'))
observer_build = str(Path(observer).with_name('observer-build.json'))
observer_source = 'scripts/engine/wasapi-loopback-observer.rs'
observer_hashes = {observer_source: prior['hashes'][observer_source], **{p: prior['artifactHashes'][p] for p in [observer, observer_build]}}
verify(observer_hashes)
assert read(observer_build)['status'] == 0
parent = ROOT/'artifacts/engine-functional/r16-current-player-loopback'
parent.mkdir(exist_ok=True)
base = Path(tempfile.mkdtemp(prefix='prepared-', dir=parent))
admission = base/'observer-admission.json'
admission.write_text(json.dumps(dict(observer=observer, hashes=observer_hashes, historicalReceipt=str(historical), historicalReceiptSha256=sha(historical), scope='Unchanged measurement executable/source/build reused. Historical Player execution is not admitted as current.'), indent=2), encoding='utf8')
original = ROOT/'scripts/engine/check-r16-ordinary-audio2-process.ts'
source = original.read_text(encoding='utf8')
generated = source
patches = []
def replace(before, after):
    global generated
    assert generated.count(before) == 1, before
    generated = generated.replace(before, after)
    patches.append(dict(before=before, after=after, count=1))

replace('  existsSync,\n', '')
replace('import { verifiedRustRegression } from "../r10/architecture-rust-regression.ts";', '')
replace('from "./evidence.ts"', 'from "../../../../scripts/engine/evidence.ts"')
replace('const rust = verifiedRustRegression();', '''const bindingPath = process.argv[3]!;
const binding = JSON.parse(readFileSync(bindingPath, "utf8")) as {status:string; sourceHashes:Record<string,string>; executable:string; executableSha256:string};
assert.equal(binding.status, "PASS_CURRENT_PRIVATE_RELEASE_BUILD_ONLY");
for (const [path, hash] of Object.entries(binding.sourceHashes)) assert.equal(hashFile(path), hash, path);
assert.equal(hashFile(binding.executable), binding.executableSha256);
const admissionPath = process.argv[4]!;
const admission = JSON.parse(readFileSync(admissionPath, "utf8")) as {observer:string;hashes:Record<string,string>};
for (const [path, hash] of Object.entries(admission.hashes)) assert.equal(hashFile(path), hash, path);''')
replace('const task = loopback ? "ordinary-audio2-loopback" : "ordinary-audio2-process";', 'assert(loopback, "Current wrapper requires original loopback cases");\nconst task = "current-ordinary-audio2-loopback";')
start = generated.index('const observer = join(out, "wasapi-loopback-observer.exe");')
end = generated.index('await runEngineGate(', start)
replace(generated[start:end], '''const observer = admission.observer;
measurementInputs.push(admissionPath, ...Object.keys(admission.hashes), "docs/testing/R16-ORDINARY-AUDIO2-LOOPBACK.json");
files.push(observer);
''')
replace('resolve("target/debug/ai-game-player.exe")', 'binding.executable')
replace('    rust.report,', '    bindingPath,\n    ...Object.keys(binding.sourceHashes),')
replace('    ...Object.keys(rust.binaries),', '    binding.executable,')
replace('"ORDINARY_WINDOW_ACTUAL_ENDPOINT_LOOPBACK_NOT_FULL_QUALIFICATION"', '"CURRENT_RELEASE_ORDINARY_WINDOW_ACTUAL_ENDPOINT_LOOPBACK_NOT_FULL_QUALIFICATION"')
collector = base/'collector.ts'
collector.write_text(generated, encoding='utf8')
marker = '  runs.map(({ id, path, mode }) => ({'
ending = '  [\n    process.argv[1]!,'
def bodies(text): return text[text.index(marker):text.index(ending)]
assert bodies(source) == bodies(generated).replace('binding.executable', 'resolve("target/debug/ai-game-player.exe")')
delivery = (ROOT/args.delivery).resolve()
method = dict(identity='r16-current-player-loopback-method/1', original=str(original), originalSha256=sha(original), collector=str(collector), collectorSha256=sha(collector), patches=patches,
              helpers={p:sha(p) for p in ['scripts/engine/check-r16-ordinary-audio2-process.py', 'scripts/engine/audio2_loopback_observer.py']},
              casesPreserved=5, probeUnchanged=True, assertionChanges=False, productSourceChanged=False, qualification='NOT_RUN', formalAdmission=False,
              command=['node', str(collector), str(delivery), str(binding_path), str(admission), '--loopback'],
              scope='Current private Release Player, four original public packages and original control-EOF case. Exact original Python/protocol/signal assertions; only binary/build admission and output identity differ. Independent observer unchanged; one actual default endpoint, no acoustic/multidevice/performance qualification.')
(base/'method.json').write_text(json.dumps(method, indent=2), encoding='utf8')
print(json.dumps(dict(base=str(base), command=method['command'], casesPreserved=5)))
