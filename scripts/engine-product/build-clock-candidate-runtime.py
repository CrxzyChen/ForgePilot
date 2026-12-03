"""Compile the typed-clock change into an otherwise ordinary isolated runtime."""
from pathlib import Path
import hashlib,json,re,shutil,subprocess,tempfile,datetime
root=Path.cwd();base=root/'artifacts/engine-product/N08'
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
contract=root/'docs/development/contracts/N08-CLOCK-CANDIDATE-RUNTIME.json';spec=read(contract)
for p,h in spec['sourceHashes'].items():assert sha(p)==h,p
prior=base/'world-commit-phases-build-10dllfjg';parent=read(prior/'result.json')
for p,h in parent['hashes'].items():assert sha(p)==h,p
candidate=base/'animation-clock-conversion-7esypp_s';measured=read(candidate/'result.json')
assert measured['decision']=='JUSTIFIES_RUNTIME_CANDIDATE'
for p,h in measured['hashes'].items():assert sha(p)==h,p
out=Path(tempfile.mkdtemp(prefix='clock-candidate-runtime-',dir=base));iso=out/'isolated-root'
shutil.copytree(prior/'isolated-root',iso,ignore=shutil.ignore_patterns('target'))
# Restore every previous diagnostic edit before adding the two actual changes.
for relative in ['crates/engine-world/src/native_components.rs','crates/engine-runtime/src/native_execution.rs',
                 'crates/engine-runtime/src/native_session/advance_controller.rs','crates/engine-runtime/src/native_execution/animation_clock.rs']:
    shutil.copyfile(root/relative,iso/relative)
sources={}
for p in iso.rglob('*.rs'):
    original=root/p.relative_to(iso);assert original.is_file()and sha(original)==sha(p),p
    sources[str(original)]=sha(original)
animation=candidate/'workspace/animation/src/animation_instance.rs'
text=animation.read_text(encoding='utf-8')
hook='\n#[cfg(test)]\n#[path="n08_clock_conversion_probe.rs"]\nmod n08_clock_conversion_probe;\n'
assert text.count(hook)==1;text=text.replace(hook,'')
(iso/'crates/animation/src/animation_instance.rs').write_bytes(text.encode('utf-8'))
shutil.copyfile(candidate/'animation_clock.rs',iso/'crates/engine-runtime/src/native_execution/animation_clock.rs')
manifest=iso/'crates/engine-runtime/Cargo.toml';text=manifest.read_text(encoding='utf-8')
assert text.count('game-runtime-world-probe')==1
manifest.write_text(text.replace('game-runtime-world-probe','game-runtime-clock-candidate'),encoding='utf-8')
for p in [contract,Path(__file__),prior/'result.json',candidate/'result.json',animation,candidate/'animation_clock.rs',root/'Cargo.lock',root/'Cargo.toml']:
    sources[str(p.resolve())]=sha(p)
ordinary=root/'target/release/game-runtime.exe';ordinary_hash=sha(ordinary)
method=dict(identity='n08-clock-candidate-runtime-build/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    productionChanged=False,qualification='NOT_RUN',sources=sources,
    changes=['crates/animation/src/animation_instance.rs','crates/engine-runtime/src/native_execution/animation_clock.rs'],
    scope='Only borrowed typed time conversion. Previous world/tick/controller diagnostic instrumentation fully removed; no trace flags. Original runtime validators and fixed schedule retained.',
    candidateHashes={str(p):sha(p)for p in iso.rglob('*')if p.is_file()})
(out/'method.json').write_text(json.dumps(method,indent=2),encoding='utf-8')
print(json.dumps(dict(out=str(out),stage='FROZEN')),flush=True)
runs=[]
commands=[
    ['test','--locked','--offline','--manifest-path',str(iso/'Cargo.toml'),'--target-dir',str(root/'target'),'-p','ai-game-runtime','--lib','native_program::animation_','--','--test-threads=1'],
    ['test','--locked','--offline','--manifest-path',str(iso/'Cargo.toml'),'--target-dir',str(root/'target'),'-p','ai-game-runtime','--lib','native_program::advance_controller_tests::','--','--test-threads=1'],
    ['test','--locked','--offline','--manifest-path',str(iso/'Cargo.toml'),'--target-dir',str(root/'target'),'-p','ai-game-runtime','--lib','native_session::','--','--test-threads=1'],
    ['build','--locked','--offline','--release','--manifest-path',str(iso/'Cargo.toml'),'--target-dir',str(root/'target'),'-p','ai-game-runtime','--bin','game-runtime-clock-candidate'],
]
for index,args in enumerate(commands):
    log=out/f'cargo-{index}.log'
    with log.open('w',encoding='utf-8')as f:completed=subprocess.run(['cargo',*args],cwd=root,stdout=f,stderr=subprocess.STDOUT,timeout=1200,creationflags=subprocess.CREATE_NO_WINDOW)
    text=log.read_text(encoding='utf-8');cases=re.findall(r'^test (\S+) \.\.\. (ok|FAILED|ignored)$',text,re.M)
    ok=completed.returncode==0 and(index==3 or cases and all(s=='ok'for _,s in cases)and '0 failed; 0 ignored;'in text)
    if index<3:
        ok=ok and len(cases)==spec['expectedTestCounts'][index]
        if index<2:ok=ok and sorted(n.split('::')[-1]for n,_ in cases)==spec['expectedTestNames'][index]
    runs.append(dict(command=['cargo',*args],status='PASS'if ok else'FAIL',exit=completed.returncode,log=str(log),logHash=sha(log),cases=cases))
    (out/'runs.json').write_text(json.dumps(runs,indent=2),encoding='utf-8')
    print(json.dumps(dict(stage=index,status=runs[-1]['status'],cases=len(cases))),flush=True)
    assert ok,text[-5000:]
for p,h in sources.items():assert sha(p)==h,p
assert sha(ordinary)==ordinary_hash
binary=out/'game-runtime.exe';shutil.copyfile(root/'target/release/game-runtime-clock-candidate.exe',binary)
ui=root/'target/release/ui-runtime-v2.exe'
hashes={**sources,str(out/'method.json'):sha(out/'method.json'),str(ordinary):ordinary_hash}
result=dict(identity='n08-studio-commit-clock-build/1',status='PASS',productionChanged=False,qualification='NOT_RUN',
    changedInputs=[],runs=runs,hashes=hashes,binaries={str(binary):sha(binary),str(ui):sha(ui)},
    scope='Isolated ordinary Release candidate; native animation/compound/session targeted tests, no production change or performance qualification.')
(out/'result.json').write_text(json.dumps(result,indent=2),encoding='utf-8')
print(json.dumps(dict(result=str(out/'result.json'))),flush=True)
