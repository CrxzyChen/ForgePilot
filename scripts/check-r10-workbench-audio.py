import hashlib, json, os, shutil, subprocess, sys, tempfile
from pathlib import Path
root=Path.cwd();base=root/'artifacts/r10-workbench-audio-v1';base.mkdir(parents=True,exist_ok=True)
out=Path(tempfile.mkdtemp(prefix='run-',dir=base));app=out/'app';project=out/'project'
shutil.copytree(root/'artifacts/r10-native-audio-window-v1/run-KyZwPN/empty-2d',project)
shutil.copytree(root/'templates',app/'templates');shutil.copy2(root/'package.json',app/'package.json')
(app/'target/debug').mkdir(parents=True);(app/'bin').mkdir()
for name in ['kernelctl','ai-game-player','game-runtime','studio-compute-guard','game-runtime']:
    shutil.copy2(root/f'target/debug/{name}.exe',app/f'target/debug/{name}.exe')
shutil.copy2(root/'target/debug/kernelctl.exe',app/'bin/kernelctl.exe')
paths=[Path(__file__),root/'docs/design/R10-STUDIO-AUDIO-BRIDGE.md',root/'scripts/build-electron.mjs',root/'package.json',root/'package-lock.json']
paths += [p for p in (root/'studio').rglob('*') if p.is_file()]
paths += list((app/'target/debug').glob('*.exe'))
digest=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
hashes=lambda:{str(p):digest(p) for p in paths}
before=hashes();report={'status':'FAIL','qualification':'NOT_RUN','hashes':before}
def run(name,args,env):
    p=subprocess.run(args,cwd=root,env=env,capture_output=True,text=True,encoding='utf-8',timeout=240,creationflags=subprocess.CREATE_NO_WINDOW)
    (out/f'{name}.log').write_text(p.stdout+'\n'+p.stderr,encoding='utf-8')
    assert p.returncode==0,p.stdout[-1800:]+p.stderr[-1800:]
try:
    env={**os.environ,'AIGAME_STUDIO_BUILD_OUTPUT':str(app/'dist/electron')}
    run('build',['node','scripts/build-electron.mjs'],env)
    config=out/'config.json';config.write_text(json.dumps({'mode':'native-audio','output':str(out)}))
    executable=subprocess.check_output(['node','-p',"require('electron')"],text=True).strip()
    env={**os.environ,'AIGAME_STUDIO_ROOT':str(app),'AIGAME_STUDIO_USER_DATA':str(out/'user-data'),'AIGAME_STUDIO_R9_GATE_PROJECT':str(project),'AIGAME_STUDIO_R9_GATE_CONFIG':str(config)}
    env.pop('ELECTRON_RUN_AS_NODE',None)
    run('studio',[executable,str(app/'dist/electron/main/main.js')],env)
    report['workbench']=json.loads((out/'workbench.json').read_text(encoding='utf-8'))
    assert report['workbench']['status']=='PASS'
    assert hashes()==before,'Sources/binaries changed during gate'
    report['status']='PASS'
except Exception as error:report['error']=str(error)
finally:
    (out/'result.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
    print(json.dumps({'status':report['status'],'output':str(out),'error':report.get('error')}))
sys.exit(0 if report['status']=='PASS' else 1)
