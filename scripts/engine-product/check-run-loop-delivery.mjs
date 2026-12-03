import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
import {NativeRunLoopDelivery,RUN_LOOP_DELIVERY_LIMITS as limits} from '../../studio/runtime-host/native-run-loop-delivery.ts';
import {runEngineGate} from '../engine/evidence.ts';

const empty=d=>assert(Object.values(d.residency).every(n=>n===0));
await runEngineGate('N08','engine-product-development/1','run-loop-delivery','BOUNDED_CUMULATIVE_PUBLICATION_CREDIT',[
  {id:'cumulative-credit-releases-only-confirmed-prefix-and-drain-joins-tail',async run(){
    const errors=[],d=new NativeRunLoopDelivery(e=>errors.push(e));for(let i=1;i<=32;i++)d.issue(i,100);
    let drained=false;const pending=d.drained().then(()=>{drained=true;});d.acknowledge(16);await Promise.resolve();
    assert.equal(drained,false);assert.equal(d.residency.messages,16);assert.equal(d.residency.bytes,1600);
    d.acknowledge(32);await pending;empty(d);assert.equal(errors.length,0);return{issued:32,prefix:16,joined:true};
  }},
  {id:'count-byte-message-order-and-credit-corruption-retire-metadata',run(){
    const cases=[
      d=>{for(let i=1;i<=64;i++)d.issue(i,1);d.issue(65,1);},
      d=>{for(let i=1;i<=16;i++)d.issue(i,limits.message);d.issue(17,1);},
      d=>d.issue(1,limits.message+1),d=>d.issue(2,1),
      d=>{d.issue(1,1);d.acknowledge(2);},d=>{d.issue(1,1);d.acknowledge(1);d.acknowledge(1);},
      d=>d.issue(1,NaN),d=>d.acknowledge(-1),
    ];
    for(const corrupt of cases){const d=new NativeRunLoopDelivery(()=>{});assert.throws(()=>corrupt(d));empty(d);assert.throws(()=>d.issue(1,1));}
    return{negativeControls:cases.length,countLimit:64,bytesLimit:limits.bytes};
  }},
  {id:'unacknowledged-tail-times-out-and-rejects-retirement-join',async run(){
    let failure;const d=new NativeRunLoopDelivery(e=>{failure=e;});d.issue(1,1);
    const rejected=assert.rejects(d.drained(),e=>e.code==='NATIVE_RUN_DELIVERY_TIMEOUT');
    await Promise.race([rejected,delay(6500).then(()=>{if(!failure)throw Error('Credit timeout did not fire');})]);
    assert.equal(failure.code,'NATIVE_RUN_DELIVERY_TIMEOUT');empty(d);return{deadlineMs:5000,joinRejected:true};
  }},
],[import.meta.filename,'studio/runtime-host/native-run-loop-delivery.ts','docs/development/contracts/N08-RUN-LOOP-WORKER-DELIVERY.json']);
