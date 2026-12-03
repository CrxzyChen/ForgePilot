import assert from 'node:assert/strict';
import {ContinuousTickScheduler} from '../../studio/workspace/continuous-tick-scheduler.ts';
import {runEngineGate} from './evidence.ts';
function harness(){
 let now=0,nextId=0,done:((error?:Error)=>void)|undefined,calls=0;
 const queue=new Map<number,{at:number,callback:()=>void}>(),history:{at:number,callback:()=>void}[]=[];
 const scheduler=new ContinuousTickScheduler(()=>{calls++;assert.equal(done,undefined,'parallel advance');return new Promise<void>((resolve,reject)=>{done=error=>{done=undefined;error?reject(error):resolve()}})}, {now:()=>now,schedule(delayMs,callback){assert(delayMs>=1);const id=nextId++,entry={at:now+delayMs,callback};queue.set(id,entry);history.push(entry);assert.equal(queue.size,1);return()=>{queue.delete(id)}}});
 const turn=()=>new Promise<void>(resolve=>setImmediate(resolve));
 return{scheduler,queue,history,get calls(){return calls},get now(){return now},setNow(value:number){now=value},fire(){const[id,entry]=[...queue.entries()][0]!;assert(entry);queue.delete(id);now=entry.at;entry.callback();},async complete(after:number,error?:Error){now+=after;assert(done);done(error);await turn();}};
}
await runEngineGate('R15','r15-render-animation/1','studio-tick-deadline','CONSTRUCTION',[{id:'quick-work-respects60hz-and-slow-work-does-not-wait-missed-interval',async run(){
 const h=harness();h.scheduler.start();h.scheduler.start();assert.equal(h.queue.size,1);h.fire();const first=h.now;assert.equal(h.calls,1);assert.equal(h.queue.size,0);await h.complete(2);h.fire();assert(h.now-first>=1000/60);assert.equal(h.calls,2);const second=h.now;await h.complete(30);assert.equal([...h.queue.values()][0]!.at,h.now+1);h.fire();assert.equal(h.now,second+31);assert.equal(h.calls,3);h.scheduler.stop();await h.complete(100);assert.equal(h.queue.size,0);return{quickMinimumMs:1000/60,slowNextStartMs:31,parallelAdvances:0};
}},{id:'restart-waits-inflight-old-timers-cannot-resurrect-and-failure-stops',async run(){
 const h=harness();h.scheduler.start();const old=h.history[0]!;h.fire();h.scheduler.stop();h.scheduler.start();assert.equal(h.queue.size,0);h.setNow(h.now+50);old.callback();assert.equal(h.calls,1);await h.complete(0);assert.equal(h.queue.size,1);h.fire();assert.equal(h.calls,2);await h.complete(2,new Error('native failure'));assert.equal(h.queue.size,0);old.callback();assert.equal(h.calls,2);h.scheduler.start();h.fire();h.scheduler.stop();await h.complete(1);return{calls:h.calls,staleCallbacksSuppressed:true};
}},{id:'early-timer-cannot-dispatch-before-deadline-and-invalid-clock-stops',async run(){
 const h=harness();h.scheduler.start();const[id,entry]=[...h.queue.entries()][0]!;h.queue.delete(id);h.setNow(entry.at-0.5);entry.callback();assert.equal(h.calls,0);h.fire();assert.equal(h.calls,1);h.scheduler.stop();await h.complete(0);h.setNow(NaN);assert.throws(()=>h.scheduler.start(),/NATIVE_CONTINUOUS_CLOCK_INVALID/);assert.equal(h.queue.size,0);return{earlyDispatches:0};
}}],['scripts/engine/check-r15-studio-tick-deadline.ts','studio/workspace/continuous-tick-scheduler.ts','studio/workspace/runtime-control-service.ts','docs/design/R15-STUDIO-TICK-DEADLINE-CONTRACT.json']);
