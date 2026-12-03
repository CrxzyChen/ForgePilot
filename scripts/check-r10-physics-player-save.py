import hashlib, json, re, subprocess, os
from pathlib import Path
from tempfile import mkdtemp
root=Path.cwd(); base=root/'artifacts/r10-physics-player-save-v1';base.mkdir(parents=True,exist_ok=True)
out=Path(mkdtemp(prefix='run-',dir=base))
paths=[Path('Cargo.toml'),Path('Cargo.lock'),Path(__file__).relative_to(root),Path('docs/testing/R10-PHYSICS-PLAYER-SAVE-v1.json'),Path('docs/testing/R10-PHYSICS-PLAYER-PROCESS-v1.json')]
paths += [p for p in Path('crates').rglob('*') if p.is_file()]
paths += [p for d in ['third-party/rapier2d','third-party/rapier3d'] for p in Path(d).rglob('*') if p.is_file()]
def hashes():return {str(p):hashlib.sha256(p.read_bytes()).hexdigest() for p in paths}
before=hashes()
command=['cargo','test','--locked','-p','ai-game-player','--bin','ai-game-player','native_player::']
environment=os.environ.copy();environment['R10_PHYSICS_PLAYER_EVIDENCE_DIR']=str(out)
environment.pop('R10_PHYSICS_PLAYER_ACTOR',None);environment.pop('R10_PHYSICS_PLAYER_ROOT',None)
environment.pop('R10_PHYSICS_PLAYER_FIXTURE',None);environment.pop('R10_PHYSICS_PLAYER_SAVE_TICK',None)
result=subprocess.run(command,capture_output=True,text=True,encoding='utf-8',timeout=600,env=environment)
log=result.stdout+'\n'+result.stderr;(out/'tests.log').write_text(log,encoding='utf-8')
expected=['native_player_physics_save_new_process','native_player_physics_save_restores_solver_and_presentation','native_player_physics_mailbox_save_load_and_retry','native_player_save_physics_tick_updates_projection_but_preserves_slot','native_player_save_restores_state_and_presentation','native_player_save_failures_preserve_world_and_slot']
summary=re.search(r'test result: ok. (25) passed; 0 failed; 1 ignored;',result.stdout)
ignored='native_player::scenes::tests::player_scenes_exported_package_actor'
ignored_ok=ignored+' ... ignored, requires an exported package' in result.stdout
passed=result.returncode==0 and summary is not None and ignored_ok and all(name+' ... ok' in result.stdout for name in expected) and before==hashes()
processes={}
for dimension in ['2d','3d']:
    path=out/dimension/'processes.json'
    rows=json.loads(path.read_text()) if path.is_file() else []
    passed=passed and len(rows)==2 and [row['stage'] for row in rows]==['writer','reader'] and len({row['pid'] for row in rows})==2 and all(row['exitCode']==0 for row in rows)
    processes[dimension]={'processes':rows,'artifacts':{p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in (out/dimension).glob('*') if p.is_file()}}
(out/'result.json').write_text(json.dumps({'status':'PASS' if passed else 'FAIL','qualification':'NOT_RUN','command':command,'exitCode':result.returncode,'passed':int(summary[1]) if summary else None,'ignored':[ignored],'hashes':before,'processes':processes,'logHash':hashlib.sha256(log.encode()).hexdigest(),'boundary':'Embedded Player regressions and two-dimensional writer/reader test processes; no window or installed release qualification.'},indent=2),encoding='utf-8')
print(('PASS' if passed else 'FAIL')+' physical Player save '+str(out))
if not passed: print(log[-7000:]); raise SystemExit(1)
