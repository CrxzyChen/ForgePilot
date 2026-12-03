"""Freeze original cold-task imports in real Electron Browser parents."""
import hashlib,json,sys,tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
PREFIX=Path(sys.argv[1]).resolve()
TASKS=ROOT/'artifacts/engine-functional/r16-node-cap4-worker-tasks/prepared-6wfpfot8'
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))

def sha(p):
    with Path(p).open('rb')as f:return hashlib.file_digest(f,'sha256').hexdigest()

audit=read(PREFIX/'audit-result.json');old=read(TASKS/'contract.json')
assert audit['status']=='PASS_CURRENT_WORKBENCH_FUNCTIONAL_PREFIX_ONLY'
assert read(TASKS/'audit-result.json')['status']=='PASS_NODE_CLI_EIGHT_ORIGINAL_TASK_PARENTS_ONLY'
hashes=audit['hashes']|old['hashes']
for p,h in hashes.items():assert sha(p)==h,p
parent=ROOT/'artifacts/engine-functional/r16-node-cap4-electron-tasks';parent.mkdir(exist_ok=True)
out=Path(tempfile.mkdtemp(prefix='prepared-',dir=parent))
probe=out/'probe.mjs'
probe.write_bytes(b'''import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {getHeapSpaceStatistics} from 'node:v8';
import {app,BrowserWindow} from 'electron';
const [script,output,mode]=process.argv.slice(-3);
const write=(name,value)=>writeFileSync(output+'/'+name+'.json',JSON.stringify(value,null,2));
const flag=app.commandLine.getSwitchValue('js-flags');
assert.equal(flag,mode==='cap4'?'--max-semi-space-size=4':'');
assert.equal(process.versions.electron,'44.1.1');assert.equal(process.versions.node,'24.19.0');
app.commandLine.removeSwitch('js-flags');
app.setPath('userData',output+'/user-data');write('entry-loaded',{pid:process.pid,mode,originalTaskStarted:false});
app.whenReady().then(async()=>{
const initial={pid:process.pid,versions:process.versions,mode,flag,rendererSwitch:app.commandLine.getSwitchValue('js-flags'),mainOnlyClaim:false,spaces:getHeapSpaceStatistics()};
write('parent-start',initial);
// Original tests spawn process.execPath as a Node compiler/lock child. Preserve
// that role using this runtime's documented run-as-node mode for children only;
// this already-running parent remains Electron's Browser process.
process.env.ELECTRON_RUN_AS_NODE='1';
process.argv=[process.execPath,script,output+'/actual-report.json'];
let error=null;
try{await import(pathToFileURL(script).href)}catch(e){error=String(e.stack??e)}
const final={pid:process.pid,versions:process.versions,mode,status:error?'FAIL_PRESERVED':'PASS_ORIGINAL_SOURCE_TASK_ASSERTIONS',error,windows:BrowserWindow.getAllWindows().length,spaces:getHeapSpaceStatistics(),forcedGc:false,sampling:false,compilerAndLockChildRole:'ELECTRON_RUN_AS_NODE',parentRole:'ELECTRON_BROWSER_NO_WINDOW'};
write('parent-result',final);console.log(JSON.stringify({mode,status:final.status,error}));app.exit(error?1:0);
}).catch(e=>{write('entry-failure',{status:'FAIL_BOOTSTRAP',error:String(e.stack??e),originalTaskStarted:false});app.exit(1)});
''')
electron=read(PREFIX/'contract.json')['electron']
runner=ROOT/'scripts/engine/run-r16-node-cap4-electron-tasks.py'
for p in [Path(__file__).resolve(),runner,probe,Path(electron),PREFIX/'audit-result.json',TASKS/'audit-result.json',ROOT/'artifacts/engine-functional/r16-node-cap4-electron-tasks/prepared-_k7wwbym/contract.json',ROOT/'artifacts/engine-functional/r16-node-cap4-electron-tasks/prepared-_k7wwbym/result.json',ROOT/'artifacts/engine-functional/r16-node-cap4-electron-tasks/prepared-_k7wwbym/bootstrap-stall-observation.json',ROOT/'artifacts/engine-functional/r16-node-cap4-electron-tasks/prepared-6buttcyi/contract.json',ROOT/'artifacts/engine-functional/r16-node-cap4-electron-tasks/prepared-6buttcyi/result.json',ROOT/'artifacts/engine-functional/r16-node-cap4-electron-tasks/prepared-6buttcyi/cap4-argument-admission-failure.json']:
    hashes[str(p)]=sha(p)
spec=dict(identity='r16-cap4-original-electron-browser-cold-tasks/1',status='FROZEN_BEFORE_TASK_ACTORS',out=str(out),
    probe=str(probe),electron=electron,tasks=old['tasks'],order=['cap4'],earlierDefaultTasks=str(ROOT/'artifacts/engine-functional/r16-node-cap4-electron-tasks/prepared-6buttcyi'),remainingModesOnly=True,flag='--js-flags=--max-semi-space-size=4',hashes=hashes,
    qualification='NOT_RUN',formalAdmission=False,productChanged=False,productConfigurationAdopted=False,
    originalTaskSourcesAndAssertionsChanged=False,actorRetries=0,failedBootstrapParents=2,preservedFailedBootstrap=str(ROOT/'artifacts/engine-functional/r16-node-cap4-electron-tasks/prepared-_k7wwbym'),
    admission='Four previously unadmitted cap4 Electron Browser parents execute original source task imports;four earlier passed default parents are reused without replay. All original task assertions must pass. Stop later task starts after first failure; no replay. Original host deadlines unchanged. Keep runtime/version and child roles explicit.',
    childPolicy='Parent launched as actual Electron Browser with ELECTRON_RUN_AS_NODE removed;after readiness parent sets that variable so original compiler/lock subprocesses using process.execPath execute Electron24.19.0 Node mode. These CLI children are not Browser processes and do not inherit the startup cap4 flag.',
    scope='Actual Electron Browser Node24.19.0 source Worker factory cold tasks. No Workbench window,JavaScript bundled Worker equivalence,actual per-Worker heap-space samples,statistical throughput,RSS/default policy,wholeSDK runtime or human-MCP qualification. Other task semantics and original cancellation/response assertions only.')
with (out/'contract.json').open('x',encoding='utf8')as f:json.dump(spec,f,indent=2)
print(json.dumps(dict(out=str(out),status=spec['status'],actors=4,bindings=len(hashes))))
