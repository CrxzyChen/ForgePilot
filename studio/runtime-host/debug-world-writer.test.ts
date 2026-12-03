import assert from 'node:assert/strict';
import {test,mock} from 'node:test';
import {EventEmitter} from 'node:events';
import {WORLD_SAVE as SCRIPT_DEBUG_SAVE} from '../contracts/script-debug-world.ts';
const SCRIPT_PROGRESS_CAPTURE='native-debug-world-capture/1' as const;
let child:ReturnType<typeof processFixture>;
function processFixture(){
 let killed=false;const writes:string[]=[];
 const process=Object.assign(new EventEmitter(),{stdin:Object.assign(new EventEmitter(),{write(v:string){writes.push(v);},end(v:string){writes.push(v);}}),stdout:new EventEmitter(),stderr:new EventEmitter(),kill(){killed=true;queueMicrotask(()=>process.emit('close',1));return true;}});
 return {process,writes,get killed(){return killed;},reply(v:unknown){process.stdout.emit('data',Buffer.from(JSON.stringify(v)+'\n'));}};
}
mock.module('node:child_process',{namedExports:{spawn(){child=processFixture();return child.process;}}});
const {writeDebugWorld}=await import('./debug-progress-writer.ts');
const identity={version:'native-save-identity/1',release:'release:1',source_revision:'a'.repeat(64),scene_id:'game:entry',scene_key:null,schema_hash:'b'.repeat(64),resources:'c'.repeat(64)};
const prepared={version:SCRIPT_DEBUG_SAVE,identity,capturedTick:4,mode:'committed-world',stack:'not-saved',presentation:'rebuilt'};
const request={native:{},scene:{},sceneKey:null,programRevision:'a'.repeat(64),capture:{version:SCRIPT_PROGRESS_CAPTURE,session:'session:1',revision:'a'.repeat(64),stop:1,tick:4,progress:{definition:{},values:{}},encoded:{kind:'Components',checkpoint_json:'{}',persistence:true}},root:'unused',game:'game:test',slot:'progress',write:'replace' as const};
void test('World: stop before commit cancels preparation without commit admission',async()=>{
 const abort=new AbortController();let release!:()=>void;const pending=writeDebugWorld('fixture',request,abort.signal,()=>new Promise<void>(r=>release=r));
 const rejected=assert.rejects(pending,e=>(e as {code:string}).code==='SCRIPT_DEBUG_SAVE_CANCELLED');child.reply({ok:true,phase:'prepared',receipt:prepared});await Promise.resolve();abort.abort();release();await rejected;assert(child.killed);assert.equal(child.writes.length,1);
});
void test('World: stop after commit joins writer and keeps confirmed receipt separate from session',async()=>{
 const abort=new AbortController(),pending=writeDebugWorld('fixture',request,abort.signal,async()=>{});child.reply({ok:true,phase:'prepared',receipt:prepared});await Promise.resolve();assert.equal(child.writes[1],'{"commit":true}\n');abort.abort();assert(!child.killed);
 const receipt={...prepared,slot:'progress',status:'saved',sha256:'d'.repeat(64)};child.reply({ok:true,phase:'complete',receipt});child.process.emit('close',0);assert.deepEqual(await pending,receipt);
});
void test('World: post-commit interruption and foreign receipt are unconfirmed, never rollback',async()=>{
 for(const foreign of [false,true]){const abort=new AbortController(),pending=writeDebugWorld('fixture',request,abort.signal,async()=>{}),rejected=assert.rejects(pending,e=>(e as {code:string}).code==='SCRIPT_DEBUG_SAVE_UNCONFIRMED');child.reply({ok:true,phase:'prepared',receipt:prepared});await Promise.resolve();assert.equal(child.writes.length,2);
  if(foreign)child.reply({ok:true,phase:'complete',receipt:{...prepared,identity:{...identity,release:'release:foreign'},slot:'progress',status:'saved',sha256:'d'.repeat(64)}});else child.process.emit('close',1);await rejected;
 }
});
