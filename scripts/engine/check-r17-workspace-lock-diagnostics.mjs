import assert from 'node:assert/strict';
import {Worker} from 'node:worker_threads';
import {mkdirSync, mkdtempSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL, fileURLToPath} from 'node:url';
// Controlled private worker-protocol faults. Real OS exclusion/crash recovery
// remains covered by the unchanged scripts/check-p35-workspace-lock.ts gate.
const modes=['timeout','busy','service_error','release_failure'];
if(process.argv[2]===undefined){
 const scratch=mkdtempSync(join(tmpdir(),'r17-workspace-lock-diagnostics-'));
 const checks=[];
 for(const mode of modes){
  const child=spawnSync(process.execPath,[fileURLToPath(import.meta.url),mode,join(scratch,mode)],{encoding:'utf8',windowsHide:true,timeout:15000});
  assert.equal(child.status,0,child.stderr+'\n'+child.stdout);
  const record=JSON.parse(child.stdout.trim());assert.equal(record.mode,mode);checks.push(record);
 }
 console.log(JSON.stringify({gate:'R17 workspace lock structured failures',checks,result:'passed',qualification:'NOT_RUN',formalAdmission:false}));
 process.exit(0);
}
assert(modes.includes(process.argv[2]));
const mode=process.argv[2],root=resolve(process.argv[3]);mkdirSync(join(root,'.aigame','local'),{recursive:true});
assert.equal(process.platform,'win32');
let observed=null;const original=Worker.prototype.postMessage;
Worker.prototype.postMessage=function(message,...rest){
 if(message?.shared instanceof SharedArrayBuffer && message.path?.startsWith('\\\\.\\pipe\\forgepilot-workspace-')){
  observed=new Int32Array(message.shared);
  const value={timeout:0,busy:2,service_error:4,release_failure:1}[mode];assert(value!==undefined);
  Atomics.store(observed,0,value);return;
 }
 return original.call(this,message,...rest);
};
const {withWorkspaceWriteLock}=await import(pathToFileURL(resolve('studio/workspace/workspace-write-lock.ts')).href);
let actionCalls=0,caught;
try{withWorkspaceWriteLock(root,()=>{actionCalls++;return 'sentinel';});}catch(e){caught=e;}
assert(caught);assert.equal(actionCalls,mode==='release_failure'?1:0);assert.equal(Atomics.load(observed,1),1);
const wantedCode=mode==='busy'?'WORKSPACE_WRITE_BUSY':mode==='release_failure'?'WORKSPACE_LOCK_RELEASE_FAILED':'WORKSPACE_LOCK_UNAVAILABLE';assert.equal(caught.code,wantedCode);
let stopped=null;if(mode==='release_failure'){try{withWorkspaceWriteLock(root,()=>{actionCalls++;});}catch(e){stopped={code:e.code,details:e.details??null};}assert.equal(stopped?.code,'WORKSPACE_LOCK_UNAVAILABLE');assert.equal(actionCalls,1);}
Worker.prototype.postMessage=original;
const expected={identity:'workspace-lock-failure/1',phase:mode==='release_failure'?'release':'acquire',waitResult:mode==='timeout'||mode==='release_failure'?'timed-out':'not-equal',observedState:{timeout:'pending',busy:'busy',service_error:'service-error',release_failure:'acquired'}[mode],timeoutMs:2000,workerStartedThisCall:true};
const actual={mode,code:caught.code,details:caught.details??null,expected,actionCalls,releaseRequested:Atomics.load(observed,1)===1,stopped};console.log(JSON.stringify(actual));
assert.deepEqual(caught.details,expected);
if(stopped)assert.deepEqual(stopped.details,{identity:'workspace-lock-failure/1',phase:'service',observedState:'stopped'});
