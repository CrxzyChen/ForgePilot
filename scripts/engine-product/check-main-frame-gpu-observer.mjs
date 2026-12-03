import assert from 'node:assert/strict';
import {MainFrameGpuObserver} from './main-frame-gpu-observer.ts';
import {runEngineGate} from '../engine/evidence.ts';
function device(){
 let active=null,serial=0,available=false,disjoint=false,allocate=true,reads=0;const deleted=new Set();
 const gl={CURRENT_QUERY:1,QUERY_RESULT_AVAILABLE:2,QUERY_RESULT:3,TIMEOUT_EXPIRED:37147,ALREADY_SIGNALED:37146,CONDITION_SATISFIED:37148,
 getExtension:()=>({TIME_ELAPSED_EXT:4,GPU_DISJOINT_EXT:5}),isContextLost:()=>false,getParameter:()=>disjoint,getQuery:()=>active,
 createQuery:()=>allocate?{id:++serial}:null,beginQuery:(_t,q)=>{assert.equal(active,null);active=q;},endQuery:()=>{assert(active);active=null;},
 deleteQuery:q=>{assert(!deleted.has(q));deleted.add(q);},getQueryParameter:(q,p)=>{if(p===2)return available;assert(available);reads++;return q.id*1000;}};
 return{gl,available:()=>{available=true;},disjoint:()=>{disjoint=true;},allocationFailure:()=>{allocate=false;},foreign:()=>{active={id:'foreign'};},counts:()=>({serial,deleted:deleted.size,reads,active})};
}
function frame(o,d,tick){const h=o.begin(d.gl,tick);for(const phase of ['main-setup','main-draw','overlay-composite'])o.next(h,phase);o.end(h);return o.fence(d.gl);}
await runEngineGate('N08','engine-product-development/1','main-frame-gpu-observer','DIAGNOSTIC_QUERY_OWNERSHIP_NOT_GPU_PERFORMANCE',[
 {id:'four-sequential-intervals-exact-frame-and-fence-no-premature-read',run(){
  const d=device();let now=0;const o=new MainFrameGpuObserver(2,()=>++now);assert.equal(o.begin(d.gl,1),undefined);o.start();
  const id=frame(o,d,100);o.poll(d.gl,id,37147);assert.equal(d.counts().reads,0);assert.equal(o.report().rows[0].pendingPolls,1);
  d.available();o.poll(d.gl,id,37148);const second=frame(o,d,101);o.poll(d.gl,second,37146);
  assert.equal(o.state().status,'COMPLETE');assert.equal(o.begin(d.gl,102),undefined);o.stop();const r=o.report();
  assert.equal(r.rows.length,2);assert.equal(r.created,r.deleted);assert.equal(r.live,0);assert.deepEqual(d.counts(),{serial:8,deleted:8,reads:8,active:null});
  for(const [i,row]of r.rows.entries()){assert.equal(row.id,i+1);assert.equal(row.tick,i+100);assert.equal(row.stages.length,4);assert(row.readyAtMs>row.fenceAtMs);for(const [j,p]of row.stages.entries()){assert.equal(p.nanoseconds,(i*4+j+1)*1000);assert(p.beginMs<p.endMs);if(j)assert(row.stages[j-1].endMs<p.beginMs);}}
  r.rows[0].stages[0].nanoseconds=0;assert.equal(o.report().rows[0].stages[0].nanoseconds,1000);
  assert.throws(()=>o.start(),/ALREADY_STARTED/);return{frames:2,intervals:8,readsBeforeAvailable:0,ownedAfter:0};
 }},
 {id:'faults-incomplete-and-foreign-query-preserve-failure-no-fabricated-results',run(){
  const faults=[];
  for(const name of ['disjoint','allocation','wrong-stage','incomplete','foreign-fence','invalid-status','abort','stop-active','foreign-query','unavailable']){
   const d=device(),o=new MainFrameGpuObserver(2);o.start();
   if(name==='foreign-query')d.foreign();
   if(name==='unavailable')d.gl.getExtension=()=>null;
   if(name==='allocation')d.allocationFailure();
   const h=o.begin(d.gl,1);
   if(name==='disjoint'){d.disjoint();o.next(h,'main-setup');}
   if(name==='wrong-stage')o.next(h,'main-draw');
   if(name==='incomplete')o.end(h);
   if(name==='abort')o.abort(h);
   if(name==='foreign-fence'||name==='invalid-status'){
    for(const p of ['main-setup','main-draw','overlay-composite'])o.next(h,p);o.end(h);const id=o.fence(d.gl);
    o.poll(name==='foreign-fence'?device().gl:d.gl,id,name==='invalid-status'?999:37147);
   }
   o.stop();const r=o.report();assert.equal(r.live,0);assert.equal(r.created,r.deleted);assert(r.rows.every(row=>row.stages.every(p=>p.nanoseconds===undefined)));
   assert.equal(r.status,name==='stop-active'?'INCOMPLETE':name==='unavailable'?'UNAVAILABLE':'INVALID');
   assert.equal(d.counts().active?.id??null,name==='foreign-query'?'foreign':null);faults.push(name);
  }
  return{faults,ownedAfter:0,pendingNeverInvented:true};
 }},
],[import.meta.filename,'scripts/engine-product/main-frame-gpu-observer.ts','docs/development/contracts/N08-MAIN-FRAME-GPU.json']);
