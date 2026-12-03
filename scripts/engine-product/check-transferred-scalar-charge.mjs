import assert from 'node:assert/strict';
import {cpSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {serialize} from 'node:v8';
import {build} from 'esbuild';
import {NativeSessionHost} from '../../studio/workspace/session-host-service.ts';
import {NativeRenderEncoder,NativeRenderDecoder,transferredNativeRenderScalarCharge} from '../../studio/presentation/native-render-bridge.ts';
import {RuntimePublicationCharge} from '../../studio/electron/runtime-publication-charge.ts';
import {RuntimePublicationEncoder} from '../../studio/workspace/native-runtime-publication.ts';
import {packRuntimeControllerPublication} from '../../studio/workspace/native-runtime-controller-transport.ts';
import {ControllerPortLayoutEncoder} from '../../studio/electron/runtime-controller-port-layout.ts';
import {hashFile,runEngineGate} from '../engine/evidence.ts';

const contract='docs/development/contracts/N08-TRANSFERRED-SCALAR-CHARGE.json';
const spec=JSON.parse(readFileSync(contract,'utf8')),before=JSON.parse(readFileSync(spec.before,'utf8'));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/transferred-scalar-charge-'));
const baseline=before.sources.find(r=>r.source.endsWith('runtime-publication-charge.ts'));
assert.equal(hashFile(baseline.snapshot),baseline.sha256);
let baselineCode=readFileSync(baseline.snapshot,'utf8');
baselineCode=baselineCode.replace(/(from )(['"])(\.{1,2}\/[^'"]+)\2/g,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(baseline.source),p)).href));
const baselinePath=join(out,'baseline-charge.ts');writeFileSync(baselinePath,baselineCode);
const Old=(await import(pathToFileURL(baselinePath).href)).RuntimePublicationCharge;
const fixtureOrigin=resolve('artifacts/engine-product/N08/studio-engine-profile-prepared-52WyBM/fixture/mixed');
const prepared=JSON.parse(readFileSync(resolve(fixtureOrigin,'../../prepared.json'),'utf8'));
for(const [p,h] of Object.entries(prepared.projectHashes))assert.equal(hashFile(p),h,p);
const root=join(out,'fixture');cpSync(fixtureOrigin,root,{recursive:true});
const executable=resolve('target/debug/game-runtime.exe');
const dependencies=await build({entryPoints:[import.meta.filename,'studio/workspace/runtime-session-worker.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:join(out,'unused'),metafile:true,logLevel:'silent'});
const artifacts=[baselinePath],outcome=run=>{try{return{value:run()};}catch(error){return{error:error.message};}};
function measured(charge,value,limit){
  const keys=Object.keys;let enumerations=0,scalarValues=0;
  Object.keys=value=>{const proof=value&&typeof value==='object'?transferredNativeRenderScalarCharge(value):undefined;if(proof){enumerations++;scalarValues+=proof.values;}return keys(value);};
  try{return{result:charge.measure(value,limit),enumerations,scalarValues};}finally{Object.keys=keys;}
}
function owned(value){
  const decoder=new NativeRenderDecoder('native-worker-transfer/1');
  decoder.apply(structuredClone(new NativeRenderEncoder().encode({activeSceneId:'scene:scalar',cameras:[],lights:[],resources:[],drawables:[{id:'drawable:scalar',value}]})));
  return decoder.payload.drawables[0].value;
}
function deep(value,count){for(let i=0;i<count;i++)value={child:value};return value;}
await runEngineGate('N08','engine-product-development/1','transferred-scalar-charge','ACTUAL_WORKER_SCALAR_ACCOUNTING_EQUIVALENCE_NOT_PERFORMANCE_QUALIFICATION',[
  {id:'actual136tick32actor-worker-through-speed-transition-exact-byte-visit-cache-and-scalar-work',async run(){
    const session=await NativeSessionHost.open(root,executable,{render:true,seed:1801,componentObservation:'presentation-audio2-components/1'});
    const old=new Old(),current=new RuntimePublicationCharge(),rows=[];
    const publication=new RuntimePublicationEncoder('immutable-transport'),layout=new ControllerPortLayoutEncoder();
    try{
      for(let tick=1;tick<=136;tick++){
        const reply=await session.advanceSummary([[]]);assert.equal(reply.failure,null);
        const frame=session.renderSnapshot(1,tick),snapshot=serialize(frame);
        const state={status:'running',sessionId:frame.sessionId,executionRevision:session.identity.revision,generation:1,sequence:tick,tick,seed:1801,durationMs:null,stateHash:null,renderSnapshot:frame};
        const message={version:'runtime-publication-port/1',kind:'publication',serial:tick,delivery:layout.encode(packRuntimeControllerPublication(publication.encode(state)),tick)};
        const a=measured(old,message,4*1024*1024),b=measured(current,message,4*1024*1024);
        assert.deepEqual(b.result,a.result);assert.equal(b.enumerations,0);
        assert.deepEqual(serialize(frame),snapshot);
        assert.deepEqual(current.measure(message,4*1024*1024),old.measure(message,4*1024*1024));
        rows.push({tick,bytes:a.result.bytes,visited:a.result.visited,beforeScalarEnumerations:a.enumerations,afterScalarEnumerations:b.enumerations,avoidedScalarReads:a.scalarValues});
        if([1,120,121,136].includes(tick)){const path=join(out,`frame-${tick}.bin`);writeFileSync(path,snapshot);artifacts.push(path);}
      }
    }finally{await session.close('retire-compiler');await NativeSessionHost.shutdownIdleWorkers();assert(Object.values(session.residency).every(v=>v===0));}
    assert(rows.some(row=>row.beforeScalarEnumerations>0));
    assert(rows.some(row=>row.tick>120&&row.beforeScalarEnumerations>0));
    const path=join(out,'work.json');writeFileSync(path,JSON.stringify(rows,null,2));artifacts.push(path);
    return{ticks:136,actors:32,exactBytesAndLogicalVisits:true,allFrameBytesPreserved:true,scalarEnumerationsBefore:rows.reduce((n,r)=>n+r.beforeScalarEnumerations,0),scalarEnumerationsAfter:0,avoidedScalarReads:rows.reduce((n,r)=>n+r.avoidedScalarReads,0),work:path,retiredResidency:0};
  }},
  {id:'exact-cold-warm-alias-limits-depth-node-cap-and-unsupported-values-preserve-original-outcomes',run(){
    const values=[owned([]),owned([null,undefined,true,false,NaN,Infinity,-0,'中文😀']),owned({a:1,b:'x'}),owned({a:[1,2],b:{c:true}})];
    const leaf=owned(Array.from({length:16},(_,i)=>i)),alias={left:leaf,right:leaf};values.push(alias,deep(leaf,128),deep(leaf,129));
    const shared=new ArrayBuffer(8,{maxByteLength:64});values.push(Object.freeze({shared}));
    const near=Array(131055).fill(null);near.push(leaf);values.push(near,[...near,null]);
    let comparisons=0;
    for(const value of values){
      const expected=new Old(),actual=new RuntimePublicationCharge();
      const bytes=outcome(()=>new Old().measure(value,64*1024*1024)).value?.bytes;
      for(const limit of [0,31,32,49,50,64,1024,bytes??4096,(bytes??4096)-1,64*1024*1024]){
        assert.deepEqual(outcome(()=>actual.measure(value,limit)),outcome(()=>expected.measure(value,limit)));comparisons++;
      }
    }
    const proof=transferredNativeRenderScalarCharge(leaf);assert(proof&&Object.isFrozen(proof));assert.throws(()=>{proof.bytes=0;});
    assert.equal(transferredNativeRenderScalarCharge(structuredClone(leaf)),undefined);
    const ordinary=new NativeRenderDecoder();ordinary.apply(new NativeRenderEncoder().encode({activeSceneId:'scene:plain',cameras:[],lights:[],resources:[],drawables:[{id:'drawable:plain',value:[1,2]}]}));
    assert.equal(transferredNativeRenderScalarCharge(ordinary.payload.drawables[0].value),undefined);
    let getterCalls=0;const getter=Object.freeze({get x(){getterCalls++;return 1;}}),cycle={};cycle.self=cycle;
    for(const value of [getter,cycle,()=>1,1n,Symbol('bad'),new Date(),new Proxy({x:1},{getOwnPropertyDescriptor:Reflect.getOwnPropertyDescriptor})]){
      assert.deepEqual(outcome(()=>new RuntimePublicationCharge().measure(value,4096)),outcome(()=>new Old().measure(value,4096)));comparisons++;
    }
    assert.equal(getterCalls,0);
    return{comparisons,getterCalls,proofImmutable:true,unregisteredCloneAndGenericDecoderCannotForgeProof:true};
  }},
],[...Object.keys(dependencies.metafile.inputs),executable,contract,spec.before,baseline.snapshot,...Object.keys(prepared.projectHashes)],()=>artifacts);
