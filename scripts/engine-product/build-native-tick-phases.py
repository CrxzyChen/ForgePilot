"""Isolated Rust diagnostic; original workspace and ordinary binaries stay intact."""
from pathlib import Path
import datetime,hashlib,json,re,shutil,subprocess,tempfile,tomllib
root=Path.cwd();base=root/'artifacts/engine-product/N08';out=Path(tempfile.mkdtemp(prefix='native-tick-phases-build-',dir=base));iso=out/'isolated-root';hashes={};copies={};edits=[]
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
def bind(p):p=Path(p).resolve();hashes[str(p)]=sha(p);return p
def write(p,r):p.parent.mkdir(parents=True,exist_ok=True);p.write_text(json.dumps(r,indent=2),encoding='utf-8')
workspace=tomllib.loads((root/'Cargo.toml').read_text(encoding='utf-8'))
for member in workspace['workspace']['members']:
    shutil.copytree(root/member,iso/member,ignore=shutil.ignore_patterns('target','.git','artifacts','__pycache__','.aigame'))
for folder in ['schemas','fixtures/engine','.cargo']:
    shutil.copytree(root/folder,iso/folder,ignore=shutil.ignore_patterns('target','.git','artifacts','__pycache__','.aigame'))
for name in ['Cargo.toml','Cargo.lock','rust-toolchain.toml']:shutil.copyfile(root/name,iso/name)
for p in iso.rglob('*'):
    if p.is_file():
        original=bind(root/p.relative_to(iso));assert sha(p)==hashes[str(original)];copies[str(p)]=dict(original=str(original),sha256=sha(p))
def edit(p,patches):
    s=p.read_text(encoding='utf-8')
    for before,after in patches:
        assert s.count(before)==1,(p,before);s=s.replace(before,after)
    p.write_bytes(s.encode('utf-8'));edits.append(dict(path=str(p),patches=patches,sha256=sha(p)))
for p in [iso/'Cargo.toml',*[iso/m/'Cargo.toml' for m in workspace['workspace']['members']]]:
    original=root/p.relative_to(iso);s=p.read_text(encoding='utf-8');patches=[]
    for path in set(re.findall(r'path = "([^"]+)"',s)):
        target=(original.parent/path).resolve()
        if target.is_relative_to(root/'third-party'):patches.append(('path = "'+path+'"','path = '+json.dumps(target.as_posix())))
    if patches:edit(p,patches)
manifest=iso/'crates/engine-runtime/Cargo.toml'
edit(manifest,[('[package]','[package]\nautobins = false'),('[dependencies]','[[bin]]\nname = "game-runtime-tick-probe"\npath = "src/bin/game-runtime.rs"\n\n[dependencies]')])
execution=iso/'crates/engine-runtime/src/native_execution.rs'
helper='''
// Diagnostic clone only. Disabled outside the existing bounded trace window.
#[derive(Debug)]
pub(crate) struct N08TickPhases { last: Instant, records: Vec<(&'static str, f64)> }
impl N08TickPhases {
    pub(crate) fn begin(tick: u64) -> Option<Self> {
        (tick >= 600 && tick < 632 && std::env::args().any(|a|a=="--trace-compound-cost"))
            .then(||Self {last:Instant::now(),records:Vec::with_capacity(20)})
    }
    pub(crate) fn mark(&mut self, name: &'static str) {let now=Instant::now();self.records.push((name,(now-self.last).as_secs_f64()*1000.0));self.last=now;}
    pub(crate) fn emit(&self, version: &'static str,tick:u64) {eprintln!("{}",serde_json::json!({"version":version,"tick":tick,"records":self.records}));}
}
'''
patches=[('        input::validate(&self.state.borrow().inputs, [inputs.as_slice()])?;','        let mut n08_phases=N08TickPhases::begin(expected_tick);\n        input::validate(&self.state.borrow().inputs, [inputs.as_slice()])?;'),
('        self.world\n            .borrow_mut()\n            .begin_tick(expected_tick)','        if let Some(p)=&mut n08_phases {p.mark("admission");}\n        self.world\n            .borrow_mut()\n            .begin_tick(expected_tick)'),
('        self.state.borrow_mut().begin(inputs);','        if let Some(p)=&mut n08_phases {p.mark("world_begin");}\n        self.state.borrow_mut().begin(inputs);'),
('        let result = self.guest.with_tick(|ctx, loader| {','        if let Some(p)=&mut n08_phases {p.mark("state_interrupt");}\n        let result = self.guest.with_tick(|ctx, loader| {'),
('        self.guest.clear_interrupt();','        if let Some(p)=&mut n08_phases {p.mark("guest");}\n        self.guest.clear_interrupt();'),
('        let mut result = result;','        if let Some(p)=&mut n08_phases {p.mark("guest_cleanup");}\n        let mut result = result;')]
for anchor,phase in [('        if result.is_ok() && self.animation.is_some() {','audio'),('        if result.is_ok() && self.navigation.is_some() {','animation'),('        if result.is_ok() && self.physics.is_some() {','navigation'),('        if result.is_ok() && self.audio.is_some() {\n            current_system = Some("engine:audio-validation".into());','physics')]:patches.append((anchor,'        if let Some(p)=&mut n08_phases {p.mark("'+phase+'");}\n'+anchor))
patches.extend([
('        self.finish_tick(result, current_system, current_source)','        if let Some(p)=&mut n08_phases {p.mark("audio_validate");}\n        let result=self.finish_tick(result, current_system, current_source,n08_phases.as_mut());\n        if let Some(p)=&mut n08_phases {p.mark("finish_return");p.emit("native-tick-phases/1",expected_tick+1);}\n        result'),
('        source: Option<String>,\n    ) -> Result<TickReceipt, ExecutionError> {','        source: Option<String>,\n        mut n08_phases: Option<&mut N08TickPhases>,\n    ) -> Result<TickReceipt, ExecutionError> {'),
('        let committed = self\n            .world','        if let Some(p)=n08_phases.as_deref_mut() {p.mark("finish_cleanup");}\n        let committed = self\n            .world'),
('        let state = self.state.borrow_mut().commit();','        if let Some(p)=n08_phases.as_deref_mut() {p.mark("world_commit");}\n        let state = self.state.borrow_mut().commit();\n        if let Some(p)=n08_phases.as_deref_mut() {p.mark("state_commit");}'),
('\n#[cfg(test)]\nmod tests;',helper+'\n#[cfg(test)]\nmod tests;')])
edit(execution,patches)
controller=iso/'crates/engine-runtime/src/native_session/advance_controller.rs'
edit(controller,[
('        if request.version != "native-advance-controller/1"','        let mut n08_phases=crate::native_execution::N08TickPhases::begin(request.advance.expected_tick);\n        if request.version != "native-advance-controller/1"'),
('        let sequence = advance.sequence;','        if let Some(p)=&mut n08_phases {p.mark("preflight");}\n        let sequence = advance.sequence;'),
('        let committed = self.advance(request.advance)?;','        let committed = self.advance(request.advance)?;\n        if let Some(p)=&mut n08_phases {p.mark("advance");}'),
('            let actors = execution.committed_animation_pose_requests(&request.actors)?;','            let actors = execution.committed_animation_pose_requests(&request.actors)?;\n            if let Some(p)=&mut n08_phases {p.mark("selection");}'),
('            Ok::<_, ExecutionError>((actors, pose))','            if let Some(p)=&mut n08_phases {p.mark("pose");}\n            Ok::<_, ExecutionError>((actors, pose))'),
('        Ok(receipt)','        if let Some(p)=&mut n08_phases {p.mark("receipt");p.emit("native-controller-phases/1",receipt.advance.next_tick);}\n        Ok(receipt)')])
contract=root/'docs/development/contracts/N08-NATIVE-TICK-PHASES.json';bind(contract);bind(__file__)
method=dict(identity='n08-native-tick-phases-build/1',productionChanged=False,createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),sourceCopies=copies,edits=edits,hashes=hashes,diagnosticTicks=[601,632],ordinaryBinarySha256=sha(root/'target/release/game-runtime.exe'),qualification='NOT_RUN');write(out/'method.json',method)
print(json.dumps(dict(out=str(out),phase='PREPARED')),flush=True)
runs=[]
commands=[['metadata','--locked','--offline','--format-version','1','--manifest-path',str(iso/'Cargo.toml')],['test','--locked','--offline','--release','--manifest-path',str(iso/'Cargo.toml'),'--target-dir',str(root/'target'),'-p','ai-game-runtime','--lib','native_session::','--','--test-threads=1'],['build','--locked','--offline','--release','--manifest-path',str(iso/'Cargo.toml'),'--target-dir',str(root/'target'),'-p','ai-game-runtime','--bin','game-runtime-tick-probe']]
for i,args in enumerate(commands):
    log=out/f'cargo-{i}.log'
    with log.open('w',encoding='utf-8') as f:completed=subprocess.run(['cargo',*args],cwd=root,stdout=f,stderr=subprocess.STDOUT,timeout=1200,creationflags=subprocess.CREATE_NO_WINDOW)
    text=log.read_text(encoding='utf-8');cases=re.findall(r'^test (native_session::\S+) \.\.\. (\S+)$',text,re.M)
    coverage=i!=1 or (len(cases)>10 and all(s=='ok' for _,s in cases) and re.search(r'test result: ok\. \d+ passed; 0 failed; 0 ignored;',text))
    status='PASS' if completed.returncode==0 and coverage else 'FAIL';runs.append(dict(command=['cargo',*args],status=status,exit=completed.returncode,log=str(log),logHash=sha(log),cases=cases))
    print(json.dumps(dict(out=str(out),stage=i,status=status,cases=len(cases))),flush=True)
    if status!='PASS':write(out/'failure.json',dict(runs=runs,method=str(out/'method.json')));raise RuntimeError('CARGO_STAGE_FAILED')
assert sha(root/'target/release/game-runtime.exe')==method['ordinaryBinarySha256']
assert sha(iso/'Cargo.lock')==sha(root/'Cargo.lock')
for p,h in hashes.items():assert sha(p)==h,p
for p,row in copies.items():assert sha(p)==next((e['sha256'] for e in edits if e['path']==p),row['sha256']),p
binary=out/'game-runtime.exe';shutil.copyfile(root/'target/release/game-runtime-tick-probe.exe',binary)
for p in copies:hashes[p]=sha(p)
hashes[str(out/'method.json')]=sha(out/'method.json')
ui=bind(root/'target/release/ui-runtime-v2.exe')
result=dict(identity='n08-studio-commit-clock-build/1',status='PASS',runs=runs,changedInputs=[],hashes=hashes,binaries={str(binary):sha(binary),str(ui):sha(ui)},scope='Isolated diagnostic Release runtime, actual native_session tests; unchanged UI2 binary reused. Ordinary workspace source and executable unchanged. Full qualification NOT_RUN.')
write(out/'result.json',result);print(json.dumps(dict(result=str(out/'result.json'))),flush=True)
