import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {build} from 'esbuild';
import {NativeRuntimeClient} from '../../studio/runtime-host/adapters/native-runtime-client.ts';
import {runEngineGate} from '../engine/evidence.ts';

class Transport extends EventEmitter {
  stdout=new EventEmitter();stderr=new EventEmitter();stdin=new EventEmitter();writes=[];killed=0;
  constructor(){super();this.stdin.write=s=>{this.writes.push(s);return true;};}
  kill(){this.killed++;queueMicrotask(()=>this.emit('close',0,null));return true;}
}
const command={op:'advance_controller',delivery:'native-animation-pose-binary-f64/1',request:{}};
function start(options={}) {const t=new Transport();const c=new NativeRuntimeClient({executable:'fake',projectRoot:'.',transport:t,...options});return{t,c};}
const request=c=>c.request(command,false,{binaryPose:true});
const body=Buffer.from([0,10,0,0,0,0,240,63]);
const reply={ok:true,result:{version:'native-advance-controller/1',advance:{},actors:[],pose:{version:'native-animation-pose-binary-f64/1',observation:{},layouts:[],rawBytes:8},presentation_failure:null}};
function frame(value=reply,bytes=body) {const json=Buffer.from(JSON.stringify(value)),prefix=Buffer.alloc(12);prefix.write('NBF1');prefix.writeUInt32LE(json.length,4);prefix.writeUInt32LE(bytes.length,8);return Buffer.concat([prefix,json,bytes]);}
const deps=await build({entryPoints:[import.meta.filename],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
await runEngineGate('N08','engine-product-development/1','binary-pose-client','BOUNDED_FRAMING_AND_RETIREMENT_NOT_PERFORMANCE',[
 {id:'all-split-positions-and-bytewise-body-with-newline-preserve-queue-and-legacy-next-reply',async run(){
  const bytes=frame();
  for(let split=1;split<bytes.length;split++){
   const {c,t}=start();const first=request(c),second=c.request({op:'close'});assert.equal(t.writes.length,1);
   t.stdout.emit('data',bytes.subarray(0,split));assert.equal(c.residency.activeRequests,1);assert.equal(t.writes.length,1);
   t.stdout.emit('data',bytes.subarray(split));const result=await first;assert.deepEqual(result.pose.values,body);assert.equal(t.writes.length,2);
   t.stdout.emit('data',Buffer.from('{"ok":true,"result":{"closed":true}}\n'));assert.deepEqual(await second,{closed:true});
   await c.dispose();assert(Object.values(c.residency).every(v=>v===0));assert.equal(t.killed,1);
  }
  const {c,t}=start();const pending=request(c);for(const byte of bytes)t.stdout.emit('data',Buffer.from([byte]));assert.deepEqual((await pending).pose.values,body);await c.dispose();
  return{splitPositions:bytes.length-1,bytewise:true,nextLegacyCommand:true,retired:true};
 }},
 {id:'malformed-prefix-length-version-body-and-surplus-fail-all-queued-with-no-retry',async run(){
  const mutations=[
   b=>{b[0]^=128;return b;},b=>{b.writeUInt32LE(0,4);return b;},
   b=>{b.writeUInt32LE(268435456,4);return b;},b=>{b.writeUInt32LE(963080,8);return b;},
   b=>{b.writeUInt32LE(7,8);return b;},b=>Buffer.concat([b,Buffer.from([0])]),
   ()=>Buffer.from('{"ok":true,"result":{}}\n'),
   ()=>frame({...reply,result:{...reply.result,pose:{...reply.result.pose,rawBytes:16}}}),
   ()=>frame({...reply,result:{...reply.result,pose:{...reply.result.pose,version:'wrong'}}}),
   ()=>frame({...reply,result:{...reply.result,pose:{...reply.result.pose,values:[]}}}),
   ()=>frame({ok:false,error:{code:'FAIL'}},body),()=>frame({...reply,result:{...reply.result,pose:null}},body),
  ];
  for(const mutate of mutations){
   const {c,t}=start();const pending=request(c),queued=c.request({op:'close'});
   const checks=Promise.all([assert.rejects(pending),assert.rejects(queued)]);
   t.stdout.emit('data',mutate(frame()));await checks;await c.closed;
   assert.equal(t.writes.length,1);assert.equal(t.killed,1);assert(Object.values(c.residency).every(v=>v===0));
  }
  return{negativeControls:mutations.length,noFallback:true,noRetry:true,queueRetirement:true};
 }},
 {id:'partial-prefix-and-body-timeout-exit-and-dispose-retire-owned-buffers',async run(){
  for(const length of [1,11,12,frame().length-1])for(const mode of ['timeout','exit','dispose']){
   const {c,t}=start({timeoutMs:20});const pending=request(c),rejection=assert.rejects(pending);
   t.stdout.emit('data',frame().subarray(0,length));assert.equal(c.residency.responseBufferBytes,length);
   if(mode==='exit')t.emit('close',1,null);else if(mode==='dispose')void c.dispose();
   await rejection;await c.closed;assert(Object.values(c.residency).every(v=>v===0));assert.equal(t.writes.length,1);
  }
  return{cases:12,unknownOutcomeFailsClosed:true,allResourcesReleased:true};
 }},
 {id:'explicit-mode-and-zero-body-errors-preserve-structured-failure',async run(){
  const {c,t}=start();await assert.rejects(c.request(command,true,{binaryPose:true}));assert.equal(t.writes.length,0);
  const pending=request(c),rejection=assert.rejects(pending,e=>e.code==='SDK_REQUEST_CONFLICT');
  t.stdout.emit('data',frame({ok:false,error:{code:'SDK_REQUEST_CONFLICT',detail:'fixture'}},Buffer.alloc(0)));await rejection;
  assert.equal(c.residency.activeRequests,0);assert.equal(t.killed,0);
  const next=request(c);t.stdout.emit('data',frame({...reply,result:{...reply.result,pose:null}},Buffer.alloc(0)));assert.equal((await next).pose,null);
  await c.dispose();return{explicitSelection:true,structuredErrors:true,nullPoseReceipt:true};
 }},
],Object.keys(deps.metafile.inputs).filter(p=>p!=='<stdin>'));
