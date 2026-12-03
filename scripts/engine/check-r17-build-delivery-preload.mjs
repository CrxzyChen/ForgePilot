import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import vm from 'node:vm';

const source=resolve('scripts/engine/r17-build-delivery-preload.cjs'),code=readFileSync(source,'utf8');
const cases=[];
function environment(invoke,sendFailure=false){
 const messages=[],calls=[];let observer,clock=0;
 const ipcRenderer={invoke(...args){calls.push({args,receiver:this});return invoke(...args);},send(channel,record){if(sendFailure)throw Error('journal disconnected');messages.push({channel,record});}};
 vm.runInNewContext(code,{require:name=>{assert.equal(name,'electron');return{ipcRenderer,contextBridge:{exposeInMainWorld(name,value){assert.equal(name,'r17BuildDeliveryObserver');observer=value;}}};},performance:{timeOrigin:1700,now:()=>++clock},process:{sandboxed:true,contextIsolated:true}});
 return {ipcRenderer,observer,messages,calls};
}
{
 const value={ok:true,value:{profile:'development',files:{'data.bin':'abc'}}},promise=Promise.resolve(value),e=environment(()=>promise);let observed;
 const unsubscribe=e.observer.onReceipt(r=>{observed=r;});
 assert.equal(e.ipcRenderer.invoke('studio:game-build:run','development'),promise);assert.equal(await promise,value);await Promise.resolve();
 assert.equal(e.calls.length,1);assert.equal(e.calls[0].receiver,e.ipcRenderer);assert.deepEqual(e.calls[0].args,['studio:game-build:run','development']);
 assert.equal(observed.sequence,1);assert.equal(observed.timeOrigin,1700);assert(observed.receivedMs>=observed.startedMs);assert.deepEqual(JSON.parse(observed.replyJson),value);
 assert.deepEqual(e.messages.map(m=>m.record.kind),['ready','start','end']);assert.equal(e.messages[0].record.sandboxed,true);assert.equal(e.messages[0].record.contextIsolated,true);
 unsubscribe();observed=null;e.ipcRenderer.invoke('studio:game-build:run','release');await promise;await Promise.resolve();assert.equal(observed,null);assert.equal(e.observer.snapshot().sequence,2);
 cases.push('original-promise-value-receiver-profile-sequence-and-unsubscribe');
}
{
 const promise=Promise.resolve({ok:true}),e=environment(()=>promise);
 assert.equal(e.ipcRenderer.invoke('studio:game-build:read-report','release'),promise);await promise;
 assert.equal(e.observer.snapshot().sequence,0);assert.deepEqual(e.messages.map(m=>m.record.kind),['ready']);cases.push('unselected-channel-untouched');
}
{
 const error=new Error('actual build rejection'),promise=Promise.reject(error),e=environment(()=>promise);
 assert.equal(e.ipcRenderer.invoke('studio:game-build:run','release'),promise);await assert.rejects(promise,e=>e===error);await Promise.resolve();
 assert.equal(e.observer.snapshot().last.error,String(error));assert.equal(e.messages.at(-1).record.kind,'error');cases.push('original-rejection-preserved');
}
{
 const value={ok:false,error:{code:'INVALID_PROJECT',message:'real failure'}},promise=Promise.resolve(value),e=environment(()=>promise);
 assert.equal(e.ipcRenderer.invoke('studio:game-build:run','release'),promise);assert.equal(await promise,value);await Promise.resolve();
 assert.equal(e.observer.snapshot().last.ok,false);assert.deepEqual(JSON.parse(e.observer.snapshot().last.replyJson),value);cases.push('structured-failure-never-success');
}
{
 const value={ok:true,value:{files:{}}},promise=Promise.resolve(value),e=environment(()=>promise,true);
 assert.equal(e.ipcRenderer.invoke('studio:game-build:run','development'),promise);assert.equal(await promise,value);await Promise.resolve();
 assert.match(e.observer.snapshot().observerError,/journal disconnected/u);assert.equal(e.calls.length,1);cases.push('observer-send-failure-does-not-suppress-real-build');
}
{
 const error=new Error('synchronous invoke failure'),e=environment(()=>{throw error;});
 assert.throws(()=>e.ipcRenderer.invoke('studio:game-build:run','development'),e=>e===error);assert.equal(e.calls.length,1);cases.push('synchronous-invoke-failure-preserved');
}
{
 const promise=Promise.resolve({ok:true,value:{}}),e=environment(()=>promise);e.observer.onReceipt(()=>{throw Error('observer listener failure');});
 assert.equal(e.ipcRenderer.invoke('studio:game-build:run','development'),promise);await promise;await Promise.resolve();assert.match(e.observer.snapshot().observerError,/observer listener failure/u);cases.push('listener-failure-visible-without-changing-original-promise');
}
const reference=p=>({path:resolve(p),sha256:createHash('sha256').update(readFileSync(p)).digest('hex')});
const out=mkdtempSync(resolve('artifacts/engine-functional/r17-workbench-authoring-cost/build-preload-checked-'));
const report={status:'SCOPED_BUILD_PRELOAD_UNIT_CHECKED',sources:[reference(source),reference(process.argv[1])],cases,scope:'Node VM with a controlled Electron shim tests the actual preload code. No Electron sandbox execution, native GUI build, report geometry, performance or capacity qualification.',runtimePilot:'NOT_RUN',qualification:'NOT_RUN',formalAdmission:false};
writeFileSync(join(out,'result.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({result:reference(join(out,'result.json')),cases:cases.length}));
