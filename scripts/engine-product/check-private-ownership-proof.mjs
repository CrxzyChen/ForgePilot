import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,cpSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {NativeSessionHost} from '../../studio/workspace/session-host-service.ts';
import {runEngineGate,hashFile} from '../engine/evidence.ts';

const contract='docs/development/contracts/N08-PRIVATE-OWNERSHIP-PROOF.json';
const spec=JSON.parse(readFileSync(contract,'utf8')),frozen=spec.sources[0];
assert.equal(hashFile(frozen.snapshot),frozen.sha256);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/private-ownership-proof-check-'));
const modules=[],files=[],sources=new Set();
for(const [index,path]of [frozen.snapshot,frozen.path].entries()){
 const generated=join(out,'owner-'+index+'.mjs');
 const b=await build({stdin:{contents:readFileSync(path,'utf8')+'\nexport {packRuntimeControllerPublication} from "./native-runtime-controller-transport.ts";',loader:'ts',resolveDir:dirname(frozen.path)},bundle:true,platform:'node',format:'esm',packages:'external',outfile:generated,metafile:true,logLevel:'silent'});
 Object.keys(b.metafile.inputs).filter(p=>p!=='<stdin>').forEach(p=>sources.add(p));
 modules.push(await import(pathToFileURL(generated).href));files.push(generated);
}
const preparedPath='artifacts/engine-product/N08/input-capture-page-prepared-fmBq4x/prepared.json';
const prepared=JSON.parse(readFileSync(preparedPath,'utf8'));
for(const[p,h]of Object.entries(prepared.projectHashes))assert.equal(hashFile(p),h,p);
const project=join(out,'project');cpSync(prepared.project,project,{recursive:true});
const binary=resolve('target/debug/game-runtime.exe');
function counted(own,value){
 const add=WeakSet.prototype.add,freeze=Object.freeze;let adds=0,freezes=0;
 WeakSet.prototype.add=function(v){adds++;return add.call(this,v);};
 Object.freeze=function(v){freezes++;return freeze(v);};
 try{return{result:own(value),counts:{adds,freezes}};}
 finally{WeakSet.prototype.add=add;Object.freeze=freeze;}
}
let numericFixture;
await runEngineGate('N08','engine-product-development/1','private-ownership-proof','ACTUAL_PRIVATE_GRAPH_SINGLE_PROOF_DIFFERENTIAL_NOT_INPUT_QUALIFICATION',[
 {id:'136actual-worker-ticks-complete-publication-parity-and-one-less-weak-registration-per-frozen-node',async run(){
  const host=await NativeSessionHost.open(project,binary,{render:true,seed:1801,componentObservation:'presentation-audio2-components/1'});
  const actors=modules.map(api=>({api,encoder:new api.RuntimePublicationEncoder('immutable-transport'),own:api.createRuntimeRenderPayloadOwner('message-port-transfer/1'),state:undefined,adds:0,freezes:0}));
  try{for(let tick=0;tick<=136;tick++){
   if(tick)assert.equal((await host.advanceSummary([[]])).failure,null);
   const identity=host.identity;assert.equal(identity.tick,tick);
   const expected={status:'running',sessionId:identity.session,executionRevision:identity.revision,generation:1,sequence:tick,tick,seed:1801,durationMs:null,stateHash:null,renderSnapshot:host.renderSnapshot(1,tick),nativeAudioSnapshot:host.audioSnapshot()};
   for(const a of actors){
    const wire=structuredClone(a.api.packRuntimeControllerPublication(a.encoder.encode(expected)));
    a.state=a.api.applyRuntimePublication(a.state,wire,'message-port-transfer/1');
    const result=counted(a.own,a.state.renderSnapshot.payload);a.state.renderSnapshot.payload=result.result;
    a.adds+=result.counts.adds;a.freezes+=result.counts.freezes;
    assert(a.api.isPrivateRuntimeRenderData(result.result));assert(Object.isFrozen(result.result.drawables));
    assert.deepEqual(counted(a.own,result.result).counts,{adds:0,freezes:0});
   }
   assert.deepEqual(actors[1].state,actors[0].state);
   assert.deepEqual(actors[1].state.renderSnapshot.payload,expected.renderSnapshot.payload);
   if(tick===136){const p=expected.renderSnapshot.payload;numericFixture={drawables:p.drawables,cameras:p.cameras,lights:p.lights,resources:p.resources};}
  }}finally{await host.close();}
  const before=actors[0],after=actors[1];assert(before.freezes>10000);
  assert.equal(before.freezes,after.freezes);assert.equal(before.adds,before.freezes*3);assert.equal(after.adds,after.freezes*2);
  const result={ticks:136,snapshots:137,original:{adds:before.adds,freezes:before.freezes},current:{adds:after.adds,freezes:after.freezes},duplicateRegistrationsRemoved:before.adds-after.adds,completeValuesEqual:true};
  const path=join(out,'work.json');writeFileSync(path,JSON.stringify(result));files.push(path);return result;
 }},
 {id:'sparse-named-shared-and-inherited-keys-private-proof-and-cross-owner-reuse',run(){
  const rows=[];
  for(const api of modules){
   const own=api.createRuntimeRenderPayloadOwner('message-port-transfer/1'),shared={n:-0},array=new Array(4);
   array[2]=shared;array.extra={n:2};Object.defineProperty(array,'hidden',{value:{unvisited:true},enumerable:false});
   const symbol=Symbol('hidden'),root={array,shared};root[symbol]={unvisited:true};
   const inherited={unvisited:true};Object.defineProperty(Object.prototype,'__n08Inherited',{value:inherited,enumerable:true,configurable:true});
   try{assert.equal(own(root),root);assert(!Object.isFrozen(inherited));}finally{delete Object.prototype.__n08Inherited;}
   assert.equal(array[2],shared);assert(!(0 in array));assert(Object.is(shared.n,-0));
   assert(Object.isFrozen(root)&&Object.isFrozen(array)&&Object.isFrozen(shared)&&Object.isFrozen(array.extra));
   assert(!Object.isFrozen(array.hidden)&&!Object.isFrozen(root[symbol]));
   assert(api.isPrivateRuntimeRenderData(root)&&api.isPrivateRuntimeRenderData(array.extra));
   const second=counted(api.createRuntimeRenderPayloadOwner('message-port-transfer/1'),root);
   assert.equal(second.result,root);rows.push(second.counts);
  }
  assert(rows[0].freezes>0);assert.deepEqual(rows[1],{adds:0,freezes:0});return{implementations:2,crossOwner:rows,ownEnumerableSemantics:true};
 }},
 {id:'cycle-prototype-freeze-failure-never-prove-failed-root-and-recovery-still-valid',run(){
  let rejected=0;
  for(const api of modules){
   const own=api.createRuntimeRenderPayloadOwner('message-port-transfer/1');
   const cycle={leaf:{n:1}};cycle.self=cycle;
   assert.throws(()=>own(cycle),/RUNTIME_RENDER_TRANSPORT_CYCLE/);rejected++;
   assert(!api.isPrivateRuntimeRenderData(cycle)&&!Object.isFrozen(cycle));
   assert(api.isPrivateRuntimeRenderData(cycle.leaf));delete cycle.self;assert.equal(own(cycle),cycle);
   for(const value of [new Date(),new Map(),Object.create({unexpected:true})]){assert.throws(()=>own(value),/RUNTIME_RENDER_TRANSPORT_DTO/);assert(!api.isPrivateRuntimeRenderData(value));rejected++;}
   const target={leaf:{n:2}},proxy=new Proxy(target,{preventExtensions(){throw Error('INJECTED_FREEZE_FAILURE');}});
   assert.throws(()=>own(proxy),/INJECTED_FREEZE_FAILURE/);rejected++;
   assert(!api.isPrivateRuntimeRenderData(proxy));assert(api.isPrivateRuntimeRenderData(target.leaf));
   assert.equal(own(target),target);assert(api.isPrivateRuntimeRenderData(target));
  }
  return{rejected,failedRootUnproved:true,successfulChildrenRemainValid:true};
 }},
 {id:'generic-bridge-copy-remains-detached-and-mutable-inputs-rechecked',run(){
  for(const api of modules){
   const own=api.createRuntimeRenderPayloadOwner(),input={nested:{n:1},array:[1,2]};
   const first=own(input);assert.notEqual(first,input);assert.notEqual(first.nested,input.nested);
   assert(Object.isFrozen(first)&&Object.isFrozen(first.nested));assert(!api.isPrivateRuntimeRenderData(first));
   input.nested.n=2;input.array[0]=3;const second=own(input);assert.equal(first.nested.n,1);assert.equal(second.nested.n,2);assert.equal(first.array[0],1);assert.equal(second.array[0],3);
   const privateValue=api.createRuntimeRenderPayloadOwner('message-port-transfer/1')({n:3});assert.equal(own(privateValue),privateValue);
   assert.throws(()=>api.createRuntimeRenderPayloadOwner('invalid'),/RUNTIME_RENDER_TRANSPORT_OWNERSHIP/);
  }
  return{implementations:2,genericDetached:true,unknownOwnershipRejected:true};
 }},
 {id:'paired-owner-cpu-diagnostic-excludes-clone-and-does-not-qualify-input',run(){
  assert(numericFixture);const samples=[[],[]];
  for(let i=0;i<36;i++)for(const index of i%2?[1,0]:[0,1]){
   const value=structuredClone(numericFixture),own=modules[index].createRuntimeRenderPayloadOwner('message-port-transfer/1');
   const started=performance.now();own(value);const elapsed=performance.now()-started;
   if(i>=6)samples[index].push(elapsed);assert(Object.isFrozen(value));
  }
  const stats=values=>{const a=[...values].sort((x,y)=>x-y);return{samples:a.length,p50:(a[14]+a[15])/2,p95:a[28],maximum:a.at(-1)};};
  return{original:stats(samples[0]),current:stats(samples[1]),samples,scope:'Paired fresh graphs from actual snapshot drawables/cameras/lights/resources; clone outside timing. CPU diagnostic, not renderer input or retained-heap qualification.'};
 }},
],[import.meta.filename,contract,frozen.path,frozen.snapshot,preparedPath,binary,...sources,...Object.keys(prepared.projectHashes)],()=>files);
