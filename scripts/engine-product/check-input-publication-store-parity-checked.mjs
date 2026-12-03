/** Exercise the actual build patch against the untouched store, with identical clocks. */
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import vm from 'node:vm';
import {transformSync} from 'esbuild';
import {hashFile} from '../engine/evidence.ts';
const preparedPath=resolve(process.argv[2]),prepared=JSON.parse(readFileSync(preparedPath,'utf8'));
const methodPath=Object.keys(prepared.artifactHashes).find(p=>p.endsWith('method.json')&&JSON.parse(readFileSync(p,'utf8')).identity==='n08-studio-window-clock-build-method/1');
assert(methodPath);assert.equal(hashFile(methodPath),prepared.artifactHashes[methodPath]);
const method=JSON.parse(readFileSync(methodPath,'utf8'));
assert.equal(method.edits.length,3);
const edit=method.edits.find(e=>e.path.endsWith('workbench-runtime-store.ts'));assert(edit);
const sourcePath=resolve('studio/electron/renderer/workbench-runtime-store.ts'),source=readFileSync(sourcePath,'utf8');
assert.equal(source.split(edit.before).length,2);assert(edit.after.includes('__n08InputCommit'));
function run(source,observe){
 const cjsModule={exports:{}},context={module:cjsModule,exports:cjsModule.exports};context.window=context;
 vm.runInNewContext(transformSync(source,{loader:'ts',format:'cjs'}).code,context);
 let next=0;const scheduled=new Map(),events=[];
 const clock={request(fn){const id=++next;scheduled.set(id,fn);events.push(['request',id]);return id;},cancel(id){scheduled.delete(id);events.push(['cancel',id]);}};
 const initial={sessionId:'s',generation:1,sequence:0,tick:0,backend:'native',status:'running',nativeInput:{id:'a',applied:0}};
 const store=cjsModule.exports.createWorkbenchRuntimeStore(initial,clock);
 for(const [name,subscribe]of [['snapshot',store.subscribe],['lifecycle',store.subscribeLifecycle],['presentation',store.subscribePresentation]])subscribe(()=>events.push([name,store.getSnapshot().sequence]));
 const checks=[];let state=initial;
 const publish=(patch)=>{state={...state,...patch};events.push(['accepted',store.publish(state)]);};
 const flush=()=>{const pending=[...scheduled.values()];scheduled.clear();for(const fn of pending)fn();};
 publish({sequence:1,tick:1});flush();if(observe)assert.equal(context.__n08InputCommit,undefined);checks.push('background-no-commit');
 publish({sequence:2,tick:2,nativeInput:{id:'a',applied:1}});const record=context.__n08InputCommit;
 if(observe)assert.deepEqual(JSON.parse(JSON.stringify(record)),{sessionId:'s',generation:1,auditId:'a',sequence:1,tick:2});checks.push('first-commit');
 publish({sequence:3,tick:3});if(observe)assert.equal(context.__n08InputCommit,record);checks.push('unchanged-commit-record-reused');
 assert.equal(store.publish({...state,sequence:2,tick:99}),false);if(observe)assert.equal(context.__n08InputCommit,record);checks.push('late-snapshot-rejected');flush();
 publish({sequence:4,tick:4,nativeInput:{id:'a',applied:2}});if(observe){assert.notEqual(context.__n08InputCommit,record);assert.equal(context.__n08InputCommit.sequence,2);}checks.push('single-record-replaced');
 publish({sequence:5,tick:5,nativeInput:{id:'b',applied:0}});if(observe)assert.equal(context.__n08InputCommit,undefined);checks.push('audit-change-invalidates');flush();
 publish({sequence:6,tick:6,nativeInput:{id:'b',applied:1}});if(observe)assert.equal(context.__n08InputCommit.auditId,'b');
 publish({generation:2,sequence:0,tick:0,nativeInput:{id:'c',applied:0}});if(observe){assert.equal(context.__n08InputCommit,undefined);assert.equal(context.__n08CurrentGeneration,2);}checks.push('generation-change-invalidates');
 publish({sequence:1,tick:1,nativeInput:{id:'c',applied:1}});
 publish({sessionId:'other',sequence:0,tick:0});if(observe){assert.equal(context.__n08InputCommit,undefined);assert.equal(context.__n08CurrentSession,'other');}checks.push('session-change-invalidates');
 publish({sequence:1,tick:1,nativeInput:{id:'c',applied:2}});publish({sequence:2,tick:2,nativeInput:undefined});if(observe)assert.equal(context.__n08InputCommit,undefined);checks.push('missing-input-state-invalidates');
 publish({sequence:3,tick:3,status:'paused'});flush();if(observe)assert.equal(context.__n08RuntimeStatus,'paused');checks.push('paused-state-observed');
 return{events,checks,final:JSON.parse(JSON.stringify(store.getSnapshot()))};
}
const original=run(source,false),observed=run(source.replace(edit.before,edit.after),true);
assert.deepEqual(observed,original);
console.log(JSON.stringify({status:'PASS',checks:observed.checks,schedulingAndSubscriptions:'EXACT_PARITY',events:observed.events.length,
 hashes:{[sourcePath]:hashFile(sourcePath),[methodPath]:hashFile(methodPath),[preparedPath]:hashFile(preparedPath),[import.meta.filename]:hashFile(import.meta.filename)}}));
