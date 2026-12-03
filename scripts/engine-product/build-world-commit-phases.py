"""Refine existing exact native phases in an isolated, source-verified clone."""
from pathlib import Path
import datetime,hashlib,json,re,shutil,subprocess,tempfile
root=Path.cwd();base=root/'artifacts/engine-product/N08'
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
parent=base/'native-tick-phases-build-hlqqqcqw';old=read(parent/'method.json');receipt=read(parent/'result.json')
for p,h in old['hashes'].items():assert sha(p)==h,p
for p,h in receipt['hashes'].items():assert sha(p)==h,p
out=Path(tempfile.mkdtemp(prefix='world-commit-phases-build-',dir=base));iso=out/'isolated-root'
shutil.copytree(parent/'isolated-root',iso,ignore=shutil.ignore_patterns('target'))
edits=[]
def edit(relative,transform):
    p=iso/relative;before=p.read_text(encoding='utf-8');after=transform(before)
    assert after!=before;p.write_bytes(after.encode('utf-8'))
    edits.append(dict(path=str(p),source=str(parent/'isolated-root'/relative),beforeSha256=sha(parent/'isolated-root'/relative),sha256=sha(p)))
def replace(code,a,b):
    assert code.count(a)==1,a
    return code.replace(a,b)
edit('crates/engine-runtime/Cargo.toml',lambda s:replace(s,'game-runtime-tick-probe','game-runtime-world-probe'))
edit('crates/engine-runtime/src/native_execution.rs',lambda s:replace(s,'tick >= 600 && tick < 632','tick >= 600 && tick < 616'))

helper='''
// Isolated diagnostic, never compiled into the ordinary runtime.
struct N08CommitPhases { last: std::time::Instant, rows: Vec<(&'static str,f64)> }
impl N08CommitPhases {
    fn begin(tick:u64)->Option<Self> {
        (tick>=600 && tick<616 && std::env::args().any(|a|a=="--trace-compound-cost"))
            .then(||Self{last:std::time::Instant::now(),rows:Vec::with_capacity(12)})
    }
    fn mark(&mut self,name:&'static str){let now=std::time::Instant::now();self.rows.push((name,(now-self.last).as_secs_f64()*1000.));self.last=now;}
    fn emit(&self,tick:u64){eprintln!("{}",serde_json::json!({"version":"native-world-commit-phases/1","tick":tick,"records":self.rows}));}
}
'''
def world(s):
    first=s.index('    pub fn commit_selected_delta(');last=s.index('\n    fn finish_component_journal',first)
    body=s[first:last]
    body=replace(body,'        let transforms = self.stage_transforms2d(false)?;',
                 '        let mut n08=N08CommitPhases::begin(self.tick);\n        let transforms = self.stage_transforms2d(false)?;\n        if let Some(p)=&mut n08 {p.mark("transforms2d");}')
    for line,phase in [
        ('        let transforms3d = self.stage_transforms3d(false)?;','transforms3d'),
        ('        let spatial = self.stage_spatial2d(false, transforms.as_ref())?;','spatial2d'),
        ('        let spatial3d = self.stage_spatial3d(false, transforms3d.as_ref())?;','spatial3d'),
        ('        let object_metadata = self.commit_objects()?;','objects'),
        ('        let keys = self.finish_selected_component_journal(selection)?;','journal'),
        ('        self.publish_spatial3d(spatial3d);','publish-derived'),
    ]:body=replace(body,line,line+'\n        if let Some(p)=&mut n08 {p.mark("'+phase+'");}')
    body=replace(body,'        Ok(WorldDelta {','        let delta=WorldDelta {')
    body=replace(body,'        })\n    }','        };\n        if let Some(p)=&mut n08 {p.mark("project-components");p.emit(self.tick);}\n        Ok(delta)\n    }')
    return s[:first]+body+s[last:]+helper
edit('crates/engine-world/src/native_components.rs',world)
def animation(s):
    first=s.index('    pub(super) fn step_animation_clocks(');last=s.index('\npub(super) fn install',first) if '\npub(super) fn install'in s[first:] else s.index('\n}\n',first)
    body=s[first:last]
    body=replace(body,'        let mut world = self.world.borrow_mut();',
                 '        let mut world = self.world.borrow_mut();\n        let mut n08=super::N08TickPhases::begin(world.tick());')
    for line,phase in [
        ('        let (controller_writes, root_frames) =','admission-deformation'),
        ('        let action_writes =','controllers'),
        ('        let mut writes: Vec<_> =','actions'),
        ('        let events =','collect-clock-writes'),
        ('        if let Some(roots) = &driver.roots {','events'),
        ('        world.write_batch(writes).map_err(execution)?;','roots'),
        ('        world.end_system().map_err(execution)?;','write-batch'),
        ('        for event in events {','end-system'),
    ]:body=replace(body,line,'        if let Some(p)=&mut n08 {p.mark("'+phase+'");}\n'+line)
    body=replace(body,'        Ok(())','        if let Some(p)=&mut n08 {p.mark("publish-events");p.emit("native-animation-step-phases/1",world.tick()+1);}\n        Ok(())')
    return s[:first]+body+s[last:]
edit('crates/engine-runtime/src/native_execution/animation_clock.rs',animation)
hashes={str(Path(p).resolve()):h for p,h in old['hashes'].items()}
for p in [Path(__file__),parent/'result.json',parent/'method.json',root/'docs/development/contracts/N08-WORLD-COMMIT-PHASES.json']:
    hashes[str(p.resolve())]=sha(p)
ordinary=root/'target/release/game-runtime.exe';ordinary_hash=sha(ordinary)
method=dict(identity='n08-world-commit-phases-build/1',productionChanged=False,qualification='NOT_RUN',
            createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),hashes=hashes,edits=edits,
            generatedHashes={str(p):sha(p)for p in iso.rglob('*')if p.is_file()},
            scope='Exact prior native diagnostic clone; original production hashes all unchanged. Refine world commit and animation16ticks601..616. No gameplay/scheduling change.')
(out/'method.json').write_text(json.dumps(method,indent=2),encoding='utf-8')
print(json.dumps(dict(out=str(out),stage='FROZEN')),flush=True)
runs=[]
for stage,args in enumerate([
    ['test','--locked','--offline','--release','--manifest-path',str(iso/'Cargo.toml'),'--target-dir',str(root/'target'),'-p','ai-game-world','--lib','--','--test-threads=1'],
    ['test','--locked','--offline','--release','--manifest-path',str(iso/'Cargo.toml'),'--target-dir',str(root/'target'),'-p','ai-game-runtime','--lib','native_session::','--','--test-threads=1'],
    ['build','--locked','--offline','--release','--manifest-path',str(iso/'Cargo.toml'),'--target-dir',str(root/'target'),'-p','ai-game-runtime','--bin','game-runtime-world-probe'],
]):
    log=out/f'cargo-{stage}.log'
    with log.open('w',encoding='utf-8')as f:r=subprocess.run(['cargo',*args],stdout=f,stderr=subprocess.STDOUT,cwd=root,timeout=1200,creationflags=subprocess.CREATE_NO_WINDOW)
    text=log.read_text(encoding='utf-8');cases=re.findall(r'^test (\S+) \.\.\. (\S+)$',text,re.M)
    success=r.returncode==0 and(stage==2 or cases and all(x[1]=='ok'for x in cases)and '0 failed; 0 ignored;'in text)
    runs.append(dict(command=['cargo',*args],exit=r.returncode,status='PASS'if success else'FAIL',log=str(log),sha256=sha(log),cases=cases))
    (out/'runs.json').write_text(json.dumps(runs,indent=2),encoding='utf-8')
    print(json.dumps(dict(stage=stage,status=runs[-1]['status'],cases=len(cases))),flush=True)
    assert success,text[-5000:]
assert sha(ordinary)==ordinary_hash
for p,h in hashes.items():assert sha(p)==h,p
binary=out/'game-runtime.exe';shutil.copyfile(root/'target/release/game-runtime-world-probe.exe',binary)
result=dict(identity='n08-world-commit-phases-build/1',status='PASS',productionChanged=False,qualification='NOT_RUN',
            binary=str(binary),binarySha256=sha(binary),runs=runs,hashes={**hashes,str(out/'method.json'):sha(out/'method.json')})
(out/'result.json').write_text(json.dumps(result,indent=2),encoding='utf-8')
print(json.dumps(dict(result=str(out/'result.json'))),flush=True)
