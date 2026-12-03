"""Build the explicit native run-loop candidate without replacing an adopted executable."""
from pathlib import Path
import datetime, hashlib, json, re, shutil, subprocess, tempfile, tomllib

root = Path.cwd()
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
read = lambda p: json.loads(Path(p).read_text(encoding='utf-8-sig'))
contract = root/'docs/development/contracts/N08-NATIVE-RUN-LOOP.json'
spec=read(contract)
originals={s['source']:s for s in spec['snapshots']}
for row in spec['snapshots']: assert sha(row['snapshot'])==row['sha256']
assert sha(spec['baselineRuntime'])==spec['baselineRuntimeSha256']
out = Path(tempfile.mkdtemp(prefix='native-run-loop-build-', dir=root/'artifacts/engine-product/N08'))
iso = out/'isolated-root'
workspace = tomllib.loads((root/'Cargo.toml').read_text(encoding='utf-8'))
sources, copies, edits = {}, {}, []
for member in workspace['workspace']['members']:
    shutil.copytree(root/member, iso/member, ignore=shutil.ignore_patterns('target','.git','artifacts','__pycache__','.aigame'))
for folder in ['schemas','fixtures/engine','fixtures/r10','.cargo']:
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
    ('[dependencies]', '[[bin]]\nname = "game-runtime-run-loop"\npath = "src/bin/game-runtime.rs"\n\n[dependencies]')])
for p in [contract, root/'docs/development/contracts/N08-NATIVE-RUN-LOOP-WAIT.json',
          root/'docs/development/contracts/N08-NATIVE-RUN-LOOP-IO-BUDGET.json',
          root/'docs/development/contracts/N08-RUN-LOOP-CONTROLLER.json',
          Path(__file__).resolve(), root/'artifacts/engine-product/N08/late-input-rejection-final-verification.json']:
    sources[str(p)] = sha(p)
ordinary = Path(spec['baselineRuntime'])
sources[str(ordinary)] = sha(ordinary)
method = dict(identity='n08-native-run-loop-build/1', createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
              sources=sources, copies=copies, edits=edits, productionCandidate=False, qualification='NOT_RUN',
              isolatedHashes={str(p):sha(p) for p in iso.rglob('*') if p.is_file()})
(out/'method.json').write_text(json.dumps(method, indent=2), encoding='utf-8')
print(json.dumps(dict(out=str(out), stage='FROZEN')), flush=True)
runs = []
commands=[]
commands.append(['test','--locked','--offline','--manifest-path',str(iso/'Cargo.toml'),'--target-dir',str(root/'target'),'-p','ai-game-runtime','--lib','native_session::','--','--test-threads=1'])
commands.append(['test','--locked','--offline','--manifest-path',str(iso/'Cargo.toml'),'--target-dir',str(root/'target'),'-p','ai-game-runtime','--bin','game-runtime-run-loop','--','--test-threads=1'])
commands.append(['build','--locked','--offline','--release','--manifest-path',str(iso/'Cargo.toml'),'--target-dir',str(root/'target'),
                 '-p','ai-game-runtime','--bin','game-runtime-run-loop'])
for i,args in enumerate(commands):
    log=out/f'cargo-{i}.log'
    with log.open('w',encoding='utf-8') as f:
        done=subprocess.run(['cargo',*args],cwd=root,stdout=f,stderr=subprocess.STDOUT,timeout=1200,creationflags=subprocess.CREATE_NO_WINDOW)
    text=log.read_text(encoding='utf-8');cases=re.findall(r'^test (\S+) \.\.\. (ok|FAILED|ignored)$',text,re.M)
    valid=done.returncode==0 and (i==2 or len(cases)>0 and all(s=='ok' for _,s in cases) and '0 failed; 0 ignored;' in text and ('binary_matches_deflate_headers_and_every_f64_bit_at_bounds' if i==0 else 'mailbox_order_release_reserve_and_target_ticks_are_explicit') in text)
    runs.append(dict(command=['cargo',*args],status='PASS' if valid else 'FAIL',exit=done.returncode,log=str(log),logHash=sha(log),cases=cases))
    (out/'runs.json').write_text(json.dumps(runs,indent=2),encoding='utf-8')
    print(json.dumps(dict(stage=i,status=runs[-1]['status'],cases=len(cases))),flush=True)
    assert valid,text[-7000:]
for p,h in {**sources,**method['isolatedHashes']}.items():assert sha(p)==h,p
assert sha(root/'Cargo.lock')==sha(iso/'Cargo.lock')
binary=out/'game-runtime.exe';shutil.copyfile(root/'target/release/game-runtime-run-loop.exe',binary)
ui=root/'target/release/ui-runtime-v2.exe'
result=dict(identity='n08-studio-commit-clock-build/1',status='PASS',changedInputs=[],runs=runs,qualification='NOT_RUN',
            hashes={**sources,**method['isolatedHashes'],str(out/'method.json'):sha(out/'method.json')},
            binaries={str(binary):sha(binary),str(ui):sha(ui)})
(out/'result.json').write_text(json.dumps(result,indent=2),encoding='utf-8')
print(json.dumps(dict(result=str(out/'result.json'))),flush=True)
