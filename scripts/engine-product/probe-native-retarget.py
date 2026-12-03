"""Isolated, paired animation microprobe; never a production qualification."""
from pathlib import Path
import datetime,hashlib,json,re,shutil,subprocess,tempfile
root=Path.cwd();base=root/'artifacts/engine-product/N08'
out=Path(tempfile.mkdtemp(prefix='native-retarget-probe-',dir=base));iso=out/'workspace'
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
sources={}
def bind(p):p=Path(p).resolve();sources[str(p)]=sha(p);return p
def write(p,value):p.parent.mkdir(parents=True,exist_ok=True);p.write_text(json.dumps(value,indent=2),encoding='utf-8')
original=root/'crates/animation';target=iso/'animation';shutil.copytree(original,target)
for p in original.rglob('*'):
    if p.is_file():bind(p)
manifest=bind(root/'Cargo.toml');lock=bind(root/'Cargo.lock');bind(__file__)
text=manifest.read_text(encoding='utf-8');start=text.index('[workspace.package]');end=text.index('# Keep application code')
(iso/'Cargo.toml').write_text('[workspace]\nresolver="2"\nmembers=["animation"]\n'+text[start:end],encoding='utf-8')
shutil.copyfile(lock,iso/'Cargo.lock')
fixture=bind(base/'studio-engine-profile-prepared-zBGuju/fixture/mixed/animations/controllers.json')
shutil.copyfile(fixture,target/'src/n08-controllers.json')
probe=bind(root/'scripts/engine-product/native-retarget-probe.rs')
shutil.copyfile(probe,target/'src/n08_retarget_probe.rs')
p=target/'src/controller_constraints.rs';p.write_bytes(p.read_bytes()+b'\n#[cfg(test)]\n#[path="n08_retarget_probe.rs"]\nmod n08_retarget_probe;\n')
contract=dict(identity='n08-native-retarget-probe/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),productionChanged=False,qualification='NOT_RUN',sources=sources,
    baseline='Original ConstraintProgram::constrain, exact source profile and skeleton validation retained',candidate='Experimental last-entry retarget reuse owned by a single profile; exact sampled source bone bits/presence, independent IK on every actor; no production edits',
    scope='Isolated Release paired microprobe using ordinary neutral fixture profiles, 120 synthetic Ticks x32 independent IK targets, alternating execution order; not ordinary window latency or actual recorded Tick inputs',
    criterion='Exact original source membership/pose bits for every result; report signed paired timings and counts; >=15% aggregate constraint saving needed to justify a later ordinary-path candidate',
    sourcesCopied={str(p):sha(p) for p in iso.rglob('*') if p.is_file()})
write(out/'contract.json',contract);print(json.dumps(dict(out=str(out),stage='FROZEN')),flush=True)
log=out/'cargo.log'
cmd=['cargo','test','--offline','--release','--manifest-path',str(iso/'Cargo.toml'),'--target-dir',str(root/'target'),'-p','ai-game-animation','--lib','n08_retarget_probe','--','--nocapture','--test-threads=1']
with log.open('w',encoding='utf-8') as f:run=subprocess.run(cmd,cwd=root,stdout=f,stderr=subprocess.STDOUT,timeout=600,creationflags=subprocess.CREATE_NO_WINDOW)
text=log.read_text(encoding='utf-8');match=re.search(r'N08_RETARGET_JSON:(\{[^\n]+\})',text)
assert run.returncode==0 and '1 passed; 0 failed; 0 ignored;' in text and match,text[-4000:]
data=json.loads(match[1]);assert data['samples']==120 and data['actors']==32 and data['comparisons']==7680 and data['hits']==3720 and data['misses']==120
for p,h in sources.items():assert sha(p)==h,p
result=dict(identity='n08-native-retarget-probe-result/1',status='PASS',productionChanged=False,qualification='NOT_RUN',contract=str(out/'contract.json'),command=cmd,data=data,
    hashes={**sources,str(out/'contract.json'):sha(out/'contract.json'),str(log):sha(log),str(iso/'Cargo.lock'):sha(iso/'Cargo.lock')})
write(out/'result.json',result);print(json.dumps(dict(result=str(out/'result.json'),data=data)),flush=True)
