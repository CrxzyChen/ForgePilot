"""Current private Release build, with byte-bound cache reuse and original preservation."""
import hashlib,json,os,shutil,subprocess,sys,time
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
BASE=Path(sys.argv[1]).resolve()
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8-sig'))
def sha(p):
 with Path(p).open('rb') as stream:return hashlib.file_digest(stream,'sha256').hexdigest()
def write(p,value):
 with Path(p).open('x',encoding='utf-8') as stream:json.dump(value,stream,indent=2)
spec=read(BASE/'contract.json');assert spec['identity']=='r16-player-source-readmission/1' and spec['status']=='FROZEN_BEFORE_BUILD'
assert sha(spec['prior'])==spec['priorSha256'];prior=read(spec['prior'])
source=Path(spec['cacheSource']).resolve();target=Path(spec['target']).resolve()
assert source==Path(prior['cargoOutputExecutable']).parent.parent
assert target==BASE/'cargo-target' and BASE.is_relative_to(ROOT/'artifacts') and not target.exists()
assert spec['versions']['rustc']==subprocess.check_output(['rustc','-Vv'],text=True).strip()==prior['versions']['rustc']
for p,h in {**spec['sourceHashes'],**spec['protectedHashes']}.items():assert sha(p)==h,p
for k,h in spec['compileEnvironmentHashes'].items():assert (None if os.environ.get(k) is None else hashlib.sha256(os.environ[k].encode()).hexdigest())==h,k
cache={str(p.relative_to(source)):sha(p) for p in source.rglob('*') if p.is_file()}
write(BASE/'cache-inputs.json',{'source':str(source),'hashes':cache})
shutil.copytree(source,target,copy_function=shutil.copy2)
assert all(sha(target/p)==h for p,h in cache.items())
started=time.time_ns()
with (BASE/'cargo.jsonl').open('xb') as stdout,(BASE/'cargo-stderr.txt').open('xb') as stderr:
 process=subprocess.Popen(spec['command'],cwd=ROOT,stdout=stdout,stderr=stderr,creationflags=subprocess.CREATE_NO_WINDOW)
 write(BASE/'build-started.json',{'pid':process.pid,'startedUnixNs':str(started),'command':spec['command']})
 print(json.dumps({'phase':'BUILD_RUNNING','pid':process.pid,'out':str(BASE)}),flush=True)
 code=process.wait()
write(BASE/'build-outcome.json',{'exitCode':code,'elapsedSeconds':(time.time_ns()-started)/1e9});assert code==0,str(BASE/'cargo-stderr.txt')
rows=[json.loads(line) for line in (BASE/'cargo.jsonl').read_text(encoding='utf-8').splitlines()]
assert [r['success'] for r in rows if r.get('reason')=='build-finished']==[True]
players=[r for r in rows if r.get('reason')=='compiler-artifact' and r['target']['name']=='ai-game-player' and r.get('executable')];assert len(players)==1
player=players[0];assert not player['fresh'] and not player['profile']['test'] and player['profile']['opt_level']=='3'
assert not player['profile']['debug_assertions'] and not player['profile']['overflow_checks']
assert Path(player['executable']).resolve()==target/'release/ai-game-player.exe'
for p,h in {**spec['sourceHashes'],**spec['protectedHashes']}.items():assert sha(p)==h,p
assert all(sha(source/p)==h for p,h in cache.items()),'PRIOR_CACHE_CHANGED'
binary=BASE/'current-release-player.exe';shutil.copyfile(player['executable'],binary)
binding={'identity':spec['identity'],'status':'PASS_CURRENT_PRIVATE_RELEASE_BUILD_ONLY','executable':str(binary),'executableSha256':sha(binary),'cargoOutputExecutable':player['executable'],'compilerProfile':player['profile'],'features':player['features'],'sourceHashes':spec['sourceHashes'],'protectedHashes':spec['protectedHashes'],'versions':spec['versions'],'command':spec['command'],'changedSources':spec['changedSources'],'cacheInventory':str(BASE/'cache-inputs.json'),'cacheInventorySha256':sha(BASE/'cache-inputs.json'),'freshCompilerArtifacts':sum(r.get('reason')=='compiler-artifact' and not r['fresh'] for r in rows),'reusedCompilerArtifacts':sum(r.get('reason')=='compiler-artifact' and r['fresh'] for r in rows),'productSourceChanged':spec['productSourceChanged'],'productEditedThisStage':False,'qualification':'NOT_RUN','formalAdmission':False,'scope':'Current private Release Player; independently copied byte-verified cache reuse, current source inventory, no original cache/binary changes; compilation is not runtime acceptance.'}
write(BASE/'build-binding.json',binding);print(json.dumps({'path':str(BASE/'build-binding.json'),'sha256':sha(binary),'fresh':binding['freshCompilerArtifacts'],'reused':binding['reusedCompilerArtifacts']}),flush=True)
