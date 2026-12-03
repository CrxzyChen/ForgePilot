import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {NativeRunLoopClient} from '../../studio/runtime-host/adapters/native-run-loop-client.ts';
import {runEngineGate} from '../engine/evidence.ts';

function transport(event=()=>{}) {
  const child=new EventEmitter(),writes=[];let kills=0;
  child.stdin=Object.assign(new EventEmitter(),{write:s=>{writes.push(JSON.parse(s));return true;}});
  child.stdout=new EventEmitter();child.stderr=new EventEmitter();
  child.kill=()=>{kills++;queueMicrotask(()=>child.emit('close',null,'SIGTERM'));return true;};
  const client=new NativeRunLoopClient({projectRoot:'.',executable:'never-spawned.exe',transportFactory:()=>child,event});
  return {client,child,writes,get kills(){return kills;}};
}
const envelope=(event='commit',serial=1)=>({version:'native-run-loop/1',event,id:0,serial,ok:true,result:{label:'测试'},inputs:[]});
function frame(value,body=Buffer.alloc(0)) {
  const json=Buffer.from(JSON.stringify(value)),prefix=Buffer.alloc(12);
  prefix.write('NBF1');prefix.writeUInt32LE(json.length,4);prefix.writeUInt32LE(body.length,8);
  return Buffer.concat([prefix,json,body]);
}
function empty(client) {assert(Object.values(client.residency).every(n=>n===0));}
await runEngineGate('N08','engine-product-development/1','native-run-loop-client',
  'BOUNDED_TRANSPORT_NEGATIVE_AND_PARENT_OWNERSHIP_NOT_NATIVE_WORLD_ADMISSION',[
  {id:'fragmented-utf8-binary-and-coalesced-frames-retain-monotonic-receipts',async run(){
    const events=[],s=transport(e=>events.push(e));
    const pending=s.client.request({op:'pause',session:'session:x',revision:'a'});
    const reply={...envelope('reply',0),id:s.writes[0].id};
    const body=Buffer.alloc(8);body.writeDoubleLE(-0);
    const binary={...envelope(),result:{version:'native-advance-controller/1',pose:{
      version:'native-animation-pose-binary-f64/1',observation:{},layouts:[],rawBytes:8}}};
    const bytes=frame(binary,body);
    for(let i=0;i<bytes.length;i++)s.child.stdout.emit('data',bytes.subarray(i,i+1));
    assert.equal(events.length,1);assert(Object.is(events[0].result.pose.values.readDoubleLE(),-0));
    s.child.stdout.emit('data',Buffer.concat([frame(reply),frame(envelope('commit',2))]));
    assert.deepEqual(await pending,{label:'测试'});assert.equal(events.length,2);
    assert.equal(s.writes.length,1,'No automatic credit before consumer admission');
    s.client.ack(2);assert.equal(s.writes.length,2);assert.deepEqual(s.writes[1].command,{op:'ack',through:2});
    assert.throws(()=>s.client.ack(2));assert.throws(()=>s.client.ack(3));
    await s.client.dispose();empty(s.client);assert.equal(s.kills,1);
    return {fragmentation:'every byte',coalesced:2,signedZero:true,creditAfterAdmission:true,parentRetired:true};
  }},
  {id:'corrupt-prefix-envelope-order-body-and-input-receipts-fail-closed',async run(){
    const variants=[
      ()=>{const b=frame(envelope());b.write('BAD!');return b;},
      ()=>{const b=frame(envelope());b.writeUInt32LE(4*1024*1024,4);return b;},
      ()=>{const b=frame(envelope());b.writeUInt32LE(7,8);return b;},
      ()=>frame({...envelope(),version:'foreign'}),
      ()=>frame({...envelope(),extra:true}),
      ()=>frame({...envelope(),serial:2}),
      ()=>frame({...envelope(),id:1}),
      ()=>frame({...envelope(),event:'unknown'}),
      ()=>frame({...envelope(),inputs:[{token:1,tick:-1}]}),
      ()=>frame({...envelope(),inputs:[{token:0,tick:0}]}),
      ()=>frame({...envelope(),inputs:[{token:1,tick:0,extra:0}]}),
      ()=>frame(envelope(),Buffer.alloc(8)),
      ()=>frame({...envelope('paused',0),inputs:[{token:1,tick:0}]}),
      ()=>frame({...envelope('reply',0),id:1}),
      ()=>frame({...envelope(),ok:false,error:{code:0,detail:'bad'}}),
      ()=>{const b=frame(envelope());b[12]=0xff;return b;},
    ];
    for(const corrupt of variants) {
      const s=transport();s.child.stdout.emit('data',corrupt());
      assert.equal(s.client.failure?.code,'RUN_CLIENT_FRAME');
      await s.client.closed;empty(s.client);assert.equal(s.kills,1);
    }
    return {negativeControls:variants.length,failClosed:true};
  }},
  {id:'truncated-peer-close-rejects-active-command-and-clears-partial-frame',async run(){
    for(const cut of [1,11,12,30]) {
      const s=transport();const pending=s.client.request({op:'pause'}).catch(e=>e);
      s.child.stdout.emit('data',frame(envelope()).subarray(0,cut));
      s.child.emit('close',0,null);assert.equal((await pending).code,'RUN_CLIENT_TRUNCATED');
      await s.client.closed;empty(s.client);assert.equal(s.kills,0);
    }
    return {truncatedBoundaries:4,noUnconfirmedSuccess:true};
  }},
  {id:'regular-release-and-retirement-capacities-are-separate-and-exhaustion-retires',async run(){
    const s=transport(),pending=[];
    for(let i=0;i<16;i++)pending.push(s.client.request({op:'pause'}).catch(e=>e));
    await assert.rejects(()=>s.client.request({op:'pause'}),e=>e.code==='RUN_CLIENT_QUEUE');
    assert.equal(s.kills,0);
    for(let i=0;i<256;i++)pending.push(s.client.request({op:'release',token:i+1}).catch(e=>e));
    pending.push(s.client.request({op:'close'}).catch(e=>e));
    assert.equal(s.writes.length,1,'No burst of queued commands into native mailbox');
    await assert.rejects(()=>s.client.request({op:'release',token:257}),e=>e.code==='RUN_CLIENT_QUEUE');
    const results=await Promise.all(pending);assert.equal(results.length,273);assert(results.every(e=>e.code==='RUN_CLIENT_QUEUE'));
    await s.client.closed;empty(s.client);assert.equal(s.kills,1);
    return {ordinary:16,release:256,retirement:1,allRejectedOnReleaseExhaustion:273};
  }},
  {id:'throwing-or-async-receipt-consumer-cannot-silently-return-credit',async run(){
    for(const event of [()=>{throw Error('consumer failure');},async()=>{}]) {
      const s=transport(event);s.child.stdout.emit('data',frame(envelope()));
      await s.client.closed;assert.equal(s.client.failure?.code,'RUN_CLIENT_FRAME');
      assert.equal(s.writes.length,0);empty(s.client);
    }
    return {negativeConsumers:2,implicitAcknowledgements:0};
  }},
  {id:'command-domain-error-does-not-discard-the-following-valid-request',async run(){
    const s=transport();
    const first=s.client.request({op:'input'}).catch(e=>e),second=s.client.request({op:'pause'});
    s.child.stdout.emit('data',frame({version:'native-run-loop/1',event:'reply',id:1,serial:0,ok:false,
      error:{code:'SDK_INPUT_DECLARATION',detail:'unknown action'},inputs:[]}));
    assert.equal((await first).code,'SDK_INPUT_DECLARATION');assert.equal(s.kills,0);
    assert.equal(s.writes.length,2);assert.equal(s.writes[1].id,2);
    s.child.stdout.emit('data',frame({...envelope('reply',0),id:2}));
    assert.deepEqual(await second,{label:'测试'});
    await s.client.dispose();empty(s.client);return {rejectedBeforeAdmission:true,nextControlRetained:true};
  }},
  {id:'captured-cold-source-preserves-original-number-bytes-and-measures-wire-once',async run(){
    const s=transport(),pending=s.client.request({op:'execute',request:{checkpoint:{value:-0}}},{captureFrame:true,preserveSignedZero:true});
    assert(Object.is(s.writes[0].command.request.checkpoint.value,-0));
    const raw='{"version":"native-run-loop/1","event":"reply","id":1,"serial":0,"ok":true,"result":{"value":-0.0,"decimal":1.2345678901234567,"nested":{"value":-0}},"inputs":[]}';
    const prefix=Buffer.alloc(12),json=Buffer.from(raw);prefix.write('NBF1');prefix.writeUInt32LE(json.length,4);
    const wire=Buffer.concat([prefix,json]);s.child.stdout.emit('data',wire);
    const result=await pending;assert(Object.is(result.value,-0));
    assert.equal(s.client.takeReplyFrame(result),'{"ok":true,"result":{"value":-0.0,"decimal":1.2345678901234567,"nested":{"value":-0}}}\n');
    assert.equal(s.client.takeReplyFrame(result),undefined);
    assert.equal(s.client.work.receivedBytes,wire.length);assert.equal(s.client.work.dispatchedRequests,1);
    await s.client.dispose();empty(s.client);return{sourceNumbersUnchanged:true,captureConsumedOnce:true,receivedBytes:wire.length};
  }},
],[import.meta.filename,'studio/runtime-host/adapters/native-run-loop-client.ts',
  'studio/runtime-host/adapters/native-binary-pose-frame.ts','studio/runtime-host/native-json-number.ts','docs/development/contracts/N08-NATIVE-RUN-LOOP.json']);
