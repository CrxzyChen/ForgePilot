"""Original complete editor capacity scenarios through the ordinary native bootstrap."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT=Path(__file__).resolve().parents[2]
candidate,build_path=map(lambda p:Path(p).resolve(),sys.argv[1:3])
build=json.loads(build_path.read_text(encoding='utf8'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
assert build['status']=='BUILT_NOT_QUALIFIED'
for p,h in build['hashes'].items():assert sha(p)==h,p
assert sha(build['executable'])==build['binarySha256']
original_path=ROOT/'scripts/engine-product/check-studio-editor-capacity.py'
original=original_path.read_text(encoding='utf8');source=original;edits=[]
out=Path(tempfile.mkdtemp(prefix='startup-editor-wrapper-',dir=ROOT/'artifacts/engine-product/N08'))
def change(before,after):
    global source
    assert source.count(before)==1,before
    source=source.replace(before,after);edits.append(dict(before=before,after=after))
change('ROOT = Path(__file__).resolve().parents[2]',f'ROOT = Path({str(ROOT)!r})')
change("prefix='editor-capacity-method-'","prefix='startup-editor-method-'")
change("'studio-editor-capacity'","'studio-startup-editor-capacity'")
setup=r'''
const startupBuildPath=BUILD_PATH,startupBuild=readJson(startupBuildPath);
for(const [p,h]of Object.entries(startupBuild.hashes))assert.equal(hashFile(p),h,p);
assert.equal(hashFile(startupBuild.executable),startupBuild.binarySha256);
const bootstrapProbe=join(out,'startup-editor-entry.mjs'),startupPath=join(out,'startup-policy.json');
writeFileSync(bootstrapProbe,`import {app} from 'electron';import {writeFileSync} from 'node:fs';import {getHeapStatistics} from 'node:v8';
writeFileSync(${JSON.stringify(startupPath)},JSON.stringify({pid:process.pid,parent:process.ppid,bootstrapPid:process.env.AIGAME_STUDIO_BOOTSTRAP_PID,flags:app.commandLine.getSwitchValue('js-flags'),heap:getHeapStatistics(),versions:process.versions}));
process.argv=[process.execPath,${JSON.stringify(probe)},process.argv.at(-1)];await import(${JSON.stringify(pathToFileURL(probe).href)});`);
artifacts.push(bootstrapProbe,startupPath);
'''.replace('BUILD_PATH',json.dumps(str(build_path)))
pairs=[
    ("import { createRequire } from 'node:module';","import { createRequire } from 'node:module';import {pathToFileURL} from 'node:url';"),
    ("await runEngineGate(",setup+'\nawait runEngineGate('),
    ("const child=spawn(electron,[probe,config],", "const child=spawn(startupBuild.executable,['--development',electron,bootstrapProbe,config],"),
    ("import { spawn } from 'node:child_process';","import { spawn,spawnSync } from 'node:child_process';"),
    ("watchdogExpired=true;child.kill();","watchdogExpired=true;spawnSync('taskkill.exe',['/PID',String(child.pid),'/T','/F'],{windowsHide:true,stdio:'ignore'});"),
    ("assert.equal(workspaceFingerprint(root),fingerprint);", "const startup=readJson(startupPath);assert.equal(startup.flags,'--max-semi-space-size=4');assert.equal(startup.parent,child.pid);assert.equal(startup.bootstrapPid,String(child.pid));assert.notEqual(startup.pid,child.pid);\n  assert.equal(workspaceFingerprint(root),fingerprint);"),
    ("return {...ui,sourceRestored:true,", "return {...ui,startup,bootstrapPid:child.pid,sourceRestored:true,"),
    ("[process.argv[1],probe,profilePath,", "[process.argv[1],probe,profilePath,startupBuildPath,...Object.keys(startupBuild.hashes),startupBuild.executable,bootstrapProbe,"+','.join(json.dumps(str(p)) for p in [Path(__file__).resolve(),original_path,ROOT/'docs/development/contracts/N08-STUDIO-STARTUP-CAPACITY.md'])+','),
]
insertion='''for before, after in '''+repr(pairs)+''':
    assert source.count(before) == 1, before
    source = source.replace(before, after); edits.append(dict(before=before, after=after))
'''
change('reverse = source',insertion+'\nreverse = source')
reverse=source
for edit in reversed(edits):reverse=reverse.replace(edit['after'],edit['before'])
assert reverse==original
entry=out/'check.py';entry.write_text(source,encoding='utf8')
(out/'method.json').write_text(json.dumps(dict(identity='studio-startup-editor-wrapper/1',original=str(original_path),originalSha256=sha(original_path),generated=str(entry),generatedSha256=sha(entry),edits=edits,workloadUnchanged=True,qualification='NOT_RUN'),indent=2),encoding='utf8')
run=subprocess.run([sys.executable,str(entry),str(candidate)],cwd=ROOT,capture_output=True,text=True,encoding='utf8',errors='replace',creationflags=subprocess.CREATE_NO_WINDOW)
(out/'process.json').write_text(json.dumps(dict(exit=run.returncode,stdout=run.stdout,stderr=run.stderr),indent=2),encoding='utf8')
print(run.stdout);print(run.stderr,file=sys.stderr);print(json.dumps(dict(wrapper=str(out/'method.json'),exit=run.returncode)))
sys.exit(run.returncode)
