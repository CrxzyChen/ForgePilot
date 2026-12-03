"""Finalize post-close report snapshot, reusing unaffected typed tests by exact source delta."""
import json, pathlib, hashlib, shutil, subprocess, sys, time
ROOT=pathlib.Path(__file__).resolve().parents[2]
def h(p):return hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
def write(p,d):
 with pathlib.Path(p).open('x',encoding='utf-8') as f:json.dump(d,f,indent=2)
def main():
 previous=pathlib.Path(sys.argv[1]).resolve();assert previous.is_relative_to(ROOT/'artifacts/engine-functional/r18-player-commit-ledger')
 prior=json.loads((previous/'build-binding.json').read_text());assert prior['status']=='PASS_SCOPED_BUILD_AND_TESTS'
 assert all(h(p)==v for p,v in {**prior['sourceHashes'],**prior['protectedHashes']}.items())
 assert h(prior['testExecutable'])==prior['testExecutableSha256']
 mainpath=ROOT/'crates/player/src/main.rs';old=mainpath.read_text();new=(previous/'final-main.rs').read_text()
 needle='    retired?;\n    // Observe only after event dispatch has ended, while the renderer still'
 expected=old.replace(needle,'    retired?;\n    let commit_ledger_report = app.commit_ledger.as_ref().map(|ledger| ledger.report());\n    let commit_ledger_worker_closed = app.native_shutdown && app.native_worker.is_none();\n    // Observe only after event dispatch has ended, while the renderer still')
 expected=expected.replace('if let Some(ledger) = &app.commit_ledger { details["commitLedger"] = ledger.report(); }','if let Some(report) = &commit_ledger_report {\n            details["commitLedger"] = report.clone();\n            details["commitLedgerWorkerClosed"] = json!(commit_ledger_worker_closed);\n        }')
 expected=expected.replace('if let Some(ledger) = &app.commit_ledger { smoke["commitLedger"] = ledger.report(); }','if let Some(report) = &commit_ledger_report {\n            smoke["commitLedger"] = report.clone();\n            smoke["commitLedgerWorkerClosed"] = json!(commit_ledger_worker_closed);\n        }')
 assert expected==new and new!=old
 out=previous/'final';out.mkdir();cache=previous/'cargo-target';target=out/'cargo-target'
 inventory={str(p.relative_to(cache)):h(p) for p in cache.rglob('*') if p.is_file()};write(out/'cache-before.json',inventory)
 mainpath.write_text(new)
 sources={p:h(p) for p in prior['sourceHashes']};sources[str(pathlib.Path(__file__).resolve())]=h(__file__)
 write(out/'contract.json',dict(sourceHashes=sources,protected=prior['protectedHashes'],reuse=dict(path=str(previous/'build-binding.json'),sha256=h(previous/'build-binding.json'),cases=prior['cases'],unacceptedIgnored=prior['unacceptedIgnored'],scope='Exact only-main post-worker-close report materialization and closure flag change; ledger, worker, frame identity, all test bodies byte-identical. Final CLI and real window checks still required.')))
 print('COPY_FINAL_PRIVATE_CACHE',flush=True);shutil.copytree(cache,target,copy_function=shutil.copy2)
 assert all(h(target/p)==v for p,v in inventory.items())
 args=['cargo','build','--locked','--offline','--release','-p','ai-game-player','--bin','ai-game-player','--target-dir',str(target),'--message-format=json-render-diagnostics']
 start=time.monotonic()
 with (out/'build-stdout.txt').open('xb') as so,(out/'build-stderr.txt').open('xb') as se:
  child=subprocess.Popen(args,cwd=ROOT,stdout=so,stderr=se,creationflags=subprocess.CREATE_NO_WINDOW)
  write(out/'build-started.json',dict(command=args,pid=child.pid));print(json.dumps(dict(stage='final-build',pid=child.pid)),flush=True)
  code=child.wait(timeout=900)
 write(out/'build-outcome.json',dict(exitCode=code,seconds=time.monotonic()-start));assert code==0
 rows=[json.loads(s) for s in (out/'build-stdout.txt').read_text().splitlines()]
 assert [r['success'] for r in rows if r.get('reason')=='build-finished']==[True]
 exe=next(r['executable'] for r in rows if r.get('executable') and r['target']['name']=='ai-game-player');copied=out/'current-release-ai-game-player.exe';shutil.copy2(exe,copied)
 assert all(h(p)==v for p,v in {**sources,**prior['protectedHashes']}.items())
 assert all(h(cache/p)==v for p,v in inventory.items())
 write(out/'build-binding.json',dict(identity='r18-player-commit-ledger-final-build/1',status='PASS_PRIVATE_RELEASE_BUILD',executable=str(copied),executableSha256=h(copied),sourceHashes=sources,protectedHashes=prior['protectedHashes'],reusedTests=dict(path=str(previous/'build-binding.json'),sha256=h(previous/'build-binding.json'),cases=prior['cases'],unacceptedIgnored=prior['unacceptedIgnored']),qualification='NOT_RUN',formalAdmission=False))
 print(json.dumps(dict(status='PASS_PRIVATE_RELEASE_BUILD',path=str(out/'build-binding.json'))),flush=True)
if __name__=='__main__':main()
