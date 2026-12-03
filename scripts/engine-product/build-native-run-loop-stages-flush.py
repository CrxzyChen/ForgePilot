"""Build the current runtime with OS thread counters in an isolated adapter only."""
from pathlib import Path
import datetime, hashlib, json, re, shutil, subprocess, tempfile, tomllib

root = Path.cwd()
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
read = lambda p: json.loads(Path(p).read_text(encoding='utf-8-sig'))
contract = root/'docs/development/contracts/N08-RUN-LOOP-STAGES-PAUSE-FLUSH.json'
for p, h in read(contract)['sources'].items():
    assert sha(p) == h, p
out = Path(tempfile.mkdtemp(prefix='native-run-loop-stages-flush-build-', dir=root/'artifacts/engine-product/N08'))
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
    ('[dependencies]', '[[bin]]\nname = "game-runtime-stage-probe"\npath = "src/bin/game-runtime.rs"\n\n[dependencies]\nn08-thread-counter = { path = "../../probes/thread-counter" }')])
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
helper = root/'scripts/engine-product/native-run-loop-stages.rs'
trace_source=helper.read_text(encoding='utf-8').replace('__TRACE_DIRECTORY__',out.as_posix())
(iso/'crates/engine-runtime/src/bin/n08_thread_cost.rs').write_text(trace_source,encoding='utf-8')
edit(iso/'crates/engine-runtime/src/bin/game-runtime.rs', [('use ai_game_core::{ComponentData, ComponentKey};','mod n08_thread_cost;\nuse ai_game_core::{ComponentData, ComponentKey};')])
edit(iso/'crates/engine-runtime/src/bin/native-runtime/run_loop.rs',[
 ('use super::*;\nuse ai_game_core','use super::*;\nuse crate::n08_thread_cost as trace;\nuse ai_game_core'),
 ('self.check(&session, &revision)?; self.clock.pause(self.now());','self.check(&session, &revision)?; self.clock.pause(self.now()); trace::dump("pause");'),
 ('    let mut owner = Owner::new();','    trace::init();\n    let mut owner = Owner::new();'),
 ('        let mut result = match actors {','        trace::mark("admit",tick,self.clock.debt(self.now()),0);\n        let mut result = match actors {'),
 ('        let (committed, failure, next_tick) = match &result {','        trace::mark("execution",tick,self.clock.debt(self.now()),0);\n        let (committed, failure, next_tick) = match &result {'),
 ('        self.credits.admit(bytes.len(), Instant::now())?;','        trace::mark("encode",tick,self.clock.debt(self.now()),bytes.len() as u64);\n        self.credits.admit(bytes.len(), Instant::now())?;'),
 ('        output.send(bytes)\n    }','        let sent=output.send(bytes);trace::mark("send",tick,self.clock.debt(self.now()),0);sent\n    }'),
 ('        match host_schedule_port::wait::receive(&receiver, Some(wait)) {','        let trace_tick=owner.config.as_ref().map_or(0,|c|c.advance.expected_tick);\n        trace::mark("loop",trace_tick,owner.clock.debt(owner.now()),wait.as_nanos() as u64);\n        let received=host_schedule_port::wait::receive(&receiver,Some(wait));\n        trace::mark("wait",trace_tick,owner.clock.debt(owner.now()),wait.as_nanos() as u64);\n        match received {'),
 ('                command_id = packet.id;','                command_id = packet.id;\n                trace::mark("decode",trace_tick,owner.clock.debt(owner.now()),frame.len() as u64);'),
 ('                if close { return Ok(()); }','                trace::mark("command",trace_tick,owner.clock.debt(owner.now()),0);\n                if close { trace::dump("close"); return Ok(()); }'),
 ('                owner.overload_reported = true;','                owner.overload_reported = true;\n                trace::mark("overload",trace_tick,owner.clock.debt(owner.now()),0);trace::dump("overload");'),
])
for p in [contract, Path(__file__).resolve(), helper, counter_source, root/'artifacts/engine-product/N08/native-run-loop-build-cvar3hkh/result.json']:
    sources[str(p)] = sha(p)
ordinary = root/'artifacts/engine-product/N08/native-run-loop-build-cvar3hkh/game-runtime.exe'
sources[str(ordinary)] = sha(ordinary)
method = dict(identity='n08-native-thread-cost-build/1', createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
              productionChanged=False, sources=sources, copies=copies, edits=edits,
              isolatedHashes={str(p):sha(p) for p in iso.rglob('*') if p.is_file()})
(out/'method.json').write_text(json.dumps(method, indent=2), encoding='utf-8')
print(json.dumps(dict(out=str(out), stage='FROZEN')), flush=True)
runs = []
commands = [
    ['test','--locked','--offline','--release','--manifest-path',str(iso/'Cargo.toml'),'--target-dir',str(root/'target'),
     '-p','ai-game-runtime','--bin','game-runtime-stage-probe','n08_thread_cost::tests::','--','--test-threads=1'],
    ['build','--locked','--offline','--release','--manifest-path',str(iso/'Cargo.toml'),'--target-dir',str(root/'target'),
     '-p','ai-game-runtime','--bin','game-runtime-stage-probe']]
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
shutil.copyfile(root/'target/release/game-runtime-stage-probe.exe', binary)
ui = root/'target/release/ui-runtime-v2.exe'
hashes = {**sources, **method['isolatedHashes'], str(out/'method.json'):sha(out/'method.json')}
result = dict(identity='n08-studio-commit-clock-build/1', status='PASS', changedInputs=[], runs=runs,
              productionChanged=False, qualification='NOT_RUN', hashes=hashes,
              binaries={str(binary):sha(binary),str(ui):sha(ui)})
(out/'result.json').write_text(json.dumps(result, indent=2), encoding='utf-8')
print(json.dumps(dict(result=str(out/'result.json'))), flush=True)
