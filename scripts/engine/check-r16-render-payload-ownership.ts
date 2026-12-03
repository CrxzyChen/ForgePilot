import assert from 'node:assert/strict';
import { RuntimePublicationEncoder, type RuntimePublication } from '../../studio/workspace/native-runtime-publication.ts';
import { subscribeRuntimePublications } from '../../studio/workspace/runtime-publication-subscription.ts';
import type { RuntimeSessionSummary } from '../../studio/workspace/workspace-types.ts';
import type { RuntimeRenderSnapshot } from '../../studio/contracts/runtime-session-protocol.ts';
import { runEngineGate } from './evidence.ts';
const payload=()=>({activeSceneId:'scene:ownership',cameras:[{id:'camera:one',space:'2d',primary:true,clearColor:[0,0,1,1]}],drawables:[],lights:[],resources:[]}) as unknown as RuntimeRenderSnapshot['payload'];
const runtime=(tick:number,p=payload()):RuntimeSessionSummary=>({backend:'game-runtime',sessionId:'session:ownership',generation:1,executionRevision:'revision:ownership',sequence:tick,tick,seed:16,status:'running',stateHash:null,durationMs:null,
 renderSnapshot:{protocolVersion:'3.0.0-preview.1',kind:'render.snapshot',sessionId:'session:ownership',generation:1,sequence:tick,tick,payload:p}});
function subscription(){let receive!:(value:RuntimePublication)=>void;const rows:RuntimeSessionSummary[]=[];let removed=0,refreshes=0;const close=subscribeRuntimePublications(listener=>{receive=listener;return()=>{removed++;};},async()=>{refreshes++;},r=>rows.push(r));return{receive,rows,close,work:()=>({removed,refreshes})};}
const frame=(s:ReturnType<typeof subscription>)=>s.rows.at(-1)!.renderSnapshot!;
await runEngineGate('R16','r16-game-ui-audio/1','render-payload-ownership',process.argv.includes('--baseline')?'BASELINE':'INTERNAL_IMMUTABLE_RENDER_RECEIVER_NOT_RSS_QUALIFICATION',[
 {id:'600-ordered-encoder-reuse-publications-no-warm-payload-traversals',run(){
  const s=subscription(),encoder=new RuntimePublicationEncoder(),p=payload();const first=structuredClone(encoder.encode(runtime(0,p)));s.receive(first);const owned=frame(s).payload;
  assert.deepEqual(owned,p);const ownKeys=Reflect.ownKeys;let traversals=0;Reflect.ownKeys=function(value){traversals++;return ownKeys(value);};
  try{for(let tick=1;tick<=600;tick++){const wire=structuredClone(encoder.encode(runtime(tick,p)));assert.equal(wire.render.kind,'reuse');s.receive(wire);assert.equal(frame(s).tick,tick);assert.equal(frame(s).payload,owned);}}finally{Reflect.ownKeys=ownKeys;s.close();}
  assert.equal(traversals,0);assert.equal(s.rows.length,601);assert.deepEqual(s.work(),{removed:1,refreshes:1});const count=s.rows.length;s.receive(first);assert.equal(s.rows.length,count);
  return{ticks:600,warmOwnKeyTraversals:traversals,lateCallbackIgnored:true};
 }},
 {id:'cold-mutable-bridge-reset-becomes-deeply-immutable-without-freezing-caller',run(){
  const s=subscription(),encoder=new RuntimePublicationEncoder(),wire=structuredClone(encoder.encode(runtime(0)));assert(wire.render.kind==='replace'&&wire.render.snapshot);const raw=wire.render.snapshot.payload;
  s.receive(wire);const received=frame(s).payload;s.close();assert.deepEqual(received,raw);
  assert(!Object.isFrozen(raw)&&!Object.isFrozen(raw.cameras));assert(Object.isFrozen(received)&&Object.isFrozen(received.cameras)&&Object.isFrozen(received.cameras[0]!.clearColor));assert.notEqual(received,raw);
  return{detached:true,deeplyFrozen:true,callerUnfrozen:true};
 }},
 {id:'independent-subscribers-detach-caller-mutation',run(){
  const a=subscription(),b=subscription(),encoder=new RuntimePublicationEncoder(),wire=structuredClone(encoder.encode(runtime(0)));assert(wire.render.kind==='replace'&&wire.render.snapshot);
  a.receive(wire);b.receive(wire);const av=frame(a).payload,bv=frame(b).payload;a.close();b.close();
  (wire.render.snapshot.payload.cameras[0]!.clearColor as unknown as number[])[0]=1;
  assert.equal(av.cameras[0]!.clearColor![0],0);assert.equal(bv.cameras[0]!.clearColor![0],0);assert.notEqual(av,bv);return{independentOwners:2,callerMutationVisible:false};
 }},
 {id:'changed-camera-delta-retains-unaffected-owned-arrays',run(){
  const s=subscription(),encoder=new RuntimePublicationEncoder(),p=payload();s.receive(structuredClone(encoder.encode(runtime(0,p))));const before=frame(s).payload;
  const next={...p,cameras:[{...p.cameras[0]!,clearColor:[1,0,0,1] as const}]};const wire=structuredClone(encoder.encode(runtime(1,next)));assert.equal(wire.render.kind,'delta');s.receive(wire);const after=frame(s).payload;s.close();
  assert.deepEqual(after,next);assert.equal(after.drawables,before.drawables);assert.equal(after.resources,before.resources);assert.notEqual(after.cameras,before.cameras);return{delta:true,unchangedRowsShared:true};
 }},
],['scripts/engine/check-r16-render-payload-ownership.ts','docs/testing/R16-RENDER-PAYLOAD-OWNERSHIP.json','studio/workspace/native-runtime-publication.ts','studio/workspace/runtime-publication-subscription.ts','studio/presentation/native-render-bridge.ts','studio/resource-validation/native-immutable-data.ts','studio/electron/renderer/EngineViewport.tsx','scripts/engine/evidence.ts','package-lock.json']);
