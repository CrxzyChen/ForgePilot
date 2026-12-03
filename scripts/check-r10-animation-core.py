"""Headless shared animation core and current Player integration evidence."""
import hashlib,json,os,subprocess,sys,tempfile
from pathlib import Path
root=Path.cwd()
base=root/'artifacts/r10-animation-core-v1';base.mkdir(parents=True,exist_ok=True)
out=Path(tempfile.mkdtemp(prefix='run-',dir=base))
fixture=Path(sys.argv[1]).resolve()
paths=[root/'Cargo.toml',root/'Cargo.lock',Path(__file__),fixture,root/'docs/testing/R10-ANIMATION-CORE-v1.json',root/'scripts/r10/animation-core-fixture.ts']
paths += [p for p in (root/'crates/animation').rglob('*') if p.is_file()]
paths += list((root/'crates/player/src').rglob('*.rs'))
digest=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
hashes=lambda:{str(p):digest(p) for p in paths}
before=hashes();report={'status':'FAIL','qualification':'NOT_RUN','hashes':before}
try:
    env={**os.environ,'R10_ANIMATION_CORE_FIXTURE':str(fixture)}
    commands=[('core',['cargo','test','--locked','-p','ai-game-animation','--','--include-ignored','--nocapture']),
              ('dependencies',['cargo','tree','--locked','-p','ai-game-animation','--edges','normal','--prefix','none']),
              ('playback',[sys.executable,'-X','utf8','scripts/check-r10-animation-playback.py','artifacts/r10-animation-playback-input-v1/fixture.json']),
              ('nonblocking',[sys.executable,'-X','utf8','scripts/check-r10-animation-nonblocking.py','artifacts/r10-animation-fixture-FGuMvc','artifacts/r10-animation-playback-input-v1/fixture.json'])]
    for name,cmd in commands:
        p=subprocess.run(cmd,env=env,capture_output=True,text=True,encoding='utf-8',timeout=900)
        (out/f'{name}.log').write_text(p.stdout+'\n'+p.stderr,encoding='utf-8')
        assert p.returncode==0,p.stdout[-2000:]+p.stderr[-2000:]
        if name=='core':assert '2 passed; 0 failed' in p.stdout
        if name=='dependencies':
            for forbidden in ['wgpu ','winit ','rquickjs ','rodio ','ai-game-player ']:assert forbidden not in p.stdout
            report['dependencyTree']=p.stdout
        if name in ['playback','nonblocking']:
            result=json.loads(p.stdout.strip().splitlines()[-1]);assert result['status']=='PASS'
            report[name]=result
    assert hashes()==before,'Sources changed during run'
    report['status']='PASS'
except Exception as error:report['error']=str(error)
finally:
    (out/'result.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
    print(json.dumps({'status':report['status'],'output':str(out),'error':report.get('error')}))
sys.exit(0 if report['status']=='PASS' else 1)
