"""Bind the original Workbench journey to current private native builds."""
import hashlib
import json
import tempfile
import argparse
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
def read(p): return json.loads((ROOT / p).read_text(encoding='utf8'))
def sha(p):
    with (ROOT / p).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()
def verify(bindings):
    for p, h in bindings.items(): assert sha(p) == h, p

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--host-binding', type=Path, default=ROOT / 'artifacts/engine-functional/r16-current-studio-audio/prepared-NCjVRJ/build-binding.json')
parser.add_argument('--delivery', type=Path, default=ROOT / 'artifacts/engine-functional/R16/current-public-audio2-delivery/run-3A9bLo/result.json')
args = parser.parse_args()
host_path = (ROOT / args.host_binding).resolve()
host = read(host_path)
assert host['status'] == 'PASS_CURRENT_PRIVATE_HOST_BINARIES'
verify({**host['sourceHashes'], **host['binaries'], **host['protectedHashes']})
clock_path = ROOT / 'artifacts/engine-functional/r16-current-workbench-audio/prepared-t_r6yr6x/clock-build/binding.json'
clock = read(clock_path)
assert clock['status'] == 'PASS_CURRENT_PRIVATE_CLOCK_BUILD'
verify(clock['hashes'])
delivery = (ROOT / args.delivery).resolve()
old_path = ROOT / 'artifacts/engine-functional/R16/ordinary-audio2-loopback/run-uzMhML/result.json'
old = read(old_path)
observer = next(p for p in old['artifactHashes'] if p.endswith('wasapi-loopback-observer.exe'))
observer_build = str(Path(observer).with_name('observer-build.json'))
observer_bindings = {p: old['hashes'][p] for p in ['scripts/engine/wasapi-loopback-observer.rs']}
observer_bindings.update({p: old['artifactHashes'][p] for p in [observer, observer_build]})
observer_bindings.update(clock['hashes'])
observer_bindings[str(clock_path)] = sha(clock_path)
verify(observer_bindings)
assert read(observer_build)['status'] == 0
parent = ROOT / 'artifacts/engine-functional/r16-current-workbench-audio'
parent.mkdir(exist_ok=True)
base = Path(tempfile.mkdtemp(prefix='prepared-', dir=parent))
original = ROOT / 'scripts/engine/check-r16-ordinary-studio-audio2-window.ts'
source = original.read_text(encoding='utf8')
generated = source
patches = []
def replace(before, after):
    global generated
    assert generated.count(before) == 1, before
    generated = generated.replace(before, after)
    patches.append(dict(before=before, after=after, count=1))

replace('import { verifiedRustRegression } from "../r10/architecture-rust-regression.ts";', '')
replace('from "./evidence.ts"', 'from "../../../../scripts/engine/evidence.ts"')
replace('for (const r of receipts) {', 'for (const r of receipts.slice(0, 1)) {')
replace('const rust = verifiedRustRegression();', '''const bindingPath = process.argv[4]!;
const binding = JSON.parse(readFileSync(bindingPath, "utf8")) as {status:string; binaries:Record<string,string>; sourceHashes:Record<string,string>; runtime:string; player:string; ui:string};
assert.equal(binding.status, "PASS_CURRENT_PRIVATE_HOST_BINARIES");
for (const [path, hash] of Object.entries({...binding.sourceHashes,...binding.binaries})) assert.equal(hashFile(path), hash, path);
const observerAdmissionPath = process.argv[5]!;
const observerAdmission = JSON.parse(readFileSync(observerAdmissionPath, "utf8")) as {hashes:Record<string,string>; clock:string};
for (const [path, hash] of Object.entries(observerAdmission.hashes)) assert.equal(hashFile(path), hash, path);''')
replace('"artifacts/engine-functional/r16-ordinary-studio-audio2-window"', '"artifacts/engine-functional/r16-current-workbench-audio-collection"')
replace('for (const name of ["target", "templates", "schemas", "third-party", "assets"])', '''const privateBin = join(appRoot, "target/debug");
mkdirSync(privateBin, { recursive: true });
for (const [name, source] of Object.entries({"game-runtime.exe":binding.runtime,"ai-game-player.exe":binding.player,"ui-runtime-v2.exe":binding.ui})) cpSync(source, join(privateBin, name));
cpSync(observerAdmission.clock, join(privateBin, "studio-host-clock.exe"));
process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY = join(out, "owned-compute-service");
for (const name of ["templates", "schemas", "third-party", "assets"])''')
replace('  rust.report,\n  ...Object.keys(rust.binaries),\n  "target/debug/ui-runtime-v2.exe",', '  bindingPath,\n  observerAdmissionPath,\n  ...Object.keys(binding.sourceHashes),\n  ...Object.keys(binding.binaries),\n  ...Object.keys(observerAdmission.hashes),\n  ...all(privateBin),')
replace('  "ordinary-studio-audio2-window",', '  "current-ordinary-studio-audio2-window",')
replace('"ACTUAL_PRODUCT_WORKBENCH_AUDIO2_AND_ENDPOINT_LOOPBACK_NOT_FULL_QUALIFICATION"', '"CURRENT_PRIVATE_RELEASE_WORKBENCH_AUDIO2_AND_ENDPOINT_LOOPBACK_NOT_FULL_QUALIFICATION"')
collector = base / 'collector.ts'
collector.write_text(generated, encoding='utf8')
observer_admission = base / 'observer-admission.json'
observer_admission.write_text(json.dumps(dict(hashes=observer_bindings, clock=clock['executable'], historicalReceipt=str(old_path), historicalReceiptSha256=sha(old_path), scope='Reuse unchanged independent measurement executable and source/build provenance only; current private clock build is included. Historical Player/runtime test results are not admitted as current.', qualification='NOT_RUN'), indent=2), encoding='utf8')
# Compare the complete two-case block byte for byte, including every assertion.
marker = '  [\n    {\n      id: "ordinary-Workbench-source-Worker-SDK-hook-device-and-family-journey"'
assert source[source.index(marker):] == generated[generated.index(marker):]
method = dict(identity='r16-current-workbench-audio-method/1', original=str(original), originalSha256=sha(original), collector=str(collector), collectorSha256=sha(collector), patches=patches, originalCasesByteIdentical=True, probeUnchanged=True, productSourceChanged=False, qualification='NOT_RUN', formalAdmission=False,
              command=['node', str(collector), str(delivery), str(old_path), str(host_path), str(observer_admission)],
              scope='Actual current Workbench source build and private current Release native binaries including the required host clock; unchanged original two cases/probe and OS endpoint loopback. Separate user data and compute-service directory; no installed client changes. Missing other binaries fail naturally if requested.')
(base / 'method.json').write_text(json.dumps(method, indent=2), encoding='utf8')
print(json.dumps(dict(base=str(base), command=method['command'], casesPreserved=2)))
