"""Build the current runtime with OS thread counters in an isolated adapter only."""
from pathlib import Path
import datetime, hashlib, json, re, shutil, subprocess, tempfile, tomllib

root = Path.cwd()
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
read = lambda p: json.loads(Path(p).read_text(encoding='utf-8-sig'))
contract = root/'docs/development/contracts/N08-NATIVE-THREAD-COST.json'
for p, h in read(contract)['sources'].items():
    assert sha(p) == h, p
out = Path(tempfile.mkdtemp(prefix='native-thread-cost-build-', dir=root/'artifacts/engine-product/N08'))
iso = out/'isolated-root'
workspace = tomllib.loads((root/'Cargo.toml').read_text(encoding='utf-8'))
sources, copies, edits = {}, {}, []
for member in workspace['workspace']['members']:
    shutil.copytree(root/member, iso/member, ignore=shutil.ignore_patterns('target','.git','artifacts','__pycache__','.aigame'))
for folder in ['schemas','fixtures/engine','.cargo']:
    shutil.copytree(root/folder, iso/folder, ignore=shutil.ignore_patterns('target','.git','artifacts','__pycache__','.aigame'))
for name in ['Cargo.toml','Cargo.lock','rust-toolchain.toml']:
    shutil.copyfile(root/name, iso/name)
for p in iso.rglob('*'):
    if p.is_file():
        original = root/p.relative_to(iso)
        sources[str(original)] = sha(original)
        copies[str(p)] = sha(p)
        assert sha(p) == sha(original)

def edit(p, patches):
    text = p.read_text(encoding='utf-8')
    for before, after in patches:
        assert text.count(before) == 1, (str(p), before)
        text = text.replace(before, after)
    p.write_bytes(text.encode('utf-8'))
    edits.append(dict(path=str(p), patches=patches, sha256=sha(p)))

for p in [iso/'Cargo.toml', *[iso/m/'Cargo.toml' for m in workspace['workspace']['members']]]:
    original = root/p.relative_to(iso)
    patches = []
    for path in set(re.findall(r'path = "([^"]+)"', p.read_text(encoding='utf-8'))):
        target = (original.parent/path).resolve()
        if target.is_relative_to(root/'third-party'):
            patches.append(('path = "'+path+'"', 'path = '+json.dumps(target.as_posix())))
    if patches:
        edit(p, patches)
edit(iso/'crates/engine-runtime/Cargo.toml', [
    ('[package]', '[package]\nautobins = false'),
    ('[dependencies]', '[[bin]]\nname = "game-runtime-thread-probe"\npath = "src/bin/game-runtime.rs"\n\n[dependencies]\nn08-thread-counter = { path = "../../probes/thread-counter" }')])
edit(iso/'Cargo.toml', [('members = [', 'members = [\n    "probes/thread-counter",')])
counter = iso/'probes/thread-counter'
counter.mkdir(parents=True)
(counter/'Cargo.toml').write_text('[package]\nname = "n08-thread-counter"\nversion = "0.0.0"\nedition = "2024"\n\n[lib]\npath = "lib.rs"\n', encoding='utf-8')
counter_source = root/'scripts/engine-product/native-thread-counter.rs'
shutil.copyfile(counter_source, counter/'lib.rs')
# Add the isolated local adapter only; do not resolve or install any new registry dependency.
done = subprocess.run(['cargo','check','--offline','-p','n08-thread-counter',
                       '--target-dir',str(root/'target'),'--manifest-path',str(iso/'Cargo.toml')], capture_output=True,
                      timeout=60, creationflags=subprocess.CREATE_NO_WINDOW)
(out/'dependency-check.log').write_bytes(done.stdout + done.stderr)
assert done.returncode == 0
old_lock = tomllib.loads((root/'Cargo.lock').read_text(encoding='utf-8'))
new_lock = tomllib.loads((iso/'Cargo.lock').read_text(encoding='utf-8'))
old_packages = {p['name']+'@'+p['version']:p for p in old_lock['package']}
new_packages = {p['name']+'@'+p['version']:p for p in new_lock['package']}
assert new_packages.pop('n08-thread-counter@0.0.0') == {'name':'n08-thread-counter','version':'0.0.0'}
new_packages['ai-game-runtime@0.1.1']['dependencies'].remove('n08-thread-counter')
assert old_packages == new_packages
helper = root/'scripts/engine-product/native-thread-cost.rs'
shutil.copyfile(helper, iso/'crates/engine-runtime/src/bin/n08_thread_cost.rs')
edit(iso/'crates/engine-runtime/src/bin/game-runtime.rs', [
    ('use ai_game_core::{ComponentData, ComponentKey};',
     'mod n08_thread_cost;\nuse ai_game_core::{ComponentData, ComponentKey};'),
    ('        let trace = self.compound_trace_remaining > 0',
     '        let mut n08_sample = n08_thread_cost::Sample::begin();\n        let trace = self.compound_trace_remaining > 0'),
    ('        let advance_pose_wall_ms = advance_started.map',
     '        if let Some(s) = &mut n08_sample { s.advanced(); }\n        let advance_pose_wall_ms = advance_started.map'),
    ('        if let Some(started) = handler_started {',
     '        if let Some(s) = n08_sample { s.finish(result.advance.next_tick, result.advance.timing.as_ref().map(|t|t.records.iter().map(|r|r.elapsed_ms).sum::<f64>()).expect("N08_THREAD_TIMING_REQUIRED")); }\n        if let Some(started) = handler_started {'),
    ('    let trace_pose = std::env::args().any',
     '    n08_thread_cost::init(std::env::args().any(|a|a=="--trace-thread-cost"))?;\n    let trace_pose = std::env::args().any')])
for p in [contract, Path(__file__).resolve(), helper, counter_source, root/'artifacts/engine-product/N08/clock-promoted-runtime-nc1j6a_4/result.json']:
    sources[str(p)] = sha(p)
ordinary = root/'artifacts/engine-product/N08/clock-candidate-runtime-ceqeva8t/game-runtime.exe'
sources[str(ordinary)] = sha(ordinary)
method = dict(identity='n08-native-thread-cost-build/1', createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
              productionChanged=False, sources=sources, copies=copies, edits=edits,
              isolatedHashes={str(p):sha(p) for p in iso.rglob('*') if p.is_file()})
(out/'method.json').write_text(json.dumps(method, indent=2), encoding='utf-8')
print(json.dumps(dict(out=str(out), stage='FROZEN')), flush=True)
runs = []
commands = [
    ['test','--locked','--offline','--release','--manifest-path',str(iso/'Cargo.toml'),'--target-dir',str(root/'target'),
     '-p','ai-game-runtime','--bin','game-runtime-thread-probe','n08_thread_cost::tests::','--','--test-threads=1'],
    ['build','--locked','--offline','--release','--manifest-path',str(iso/'Cargo.toml'),'--target-dir',str(root/'target'),
     '-p','ai-game-runtime','--bin','game-runtime-thread-probe']]
for i, args in enumerate(commands):
    log = out/f'cargo-{i}.log'
    with log.open('w', encoding='utf-8') as f:
        done = subprocess.run(['cargo',*args], cwd=root, stdout=f, stderr=subprocess.STDOUT,
                              timeout=1200, creationflags=subprocess.CREATE_NO_WINDOW)
    text = log.read_text(encoding='utf-8')
    cases = re.findall(r'^test (\S+) \.\.\. (ok|FAILED|ignored)$', text, re.M)
    valid = done.returncode == 0 and (i == 1 or len(cases) == 2 and all(s == 'ok' for _,s in cases) and '0 failed; 0 ignored;' in text)
    runs.append(dict(command=['cargo',*args], status='PASS' if valid else 'FAIL', exit=done.returncode,
                     log=str(log), logHash=sha(log), cases=cases))
    (out/'runs.json').write_text(json.dumps(runs, indent=2), encoding='utf-8')
    print(json.dumps(dict(stage=i, status=runs[-1]['status'], cases=len(cases))), flush=True)
    assert valid, text[-6000:]
for p,h in {**sources, **method['isolatedHashes']}.items():
    assert sha(p) == h, p
binary = out/'game-runtime.exe'
shutil.copyfile(root/'target/release/game-runtime-thread-probe.exe', binary)
ui = root/'target/release/ui-runtime-v2.exe'
hashes = {**sources, **method['isolatedHashes'], str(out/'method.json'):sha(out/'method.json')}
result = dict(identity='n08-studio-commit-clock-build/1', status='PASS', changedInputs=[], runs=runs,
              productionChanged=False, qualification='NOT_RUN', hashes=hashes,
              binaries={str(binary):sha(binary),str(ui):sha(ui)})
(out/'result.json').write_text(json.dumps(result, indent=2), encoding='utf-8')
print(json.dumps(dict(result=str(out/'result.json'))), flush=True)
