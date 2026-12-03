import assert from 'node:assert/strict';
import {ControllerGpuStageObserver} from './controller-gpu-stage-observer.ts';
import {runEngineGate} from '../engine/evidence.ts';
const work={outputs:128,chunks:1,outputBytes:3145728,firstGatherBytes:3145728};
function device(){
 let active=null,next=0,available=false,disjoint=false,resultReads=0;const deleted=new Set();
 const gl={CURRENT_QUERY:1,QUERY_RESULT_AVAILABLE:2,QUERY_RESULT:3,
  getExtension:()=>({TIME_ELAPSED_EXT:4,GPU_DISJOINT_EXT:5}),isContextLost:()=>false,getParameter:()=>disjoint,getQuery:()=>active,
  createQuery:()=>({id:++next}),beginQuery:(_t,q)=>{assert.equal(active,null);active=q;},endQuery:()=>{assert(active);active=null;},
  deleteQuery:q=>{assert(!deleted.has(q));deleted.add(q);},getQueryParameter:(q,p)=>{if(p===2)return available;assert(available);resultReads++;return q.id*1000;}};
 return{gl,available:()=>{available=true;},disjoint:()=>{disjoint=true;},counts:()=>({next,deleted:deleted.size,active,resultReads})};
}
await runEngineGate('N08','engine-product-development/1','controller-gpu-stages-observer','DIAGNOSTIC_INTERVAL_LIFECYCLE_NOT_GPU_PERFORMANCE',[
 {id:'sequential-queries-same-fence-independent-results-and-clock-bounds',run(){
  const d=device(),foreign=device();let clock=0;const o=new ControllerGpuStageObserver(()=>++clock);assert.equal(o.begin(d.gl,work),undefined);o.start();
  const h=o.begin(d.gl,work);o.gather(h);o.end(h);o.fence(d.gl,17);o.poll(foreign.gl);o.poll(d.gl);assert.equal(d.counts().resultReads,0);
  d.available();o.poll(d.gl);o.stop();const r=o.report(),a=r.deformation.rows[0],b=r.gather.rows[0];
  assert.equal(a.fenceId,17);assert.equal(b.fenceId,17);assert.equal(a.nanoseconds,1000);assert.equal(b.nanoseconds,2000);
  assert(a.beginMs<a.endMs&&a.endMs<b.beginMs&&b.beginMs<b.endMs);assert.deepEqual(d.counts(),{next:2,deleted:2,active:null,resultReads:2});
  r.deformation.rows[0].nanoseconds=99;assert.equal(o.report().deformation.rows[0].nanoseconds,1000);
  assert.throws(()=>o.start(),/ALREADY_STARTED/);return{intervals:2,sameFence:17,noNestedQueries:true,noPrematureResult:true,ownedAfterStop:0};
 }},
 {id:'cancellation-invalid-and-incomplete-stage-never-invent-results',run(){
  for(const phase of [0,1,2]){const d=device(),o=new ControllerGpuStageObserver();o.start();const h=o.begin(d.gl,work);if(phase>0)o.gather(h);if(phase>1)o.end(h);o.cancel(h);o.stop();const r=o.report();assert.equal(r.deformation.rows[0].status,'CANCELED');assert(r.gather.rows.every(row=>row.status==='CANCELED'));assert.equal(d.counts().active,null);assert.equal(d.counts().next,d.counts().deleted);}
  const d=device(),o=new ControllerGpuStageObserver();o.start();const h=o.begin(d.gl,work);assert.throws(()=>o.end(h),/END_ORDER/);o.gather(h);assert.throws(()=>o.gather(h),/GATHER_ORDER/);o.end(h);o.fence(d.gl,1);d.disjoint();o.poll(d.gl);o.stop();assert.equal(o.report().deformation.status,'INVALID');assert.equal(o.report().gather.status,'INVALID');assert.equal(d.counts().next,d.counts().deleted);
  const p=device(),pending=new ControllerGpuStageObserver();pending.start();pending.begin(p.gl,work);pending.stop();assert.equal(pending.report().deformation.rows[0].status,'ACTIVE');assert.equal(pending.report().gather.rows.length,0);assert.equal(p.counts().active,null);return{cancellationStages:3,invalidBoth:true,incompleteExplicit:true};
 }}
],[import.meta.filename,'scripts/engine-product/controller-gpu-stage-observer.ts','scripts/engine-product/controller-gpu-timeline-observer.ts','docs/development/contracts/N08-CONTROLLER-GPU-STAGES.json']);
