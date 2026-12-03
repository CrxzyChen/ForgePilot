"""Compiled native clock SDK, transactional library checks and real process continuation."""
import copy,hashlib,json,os,subprocess,sys,tempfile
from pathlib import Path
root=Path.cwd();base=root/'artifacts/r10-native-animation-clock-v1';base.mkdir(parents=True,exist_ok=True)
out=Path(tempfile.mkdtemp(prefix='run-',dir=base))
source=json.loads((root/'fixtures/engine/runtime/animation-clock-source.json').read_text())
paths=[root/'Cargo.toml',root/'Cargo.lock',Path(__file__),root/'docs/testing/R10-NATIVE-ANIMATION-CLOCK-v1.json']
for folder in ['crates/engine-runtime','crates/animation']:
    paths += [p for p in (root/folder).rglob('*') if p.is_file()]
digest=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
hashes=lambda:{str(p):digest(p) for p in paths}
before=hashes();report={'status':'FAIL','qualification':'NOT_RUN','hashes':before};processes=[]
try:
    reused = Path(sys.argv[1]) if len(sys.argv)>1 else None
    if reused:
        previous=json.loads((reused/'result.json').read_text())
        assert {k:v for k,v in previous['hashes'].items() if k!=str(Path(__file__))}=={k:v for k,v in before.items() if k!=str(Path(__file__))},'Reused source identity differs'
        assert digest(Path(previous['binary']['path']))==previous['binary']['sha256']
        report['reusedChecks']=str(reused)
    for name,cmd in [('tests',['cargo','test','--locked','-p','ai-game-runtime','--','--nocapture']),('build',['cargo','build','--locked','-p','ai-game-runtime','--bin','game-runtime'])]:
        if reused:
            log=(reused/f'{name}.log').read_text(encoding='utf-8')
            assert 'Finished' in log and 'error:' not in log
            (out/f'{name}.log').write_text(log,encoding='utf-8')
            continue
        run=subprocess.run(cmd,capture_output=True,text=True,encoding='utf-8',timeout=900)
        (out/f'{name}.log').write_text(run.stdout+'\n'+run.stderr,encoding='utf-8')
        assert run.returncode==0,run.stdout[-2500:]+run.stderr[-2000:]
        if name=='tests':
            for test in ['animation_clock_controls_checkpoint_continuation_and_source_identity','animation_clock_failed_tick_discards_commands_and_state','animation_clock_permissions_scope_budget_and_invalid_commands','animation_clock_source_requires_exact_binding_and_valid_project_revision']:
                assert f'{test} ... ok' in run.stdout
    binary=root/'target/debug/game-runtime.exe';report['binary']={'path':str(binary),'sha256':digest(binary)}
    def start():
        p=subprocess.Popen([str(binary)],stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True,encoding='utf-8',creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
        processes.append(p);return p
    transcript=[]
    def call(p,cmd,ok=True):
        p.stdin.write(json.dumps({'protocol':'native-session/6','command':cmd})+'\n');p.stdin.flush()
        value=json.loads(p.stdout.readline());transcript.append({'pid':p.pid,'command':cmd,'reply':value})
        assert value['ok']==ok,value
        return value['result'] if ok else value['error']
    def advance(p,identity,tick,count,sequence):
        for offset in range(0,count,5):
            size=min(5,count-offset)
            r=call(p,{'op':'advance','request':{'protocol':'native-session/6',**{k:identity[k] for k in ['session','revision']},'sequence':sequence+offset//5,'expected_tick':tick+offset,'ticks':size,'inputs':[[] for _ in range(size)]}})
            assert r['failure'] is None,r
        return r
    def checkpoint(p,i):return call(p,{'op':'checkpoint',**{k:i[k] for k in ['session','revision']}})
    writer=start();opened=call(writer,source);advance(writer,opened,0,5,0);saved=checkpoint(writer,opened)
    advance(writer,opened,5,20,1);expected=checkpoint(writer,opened)
    writer.stdin.close();assert writer.wait(timeout=15)==0
    reader=start();restore={k:source[k] for k in ['animation','input_actions','project_revision','registry','modules','systems']};restore.update(op='restore',checkpoint=saved)
    resumed=call(reader,restore);assert resumed['session']!=opened['session'];advance(reader,resumed,5,20,0);assert checkpoint(reader,resumed)==expected
    invalid=copy.deepcopy(restore);invalid['expected_session']=resumed['session'];invalid['expected_revision']=resumed['revision'];invalid['checkpoint']['components'][0][1]['value']['speedDenominator']=0
    assert call(reader,invalid,False)['code']=='SDK_ANIMATION_STATE_INVALID'
    assert checkpoint(reader,resumed)==expected
    reader.stdin.close();assert reader.wait(timeout=15)==0
    (out/'transcript.json').write_text(json.dumps(transcript,indent=2),encoding='utf-8')
    report['continuation']={'writerPid':writer.pid,'readerPid':reader.pid,'saveTick':5,'continuedTicks':20,'exactCheckpoint':True,'failedRestorePreservesLiveWorld':True}
    assert hashes()==before,'Sources changed during run';assert digest(binary)==report['binary']['sha256']
    report['status']='PASS'
except Exception as error:report['error']=str(error)
finally:
    if 'transcript' in locals():
        (out/'transcript.json').write_text(json.dumps(transcript,indent=2),encoding='utf-8')
    for p in processes:
        if p.poll() is None:p.kill();p.wait()
    (out/'result.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
    print(json.dumps({'status':report['status'],'output':str(out),'error':report.get('error')}))
sys.exit(0 if report['status']=='PASS' else 1)
