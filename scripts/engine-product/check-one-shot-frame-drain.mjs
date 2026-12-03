import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {hashFile} from '../engine/evidence.ts';
import {installOneShotFrameDrain} from './one-shot-frame-drain.mjs';

function fixture(enabled){
 let time=0,frames=0,id=1;const native=new Map(),marks=[],errors=[];
 const win={__n08Tick:600,__n08MainGpu:{state:()=>({frames})},
  performance:{now:()=>time,mark:(name,options)=>marks.push({name,...options})},
  requestAnimationFrame(callback){const handle=id++;native.set(handle,callback);return handle;},
  cancelAnimationFrame(handle){native.delete(handle);}};
 const drain=installOneShotFrameDrain(win,{enabled});
 return{win,drain,marks,errors,setFrames:n=>{frames=n;},
  advance(ms){time+=ms;win.__n08Tick++;const work=[...native.entries()];for(const [handle,callback]of work){
   if(!native.has(handle))continue;native.delete(handle);try{callback(time);}catch(e){errors.push(e.message);}
  }},pending:()=>native.size};
}
const cases=[];
{
 const f=fixture(false),seen=[];f.win.requestAnimationFrame(t=>seen.push(t));f.advance(16);
 assert.deepEqual(seen,[16]);assert.equal(f.drain.report().phase,'ARMED');
 f.setFrames(8);f.win.requestAnimationFrame(t=>seen.push(t));f.advance(16);
 assert.deepEqual(seen,[16,32]);assert.equal(f.drain.report().deferrals,0);
 assert(f.drain.report().functionsRestored);cases.push('control-no-hold');
}
{
 const f=fixture(true),seen=[];f.setFrames(8);
 const a=f.win.requestAnimationFrame(t=>seen.push(['a',t]));
 f.win.requestAnimationFrame(t=>{seen.push(['b',t]);f.win.requestAnimationFrame(v=>seen.push(['native',v]));});
 f.advance(16);assert.equal(f.drain.report().phase,'HOLDING');assert.equal(seen.length,0);
 f.advance(16);f.advance(16);assert.equal(seen.length,0);
 f.advance(16);assert.equal(seen.length,0);f.advance(16);
 assert.deepEqual(seen,[['a',80],['b',80]]);assert.equal(f.drain.report().releaseAt-f.drain.report().activatedAt,64);
 assert(f.drain.report().functionsRestored);assert.equal(f.drain.report().heldCallbacks,2);
 f.win.cancelAnimationFrame(a);f.advance(16);assert.deepEqual(seen[2],['native',96]);
 cases.push('hold-once-order-timestamp-native-continuation');
}
{
 const f=fixture(true);let calls=0;f.setFrames(8);
 const a=f.win.requestAnimationFrame(()=>calls++),b=f.win.requestAnimationFrame(()=>calls++);
 f.win.cancelAnimationFrame(a);f.advance(16);f.win.cancelAnimationFrame(b);
 assert.equal(f.pending(),0);assert.equal(calls,0);assert.equal(f.drain.report().cancelled,2);
 f.win.requestAnimationFrame(()=>calls++);f.advance(64);
 assert.equal(calls,1);assert(f.drain.report().functionsRestored);cases.push('cancel-before-and-during-hold');
}
{
 const f=fixture(true);f.setFrames(8);f.win.requestAnimationFrame(()=>{throw Error('USER_CALLBACK_FAILURE');});
 f.advance(16);f.advance(64);
 assert.deepEqual(f.errors,['USER_CALLBACK_FAILURE']);assert(f.drain.report().functionsRestored);
 assert.equal(f.drain.report().pending,0);cases.push('throwing-callback-restores-owner');
}
{
 const f=fixture(true);f.setFrames(7);let calls=0;
 f.win.requestAnimationFrame(()=>calls++);f.advance(16);assert.equal(calls,1);assert.equal(f.drain.report().phase,'ARMED');
 f.setFrames(8);f.win.requestAnimationFrame(()=>calls++);f.advance(16);assert.equal(calls,1);
 f.advance(64);assert.equal(calls,2);cases.push('activation-only-after-eight-complete-gpu-frames');
}
{
 const f=fixture(true);f.setFrames(8);
 f.win.requestAnimationFrame(()=>f.win.cancelAnimationFrame(cancelled));
 const cancelled=f.win.requestAnimationFrame(()=>{throw Error('CANCELLED_CALLBACK_RAN');});
 f.advance(16);f.advance(64);assert.deepEqual(f.errors,[]);assert(f.drain.report().functionsRestored);
 cases.push('cancel-other-held-callback-during-drain');
}
const paths=[import.meta.filename,resolve('scripts/engine-product/one-shot-frame-drain.mjs')];
const result={identity:'n08-one-shot-frame-drain-check/1',status:'PASS',cases,failures:[],skips:[],
 hashes:Object.fromEntries(paths.map(p=>[p,hashFile(p)]))};
writeFileSync(resolve('artifacts/engine-product/N08/frame-drain-helper-check.json'),JSON.stringify(result,null,2));
console.log(JSON.stringify(result));
