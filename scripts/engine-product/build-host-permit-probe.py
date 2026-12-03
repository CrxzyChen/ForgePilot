"""Compile only the existing native schedule port/core with opt-in timestamps."""
from pathlib import Path
import datetime,hashlib,json,re,shutil,subprocess,tempfile
root=Path.cwd();base=root/'artifacts/engine-product/N08';out=Path(tempfile.mkdtemp(prefix='host-permit-probe-',dir=base));src=out/'src';src.mkdir();hashes={};edits=[]
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
def bind(p):p=Path(p).resolve();hashes[str(p)]=sha(p);return p
def write(name,r):(out/name).write_text(json.dumps(r,indent=2),encoding='utf-8')
sources={}
for relative,dest in [('src/host_schedule.rs','host_schedule.rs'),('src/bin/native-runtime/host_schedule_port.rs','host_schedule_port.rs'),('src/bin/native-runtime/host_schedule_port/wait.rs','host_schedule_port/wait.rs')]:
    p=bind(root/'crates/engine-runtime'/relative);q=src/dest;q.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(p,q);sources[str(q)]=dict(source=str(p),sha256=sha(p))
game=bind(root/'crates/engine-runtime/src/bin/game-runtime.rs');text=game.read_text(encoding='utf-8');start=text.index('fn read_frame(');end=text.index('\nconst REPLY_BUFFER_BYTES',start);framing=text[start:end]
(src/'main.rs').write_text('extern crate self as ai_game_runtime;\npub mod host_schedule;\nmod host_schedule_port;\nuse std::io::{self,BufRead,Read};\n'+framing+'\nfn main()->io::Result<()> {host_schedule_port::serve()}\n',encoding='utf-8')
p=src/'host_schedule.rs';p.write_bytes(p.read_bytes()+b'\nimpl HostSchedule { pub(crate) fn observed_due(&self)->i128 {(self.frontier+self.period).max(self.yield_until)} }\n')
p=src/'host_schedule_port.rs';code=p.read_text(encoding='utf-8')
def replace(a,b):
    global code
    assert code.count(a)==1,a
    code=code.replace(a,b);edits.append(dict(before=a,after=b))
replace('    let origin = Instant::now();','    let n08_trace = std::env::args().any(|a|a=="--trace-host-permits");\n    let mut n08_wait: Option<serde_json::Value> = None;\n    let origin = Instant::now();')
replace('            Decision::Tick => {','            Decision::Tick => {\n                let n08_due=if n08_trace {core.observed_due()}else{0};')
tick='json!({"version":VERSION,"status":"tick","epoch":epoch,"permit":permit})'
replace(tick,'{let mut value='+tick+';if n08_trace {value["trace"]=json!({"version":"n08-host-permit/1","atNs":now().to_string(),"dueNs":n08_due.to_string(),"decisionNs":time.to_string(),"wait":n08_wait.take()});}value}')
replace('        let request = match wait::receive(&receive, timeout) {','''        let n08_wait_start=if n08_trace {now()}else{0};
        let n08_received=wait::receive(&receive, timeout);
        if n08_trace {n08_wait=Some(json!({"startNs":n08_wait_start.to_string(),"endNs":now().to_string(),"requestedNs":timeout.map(|d|d.as_nanos().to_string()),"timeout":matches!(&n08_received,Err(mpsc::RecvTimeoutError::Timeout))}));}
        let request = match n08_received {''')
ack='json!({"version":VERSION,"status":"ack","id":last_id,"error":result.err(),"paused":core.paused(),"overloaded":core.overloaded()})'
replace(ack,'{let mut value='+ack+';if n08_trace {value["trace"]=json!({"version":"n08-host-permit/1","atNs":now().to_string(),"handledNs":time.to_string()});}value}')
p.write_bytes(code.encode('utf-8'))
manifest='''[package]
name="n08-host-permit-probe"
version="0.0.0"
edition="2024"
[workspace]
[dependencies]
serde={version="1.0",features=["derive"]}
serde_json={version="1.0",features=["float_roundtrip"]}
[profile.release]
lto="thin"
codegen-units=1
strip="symbols"
'''
(out/'Cargo.toml').write_text(manifest,encoding='utf-8');shutil.copyfile(bind(root/'Cargo.lock'),out/'Cargo.lock');bind(__file__)
write('method.json',dict(identity='n08-host-permit-probe-build/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),productionChanged=False,qualification='NOT_RUN',hashes=hashes,sources=sources,edits=edits,
    scope='Only original pure HostSchedule and OS wait/port copied; no world or guest. Read-only due getter and opt-in timestamp fields, same decisions/requests/ordered output. Normal game runtime remains original binary.',
    framingSource=dict(path=str(game),text=framing),generatedHashes={str(p):sha(p) for p in out.rglob('*') if p.is_file()}))
print(json.dumps(dict(out=str(out),stage='FROZEN')),flush=True)
runs=[]
for i,cmd in enumerate([['cargo','test','--offline','--release','--manifest-path',str(out/'Cargo.toml'),'--target-dir',str(root/'target'),'--','--test-threads=1'],['cargo','build','--locked','--offline','--release','--manifest-path',str(out/'Cargo.toml'),'--target-dir',str(root/'target')]]):
    log=out/f'cargo-{i}.log'
    with log.open('w',encoding='utf-8') as f:r=subprocess.run(cmd,cwd=root,stdout=f,stderr=subprocess.STDOUT,timeout=300,creationflags=subprocess.CREATE_NO_WINDOW)
    text=log.read_text(encoding='utf-8');cases=re.findall(r'^test (\S+) \.\.\. (\S+)$',text,re.M);assert r.returncode==0,text[-4000:]
    if i==0:
        expected={name for s in sources.values() for name in re.findall(r'#\[test\]\s+fn (\w+)\(',Path(s['source']).read_text(encoding='utf-8'))}
        assert len(cases)==len(expected)==8 and {n.split('::')[-1] for n,_ in cases}==expected and all(s=='ok' for _,s in cases) and '0 failed; 0 ignored;' in text
    runs.append(dict(command=cmd,exit=r.returncode,log=str(log),sha256=sha(log),cases=cases));print(json.dumps(dict(stage=i,cases=len(cases),status='PASS')),flush=True)
binary=out/'game-runtime.exe';shutil.copyfile(root/'target/release/n08-host-permit-probe.exe',binary)
for p,h in hashes.items():assert sha(p)==h,p
write('result.json',dict(identity='n08-host-permit-probe-build/1',status='PASS',productionChanged=False,qualification='NOT_RUN',binary=str(binary),binarySha256=sha(binary),runs=runs,hashes={**hashes,str(out/'method.json'):sha(out/'method.json'),str(out/'Cargo.lock'):sha(out/'Cargo.lock')}))
print(json.dumps(dict(result=str(out/'result.json'))),flush=True)
