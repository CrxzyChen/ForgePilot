import assert from 'node:assert/strict';
import {ControllerGpuTimelineObserver} from './controller-gpu-timeline-observer.ts';
import {runEngineGate} from '../engine/evidence.ts';
const work={outputs:32,chunks:1,outputBytes:4096,firstGatherBytes:4096};
function device(){
 let active=null,next=0,resultReads=0,available=false,disjoint=false,lost=false,supported=true,result=12345;
 const deleted=new Set();
 const gl={CURRENT_QUERY:1,QUERY_RESULT_AVAILABLE:2,QUERY_RESULT:3,
  getExtension:()=>supported?{TIME_ELAPSED_EXT:4,GPU_DISJOINT_EXT:5}:null,
  isContextLost:()=>lost,getParameter:()=>disjoint,getQuery:()=>active,
  createQuery:()=>({id:++next}),beginQuery:(_target,q)=>{assert.equal(active,null);active=q;},endQuery:()=>{assert(active);active=null;},
  deleteQuery:q=>{assert(!deleted.has(q));deleted.add(q);},
  getQueryParameter:(_q,p)=>{if(p===2)return available;assert.equal(p,3);assert(available);resultReads++;return result;},
 };
 return{gl,change:o=>{if('available'in o)available=o.available;if('disjoint'in o)disjoint=o.disjoint;if('lost'in o)lost=o.lost;if('supported'in o)supported=o.supported;if('active'in o)active=o.active;if('result'in o)result=o.result;},counts:()=>({allocated:next,deleted:deleted.size,resultReads,active})};
}
await runEngineGate('N08','engine-product-development/1','controller-gpu-timeline-observer','DIAGNOSTIC_LIFECYCLE_NOT_ACTUAL_GPU_TIMING',[
 {id:'result-read-only-after-availability-and-exact-fence-context-association',run(){
  const d=device(),other=device(),o=new ControllerGpuTimelineObserver();assert.equal(o.begin(d.gl,work),undefined);o.start();
  const h=o.begin(d.gl,work);o.end(h);o.fence(d.gl,17);o.poll(other.gl);o.poll(d.gl);assert.equal(d.counts().resultReads,0);
  d.change({available:true});o.poll(d.gl);o.stop();const r=o.report();assert.equal(r.status,'MEASURED');assert.equal(r.created,1);assert.equal(r.deleted,1);assert.equal(r.live,0);assert.equal(r.rows[0].fenceId,17);assert.equal(r.rows[0].nanoseconds,12345);assert.equal(r.rows[0].status,'MEASURED');assert.equal(d.counts().resultReads,1);
  r.rows[0].nanoseconds=0;assert.equal(o.report().rows[0].nanoseconds,12345);assert.throws(()=>o.start(),/ALREADY_STARTED/);return{availableReads:1,noPrematureResultRead:true,ownedFence:17,retired:1};
 }},
 {id:'unsupported-disjoint-lost-busy-invalid-result-and-cancellation-remain-ineligible',run(){
  const unsupported=device();unsupported.change({supported:false});const absent=new ControllerGpuTimelineObserver();absent.start();assert.equal(absent.begin(unsupported.gl,work),undefined);absent.stop();assert.equal(absent.report().status,'UNAVAILABLE');
  const foreign={id:'foreign'},busy=device();busy.change({active:foreign});const b=new ControllerGpuTimelineObserver();b.start();b.begin(busy.gl,work);b.stop();assert.equal(b.report().status,'INVALID');assert.equal(busy.counts().active,foreign);assert.equal(busy.counts().deleted,0);
  for(const mutation of [{disjoint:true},{lost:true},{available:true,result:NaN}]){const d=device(),o=new ControllerGpuTimelineObserver();o.start();const h=o.begin(d.gl,work);o.end(h);o.fence(d.gl,1);d.change(mutation);o.poll(d.gl);o.stop();assert.equal(o.report().status,'INVALID');assert.equal(o.report().live,0);assert.equal(o.report().created,o.report().deleted);}
  for(const phase of ['active','pending','measured']){const d=device(),o=new ControllerGpuTimelineObserver();o.start();const h=o.begin(d.gl,work);if(phase!=='active'){o.end(h);o.fence(d.gl,1);}if(phase==='measured'){d.change({available:true});o.poll(d.gl);}o.cancel(h);o.stop();assert.equal(o.report().rows[0].status,'CANCELED');assert.equal(d.counts().deleted,1);assert.equal(d.counts().active,null);}
  return{unsupported:true,foreignQueryUntouched:true,invalidVariants:3,canceledPhases:3};
 }},
 {id:'sixteen-live-and1024-total-bounds-and-stop-retirement-preserve-pending-status',run(){
  const d=device(),o=new ControllerGpuTimelineObserver();o.start();for(let i=0;i<16;i++){const h=o.begin(d.gl,work);o.end(h);o.fence(d.gl,i+1);}assert.equal(o.report().live,16);assert.equal(o.begin(d.gl,work),undefined);assert.equal(o.report().status,'INVALID');assert.equal(o.report().deleted,16);o.stop();
  const dd=device(),rows=new ControllerGpuTimelineObserver();dd.change({available:true});rows.start();for(let i=0;i<1024;i++){const h=rows.begin(dd.gl,work);rows.end(h);rows.fence(dd.gl,i+1);rows.poll(dd.gl);}assert.equal(rows.report().rows.length,1024);assert.equal(rows.begin(dd.gl,work),undefined);assert.equal(rows.report().status,'INVALID');rows.stop();assert.equal(rows.report().created,rows.report().deleted);
  const pending=device(),p=new ControllerGpuTimelineObserver();p.start();p.end(p.begin(pending.gl,work));p.fence(pending.gl,1);p.stop();assert.equal(p.report().rows[0].status,'PENDING');assert.equal(p.report().live,0);assert.equal(p.report().deleted,1);
  return{liveLimit:16,rowLimit:1024,zeroQueriesAfterStop:true,pendingNotInventedAsMeasured:true};
 }}
],[import.meta.filename,'scripts/engine-product/controller-gpu-timeline-observer.ts','docs/development/contracts/N08-CONTROLLER-GPU-TIMELINE.json']);
