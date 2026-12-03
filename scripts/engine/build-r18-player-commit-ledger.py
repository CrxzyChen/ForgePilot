"""Private current Player build and targeted commit/frontier regressions."""
import json, pathlib, hashlib, shutil, subprocess, time, sys
ROOT=pathlib.Path(__file__).resolve().parents[2]
h=lambda p:hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
def write(p,d):
 with pathlib.Path(p).open('x',encoding='utf-8') as f:json.dump(d,f,indent=2)
def main():
 out=pathlib.Path(sys.argv[1]).resolve();assert out.is_relative_to(ROOT/'artifacts/engine-functional/r18-player-commit-ledger')
 prior_path=ROOT/'artifacts/engine-functional/r18-player-profile-window/work-5feslds7/final/build-binding.json'
 prior=json.loads(prior_path.read_text());cache=prior_path.parent/'cargo-target';target=out/'cargo-target'
 assert not target.exists()
 sources={p:h(p) for p in prior['sourceHashes']}
 for p in ['crates/player/src/commit_ledger.rs','crates/player/src/native_player_worker_save_test.rs',__file__,'docs/testing/R18-PLAYER-COMMIT-LEDGER-v1.json']:sources[str(pathlib.Path(p).resolve())]=h(p)
 protected={**prior['protectedHashes'],prior['executable']:prior['executableSha256']}
 assert all(h(p)==v for p,v in protected.items())
 inventory={str(p.relative_to(cache)):h(p) for p in cache.rglob('*') if p.is_file()}
 write(out/'build-contract.json',dict(sources=sources,protected=protected,cache=str(cache),target=str(target),previousBinding=dict(path=str(prior_path),sha256=h(prior_path))))
 write(out/'cache-before.json',inventory)
 print('COPY_PRIVATE_CACHE',flush=True);shutil.copytree(cache,target,copy_function=shutil.copy2)
 assert all(h(target/p)==v for p,v in inventory.items())
 def run(name,args,timeout=900):
  start=time.monotonic()
  with (out/(name+'-stdout.txt')).open('xb') as so,(out/(name+'-stderr.txt')).open('xb') as se:
   child=subprocess.Popen(args,cwd=ROOT,stdout=so,stderr=se,creationflags=subprocess.CREATE_NO_WINDOW)
   write(out/(name+'-started.json'),dict(command=args,pid=child.pid));print(json.dumps(dict(stage=name,pid=child.pid)),flush=True)
   code=child.wait(timeout=timeout)
  write(out/(name+'-outcome.json'),dict(exitCode=code,seconds=time.monotonic()-start));assert code==0,name
  return (out/(name+'-stdout.txt')).read_text()
 args=['--locked','--offline','--release','-p','ai-game-player','--bin','ai-game-player','--target-dir',str(target),'--message-format=json-render-diagnostics']
 rows=[json.loads(s) for s in run('build',['cargo','build',*args]).splitlines()]
 assert [r['success'] for r in rows if r.get('reason')=='build-finished']==[True]
 exe=next(r['executable'] for r in rows if r.get('executable') and r['target']['name']=='ai-game-player')
 copied=out/'current-release-ai-game-player.exe';shutil.copy2(exe,copied)
 rows=[json.loads(s) for s in run('test-build',['cargo','test',*args,'--no-run']).splitlines()]
 test=next(r['executable'] for r in rows if r.get('executable') and r['profile']['test'])
 cases=[]
 for name,pattern in [('ledger','commit_ledger::tests::'),('cpu','complete_frame_profile::tests::'),('worker-cost','worker_cost_profile::tests::'),('worker','native_player_worker::')]:
  text=run('test-'+name,[test,pattern,'--nocapture','--test-threads=1'],120)
  assert 'test result: ok.' in text and '0 failed; 0 ignored;' in text and 'running 0 tests' not in text
  cases.extend(line.split(' ... ')[0][5:] for line in text.splitlines() if line.startswith('test ') and line.endswith(' ... ok'))
 assert len(cases)==len(set(cases))
 assert all(h(p)==v for p,v in {**sources,**protected}.items())
 assert all(h(cache/p)==v for p,v in inventory.items())
 write(out/'build-binding.json',dict(identity='r18-player-commit-ledger-build/1',status='PASS_TARGETED_BUILD_AND_TESTS',executable=str(copied),executableSha256=h(copied),sourceHashes=sources,protectedHashes=protected,testExecutable=test,testExecutableSha256=h(test),cases=cases,qualification='NOT_RUN',formalAdmission=False))
 print(json.dumps(dict(status='PASS_TARGETED_BUILD_AND_TESTS',cases=len(cases),path=str(out/'build-binding.json'))),flush=True)
if __name__=='__main__':main()
