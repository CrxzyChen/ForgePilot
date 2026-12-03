import hashlib, json, os, shutil, subprocess, sys, tempfile
from pathlib import Path
root=Path.cwd();base=root/'artifacts/r10-ui-workbench-v1';base.mkdir(parents=True,exist_ok=True)
out=Path(tempfile.mkdtemp(prefix='run-',dir=base));app=out/'app';project=out/'project'
subprocess.run(['node','--input-type=module','-e',"import {ProjectManager} from './studio/project/project-manager.ts'; new ProjectManager({templateRoot:'templates',storageDirectory:process.argv[1]+'/settings',engineVersion:'test'}).createProject({parentDirectory:process.argv[1],directoryName:'project',name:'UI Workbench',preset:'empty-2d',initializeGit:false});",str(out)],check=True,cwd=root,creationflags=subprocess.CREATE_NO_WINDOW)
shutil.copytree(root/'fixtures/r10/native-project',project,dirs_exist_ok=True)
shutil.copy2(root/'tests/fixtures/r10-ui-source/menu.ui.json',project/'menu.ui.json')
# Compact authored variant for the ordinary Workbench's 260px minimum Game viewport.
menu=json.loads((project/'menu.ui.json').read_text(encoding='utf-8'))
menu['nodes'][0]['offsets']=[20,20,-20,-20]
menu['nodes'][1]['offsets']=[20,20,700,60]
menu['nodes'][2]['offsets']=[20,80,300,140]
(project/'menu.ui.json').write_text(json.dumps(menu,ensure_ascii=False),encoding='utf-8')
manifest_path=project/'scripts/runtime.json'
manifest=json.loads(manifest_path.read_text());manifest['ui']={'version':'native-ui-catalog/3','source':'ui-catalog.json'}
manifest_path.write_text(json.dumps(manifest))
(project/'ui-catalog.json').write_text(json.dumps({'version':'native-ui-catalog/3','entry':'ui:menu','documents':[{'id':'ui:menu','source':'menu.ui.json','bindings':[{'node':'menu:start','action':'input:move'}]}]}))
(project/'scripts/movement.ts').write_text('export const movement={onFixedUpdate(ctx){const field={object:"fixture:actor",component:"instance:position",pointer:"/x"};const [x]=ctx.readBatch([field]);const n=ctx.inputEvents().filter(e=>e.action==="input:move" && e.value===1).length;ctx.writeBatch([{...field,value:x+n}]);}};')
shutil.copytree(root/'templates',app/'templates');shutil.copy2(root/'package.json',app/'package.json')
(app/'target/debug').mkdir(parents=True);(app/'bin').mkdir()
for name in ['kernelctl','ai-game-player','game-runtime','studio-compute-guard','game-runtime','ui-runtime','aigame-mcp']:
    shutil.copy2(root/f'target/debug/{name}.exe',app/f'target/debug/{name}.exe')
    shutil.copy2(root/f'target/debug/{name}.exe',app/f'bin/{name}.exe')
paths=[Path(__file__),root/'docs/testing/R10-UI-WORKBENCH-v1.json',root/'scripts/build-electron.mjs',root/'package.json',root/'package-lock.json']
paths += [p for p in (root/'studio').rglob('*') if p.is_file()]
paths += [root/'scripts/r10/native-mcp-client.ts',root/'docs/testing/R10-LIVE-RUNTIME-PRODUCT-v1.json',root/'crates/engine-mcp/src/main.rs']
paths += list((app/'target/debug').glob('*.exe'))
paths += list((app/'bin').glob('*.exe'))
paths += [project/'menu.ui.json',project/'ui-catalog.json',project/'scripts/runtime.json',project/'scripts/movement.ts']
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
    built_paths=[p for p in (app/'dist/electron').rglob('*') if p.is_file()]
    built_hashes={str(p):digest(p) for p in built_paths}
    report['builtArtifacts']=built_hashes
    config=out/'config.json';config.write_text(json.dumps({'mode':'native-ui','output':str(out)}))
    executable=subprocess.check_output(['node','-p',"require('electron')"],text=True).strip()
    env={**os.environ,'AIGAME_STUDIO_ROOT':str(app),'AIGAME_STUDIO_USER_DATA':str(out/'user-data'),'AIGAME_STUDIO_R9_GATE_PROJECT':str(project),'AIGAME_STUDIO_R9_GATE_CONFIG':str(config)}
    env.pop('ELECTRON_RUN_AS_NODE',None)
    run('studio',[executable,str(app/'dist/electron/main/main.js')],env)
    report['workbench']=json.loads((out/'workbench.json').read_text(encoding='utf-8'))
    assert report['workbench']['status']=='PASS'
    assert report['workbench']['liveMcp']['nativeLauncher'] and report['workbench']['liveMcp']['bundledServer']
    assert report['workbench']['liveMcp']['childExited'] and report['workbench']['cleanup']['runtimeStopped']
    assert {str(p):digest(p) for p in built_paths}==built_hashes,'Built artifacts changed during gate'
    assert hashes()==before,'Sources/binaries changed during gate'
    report['status']='PASS'
except Exception as error:report['error']=str(error)
finally:
    (out/'result.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
    print(json.dumps({'status':report['status'],'output':str(out),'error':report.get('error')}))
sys.exit(0 if report['status']=='PASS' else 1)
