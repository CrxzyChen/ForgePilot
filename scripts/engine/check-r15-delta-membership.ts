import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {NativeSessionHost} from '../../studio/workspace/session-host-service.ts';
import {RuntimePublicationEncoder,applyRuntimePublication} from '../../studio/workspace/native-runtime-publication.ts';
import {packRuntimeControllerPublication} from '../../studio/workspace/native-runtime-controller-transport.ts';
import type {RuntimeSessionSummary} from '../../studio/workspace/workspace-types.ts';
import {createControllerInputProjectFixture} from './controller-input-project-fixture.ts';
import {runEngineGate,hashFile} from './evidence.ts';
import {nativeRuntimeEvidenceSources} from '../r10/native-runtime-sources.ts';
const baseline='artifacts/engine-functional/R15/delta-membership-before/run-5KvXzp/result.json',b=JSON.parse(readFileSync(baseline,'utf8')),oraclePath=b.cases[0].details.oracle;assert.equal(hashFile(oraclePath),b.cases[0].details.oracleSha256);const oracle=await import(pathToFileURL(oraclePath).href);
mkdirSync('artifacts/engine-functional/r15-delta-membership',{recursive:true});const out=mkdtempSync(resolve('artifacts/engine-functional/r15-delta-membership/run-')),files:string[]=[oraclePath];
const deps=await build({entryPoints:['scripts/engine/check-r15-delta-membership.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
let finalDelivery:any,finalBase:any;
await runEngineGate('R15','r15-render-animation/1','delta-membership-validation','CONSTRUCTION_ORIGINAL_RECEIVER_ORACLE_NOT_DEFAULT_INPUT_QUALIFICATION',[
 {id:'actual720native-tick-publications-all-fields-672drawables-and-original-linear-membership-work',async run(){
  const f=createControllerInputProjectFixture(out),host=await NativeSessionHost.open(f.root,resolve('target/release/game-runtime.exe'),{render:true}),encoder=new RuntimePublicationEncoder('immutable-transport');let actual:RuntimeSessionSummary|undefined,expected:RuntimeSessionSummary|undefined,comparisons=0,originalIncludes=0,currentIncludes=0,mode='none';
  const includes=Array.prototype.includes;Array.prototype.includes=function(value,...rest){if(this.length>=672&&typeof value==='string'){if(mode==='original')originalIncludes++;if(mode==='current')currentIncludes++;}return includes.call(this,value,...rest);};
  const compare=()=>{const runtime:RuntimeSessionSummary={status:'running',sessionId:host.identity!.session as `session:${string}`,executionRevision:host.identity!.revision,tick:host.tick,generation:1,sequence:comparisons,seed:1601,durationMs:null,stateHash:null,renderSnapshot:host.renderSnapshot(1,comparisons)};
   const delivery=packRuntimeControllerPublication(encoder.encode(runtime)),a=structuredClone(delivery),e=structuredClone(delivery);finalBase=actual;finalDelivery=a;try{mode='current';actual=applyRuntimePublication(actual,a);mode='original';expected=oracle.applyRuntimePublication(expected,e);}finally{mode='none';}assert.deepEqual(actual,expected);assert.deepEqual(actual,structuredClone(runtime));assert.equal(actual.renderSnapshot!.payload.drawables.length,672);comparisons++;
  };
  try{compare();for(let tick=0;tick<720;tick++){assert.equal((await host.advance([[{action:'render:marker',phase:'value',value:tick%2}]])).failure,null);compare();}assert(originalIncludes>=720*160);assert.equal(currentIncludes,0);}
  finally{Array.prototype.includes=includes;await host.close();await NativeSessionHost.shutdownIdleWorkers();}
  const report=join(out,'comparison.json');writeFileSync(report,JSON.stringify({comparisons,sourceTicks:720,drawables:672,originalIncludes,currentIncludes,scope:'Complete current packet field/pose equality vs frozen original receiver; linear includes calls only on672+ entry arrays. Work counts not CPU or default input/RSS qualification.'},null,2));files.push(report,...readdirSync(f.root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)));return{report,comparisons,originalIncludes,currentIncludes,qualification:'NOT_RUN'};
 }},
 {id:'original-malformed-membership-order-types-identities-late-values-and-previous-frame-retention',run(){
  assert(finalDelivery&&finalBase);const mutations:Array<(v:any)=>void>=[v=>v.render.patch.drawables.changed.push(v.render.patch.drawables.changed[0]),v=>v.render.patch.drawables.changed[0].id='unknown',v=>v.render.patch.drawables.changed[0].id='',v=>v.render.patch.drawables.changed[0].id=17,v=>v.render.patch.drawables.changed=null,v=>v.render.patch.drawables.order=['unknown'],v=>v.render.patch.drawables.order=['same','same'],v=>v.render.patch.drawables.order=[null],v=>v.render.patch.drawables.order={},v=>v.render.baseSequence++,v=>v.render.snapshot.sequence--,v=>v.runtime.executionRevision='stale',v=>v.runtime.tick++,v=>v.controller.observation.actors[31].committedTick++,v=>new DataView(v.controller.values).setFloat64(v.controller.values.byteLength-8,NaN,true)];let rejected=0;
  for(const mutate of mutations){const a=structuredClone(finalDelivery),e=structuredClone(finalDelivery);mutate(a);mutate(e);let actualError:any,originalError:any,accepted=finalBase;try{accepted=applyRuntimePublication(finalBase,a)}catch(x){actualError=x}try{oracle.applyRuntimePublication(finalBase,e)}catch(x){originalError=x}assert(actualError&&originalError);assert.equal(actualError.code,originalError.code);assert.equal(actualError.message,originalError.message);assert.equal(accepted,finalBase);rejected++;}return{rejected,originalErrorAndAtomicityPreserved:true,noCachedUntrustedOrderOrValidationSkip:true};
 }}
],['scripts/engine/check-r15-delta-membership.ts','docs/design/R15-DELTA-MEMBERSHIP-VALIDATION-CONTRACT.json',baseline,oraclePath,...Object.keys(deps.metafile!.inputs),...nativeRuntimeEvidenceSources(),'target/release/game-runtime.exe'],()=>files);
