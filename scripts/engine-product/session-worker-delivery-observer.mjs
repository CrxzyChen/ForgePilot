import {performance} from 'node:perf_hooks';
import {HostWaitObserver} from './host-wait-observer.mjs';

/** Same-process monotonic delivery interval; no inspector and no forced GC. */
export class SessionWorkerDeliveryObserver extends HostWaitObserver {
 constructor(options={}) {
  super(options);this.deliveries=new Float64Array(16384*3);this.deliveryCount=0;this.deliveryOverflow=0;
 }
 delivery(tick,worker) {
  const received=performance.now();
  if(!worker||worker.pid!==process.pid||worker.timeOrigin!==performance.timeOrigin||
     !Number.isFinite(worker.posted)||worker.posted>received||!Number.isSafeInteger(tick)) {
   this.fail('WORKER_DELIVERY_CLOCK_IDENTITY');return;
  }
  if(this.deliveryCount===16384){this.deliveryOverflow++;return;}
  const i=this.deliveryCount++*3;
  this.deliveries[i]=tick;this.deliveries[i+1]=worker.posted;this.deliveries[i+2]=received;
 }
 async finish() {
  return {...super.seal(),identity:'n08-session-worker-delivery-phases/1',cpuProfiler:false,
   deliveryCapacity:16384,deliveryWidth:3,deliveryOverflow:this.deliveryOverflow,
   deliveries:Array.from(this.deliveries.subarray(0,this.deliveryCount*3)),
   scope:'Matching process PID and exact performance.timeOrigin. Worker pre-post to main decode includes serialization, delivery and queue wait; GC intersections are measured separately.'};
 }
}
