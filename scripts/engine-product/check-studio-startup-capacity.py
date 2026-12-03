"""Original installed VM allocation work through ordinary development/desktop startup."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import traceback

ROOT = Path(__file__).resolve().parents[2]
original_path = ROOT / 'scripts/engine-product/check-studio-renderer-capacity.mjs'
build_path = Path(sys.argv[1]).resolve()
build = json.loads(build_path.read_text(encoding='utf8'))
assert build['status'] == 'BUILT_NOT_QUALIFIED'
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
for p, h in build['hashes'].items():
    assert sha(p) == h, p
assert sha(build['executable']) == build['binarySha256']
assert sha(build['releaseExecutable']) == build['releaseSha256']
out = Path(tempfile.mkdtemp(prefix='startup-capacity-method-', dir=ROOT / 'artifacts/engine-product/N08'))
def failed(kind, value, trace):
    (out/'failure.json').write_text(json.dumps(dict(status='FAIL_PREPARATION_OR_EXECUTION',error=''.join(traceback.format_exception(kind,value,trace)),sourceSha256=sha(__file__)),indent=2),encoding='utf8')
    sys.__excepthook__(kind,value,trace)
sys.excepthook = failed
original = original_path.read_text(encoding='utf8')
source, edits = original, []

def change(before, after):
    global source
    assert source.count(before) == 1, before[:120]
    source = source.replace(before, after)
    edits.append(dict(before=before, after=after))

change("'../engine/evidence.ts'", json.dumps((ROOT / 'scripts/engine/evidence.ts').as_uri()))
change("import { build } from 'esbuild';", "import { build } from 'esbuild';\nimport {linkSync,copyFileSync} from 'node:fs';\nimport {prepareStudioBootstrap,STUDIO_STARTUP_FILES} from " + json.dumps((ROOT / 'scripts/studio-startup-layout.mjs').as_uri()) + ";")
change("import { readJson, runEngineGate }", "import { hashFile, readJson, runEngineGate }")
change("'artifacts/engine-product/N08/renderer-capacity-'", "'artifacts/engine-product/N08/startup-capacity-'")
change("app.commandLine.appendSwitch('js-flags','--stack-trace-limit=12');", "const startupFlags=app.commandLine.getSwitchValue('js-flags');app.commandLine.appendSwitch('js-flags','--stack-trace-limit=12');")
change("if(mode==='candidate')applyStudioRendererMemoryPolicy(app);", "/* All arms retain ordinary renderer policy. */applyStudioRendererMemoryPolicy(app);")
change("{mode,flags,versions:process.versions,policy:STUDIO_RENDERER_MEMORY_POLICY", "{mode,flags,startupFlags,pid:process.pid,bootstrapPid:process.env.AIGAME_STUDIO_BOOTSTRAP_PID??null,versions:process.versions,policy:STUDIO_RENDERER_MEMORY_POLICY")
setup = r'''
const startupBuildPath=BUILD_PATH,startupBuild=readJson(startupBuildPath);
for(const [p,h] of Object.entries(startupBuild.hashes))assert.equal(hashFile(p),h,p);
assert.equal(hashFile(startupBuild.executable),startupBuild.binarySha256);
assert.equal(hashFile(startupBuild.releaseExecutable),startupBuild.releaseSha256);
const layout=join(out,'desktop-layout');mkdirSync(layout);
function linkRuntime(from,to){mkdirSync(to,{recursive:true});for(const e of readdirSync(from,{withFileTypes:true})){
 if(e.name==='default_app.asar')continue;
 const a=join(from,e.name),b=join(to,e.name);if(e.isDirectory())linkRuntime(a,b);else linkSync(a,b);
}}
linkRuntime(resolve('node_modules/electron/dist'),layout);
const desktop=prepareStudioBootstrap(layout,startupBuild.releaseExecutable);
assert.equal(desktop.runtime,join(layout,STUDIO_STARTUP_FILES.runtime));
assert.throws(()=>prepareStudioBootstrap(layout,startupBuild.releaseExecutable),/DESTINATION_EXISTS/);
const appRoot=join(layout,'resources/app');mkdirSync(appRoot,{recursive:true});
for(const [from,name]of [[probe,'probe.mjs'],[worker,'worker.mjs'],[policy,'policy.mjs']])copyFileSync(from,join(appRoot,name));
writeFileSync(join(appRoot,'package.json'),JSON.stringify({name:'studio-startup-probe',type:'module',main:'probe.mjs'}));
const launchArgs=['--js-flags=--max-semi-space-size=64','--js-flags','--stack-trace-limit=12'];
'''.replace('BUILD_PATH', json.dumps(str(build_path)))
change('const arms = [], artifacts = [policy, worker, probe];', setup + '\nconst arms = [], artifacts = [policy, worker, probe];')
change("'engine-studio-renderer-capacity/1', 'studio-renderer-capacity'", "'engine-studio-startup-capacity/1', 'studio-startup-capacity'")
change("...['default','candidate'].map", "...['baseline','development','installed'].map")
change('delete env.ELECTRON_RUN_AS_NODE;', 'delete env.ELECTRON_RUN_AS_NODE;delete env.AIGAME_STUDIO_BOOTSTRAP_PID;')
change("const child = spawn(electron, [probe], { windowsHide: true, stdio: ['ignore','pipe','pipe'], env });", """const command=mode==='baseline'?electron:mode==='development'?startupBuild.executable:desktop.launcher;
    const args=mode==='baseline'?['--js-flags=--stack-trace-limit=12',probe]:mode==='development'?['--development',electron,probe,...launchArgs]:launchArgs;
    const child = spawn(command,args,{ windowsHide:true,stdio:['ignore','pipe','pipe'],env });""")
change("JSON.stringify({...exit,forced,stderr,stdout},null,2)", "JSON.stringify({...exit,forced,stderr,stdout,command,args,launcherPid:child.pid},null,2)")
change("assert.equal(result.flags,mode==='default'?'--stack-trace-limit=12':'--stack-trace-limit=12 --max-semi-space-size=4');", """assert.equal(result.flags,'--stack-trace-limit=12 --max-semi-space-size=4');
    assert.equal(result.startupFlags,mode==='baseline'?'--stack-trace-limit=12':'--max-semi-space-size=64 --stack-trace-limit=12 --max-semi-space-size=4');
    if(mode==='baseline'){assert.equal(result.pid,child.pid);assert.equal(result.bootstrapPid,null);}
    else{assert.notEqual(result.pid,child.pid);assert.equal(result.bootstrapPid,String(child.pid));}""")
change("if(mode==='candidate')assert(size<=8*1024*1024", "assert(size<=8*1024*1024")
change("assert.equal(arms.length,2);assert(arms[0].rendererNewSpaceBytes>arms[1].rendererNewSpaceBytes);\n    assert.equal(arms[0].worker.maxNewSpaceBytes,arms[1].worker.maxNewSpaceBytes);assert.equal(arms[0].worker.heapLimit,arms[1].worker.heapLimit);\n    assert.equal(arms[0].main.maxNewSpaceBytes,arms[1].main.maxNewSpaceBytes);\n    assert.equal(arms[0].main.heapLimit,arms[1].main.heapLimit);", """assert.equal(arms.length,3);
    for(const arm of arms.slice(1)){
      assert(arm.main.maxNewSpaceBytes>0&&arm.main.maxNewSpaceBytes<arms[0].main.maxNewSpaceBytes/2,'Startup nursery did not decrease');
      assert(arm.main.heapLimit>arms[0].main.heapLimit*.95,'Unexpected large total heap limit reduction');
      assert.equal(arm.rendererNewSpaceBytes,arms[0].rendererNewSpaceBytes);
    }
    assert.equal(arms[1].main.heapLimit,arms[2].main.heapLimit);
    assert.equal(arms[1].worker.maxNewSpaceBytes,arms[2].worker.maxNewSpaceBytes);""")
change("return {arms,ordinaryMainWired:true,scope:'One representative 8MiB worker and bounded allocation work, not every worker or full Workbench performance'};", "return {arms,ordinaryMainWired:true,scope:'Actual development and isolated desktop startup; one representative Worker. Not Workbench or memory qualification.'};")
change("[process.argv[1], 'studio/electron/main.ts'", "[process.argv[1],startupBuildPath,...Object.keys(startupBuild.hashes),startupBuild.executable,startupBuild.releaseExecutable,...files(layout)," + ','.join(json.dumps(str(p)) for p in [Path(__file__).resolve(),original_path,out/'method.json',ROOT/'scripts/studio-startup-layout.mjs',ROOT/'scripts/launch-studio.mjs',ROOT/'scripts/package-studio-windows.mjs']) + ", 'studio/electron/main.ts'")
reverse = source
for edit in reversed(edits):
    assert reverse.count(edit['after']) == 1, (edit['before'][:120], reverse.count(edit['after']))
    reverse = reverse.replace(edit['after'], edit['before'])
assert reverse == original
entry = out/'check.mjs'
entry.write_text(source, encoding='utf8')
(out/'method.json').write_text(json.dumps(dict(identity='studio-startup-capacity-method/1',original=str(original_path),originalSha256=sha(original_path),
    generated=str(entry),generatedSha256=sha(entry),edits=edits,allocationWorkUnchanged=True,forcedGc=False,qualification='NOT_RUN'),indent=2),encoding='utf8')
subprocess.run(['node','--check',str(entry)],cwd=ROOT,check=True)
run = subprocess.run(['node',str(entry)],cwd=ROOT,capture_output=True,text=True,encoding='utf8',errors='replace',creationflags=subprocess.CREATE_NO_WINDOW)
(out/'process.json').write_text(json.dumps(dict(exit=run.returncode,stdout=run.stdout,stderr=run.stderr),indent=2),encoding='utf8')
print(run.stdout);print(run.stderr,file=sys.stderr);print(json.dumps(dict(method=str(out/'method.json'),exit=run.returncode)))
sys.exit(run.returncode)
