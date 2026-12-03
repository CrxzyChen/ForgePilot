import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {NativeSessionHost} from '../../studio/workspace/session-host-service.ts';
import {NativeRenderEncoder,applyNativeRenderPatch} from '../../studio/presentation/native-render-bridge.ts';
import {createControllerInputProjectFixture} from './controller-input-project-fixture.ts';
import {runEngineGate,hashFile} from './evidence.ts';
import {nativeRuntimeEvidenceSources} from '../r10/native-runtime-sources.ts';
const baseline='artifacts/engine-functional/R15/stable-delta-apply-before/run-4nes6A/result.json',b=JSON.parse(readFileSync(baseline,'utf8')),oraclePath=b.cases[0].details.oracle;
assert.equal(hashFile(oraclePath),b.cases[0].details.oracleSha256);const oracle=await import(pathToFileURL(oraclePath).href);
mkdirSync('artifacts/engine-functional/r15-stable-delta-apply',{recursive:true});const out=mkdtempSync(resolve('artifacts/engine-functional/r15-stable-delta-apply/run-')),files:string[]=[oraclePath];
const dependencies=await build({entryPoints:['scripts/engine/check-r15-stable-delta-apply.ts'],write:false,bundle:true,platform:'node',format:'esm',packages:'external',metafile:true,logLevel:'silent'});
await runEngineGate('R15','r15-render-animation/1','stable-delta-apply','CONSTRUCTION_ORIGINAL_ORACLE_NOT_DEFAULT_RSS_QUALIFICATION',[
 {id:'actual720native-ticks-672drawables-original-full-delta-values-identities-and-transitions',async run(){
  const f=createControllerInputProjectFixture(out),host=await NativeSessionHost.open(f.root,resolve('target/release/game-runtime.exe'),{render:true}),encoder=new NativeRenderEncoder();let actual:any,expected:any,comparisons=0,originalMapEntries=0,currentMapEntries=0,stableFrames=0;
  const compare=()=>{const payload=host.renderSnapshot(1,comparisons)!.payload,encoded=encoder.encode(payload);assert(encoded);const {controller:_controller,...patch}=encoded;
   const before=actual;actual=applyNativeRenderPatch(actual,patch);expected=oracle.applyNativeRenderPatch(expected,patch);assert.deepEqual(actual,expected);const {controller:_pose,...withoutPose}=payload;assert.deepEqual(actual,withoutPose);comparisons++;
   for(const key of ['drawables','cameras','lights','resources'] as const){const part=patch[key];if(!part.order&&part.changed.length){stableFrames++;originalMapEntries+=before[key].length;currentMapEntries+=part.changed.length;assert(Object.isFrozen(actual[key]));for(let i=0;i<before[key].length;i++)if(!part.changed.some((v:any)=>v.id===before[key][i].id))assert.equal(actual[key][i],before[key][i]);}else if(before&&!part.order)assert.equal(actual[key],before[key]);}
   assert.equal(actual.drawables.length,672);
  };
  try{compare();for(let tick=0;tick<720;tick++){assert.equal((await host.advance([[{action:'render:marker',phase:'value',value:tick%2}]])).failure,null);compare();}assert(stableFrames>=720);assert(currentMapEntries<originalMapEntries);}
  finally{await host.close();await NativeSessionHost.shutdownIdleWorkers();}
  const report=join(out,'comparison.json');writeFileSync(report,JSON.stringify({sourceTicks:720,comparisons,drawablesCompared:comparisons*672,stableFrames,originalMapEntries,currentMapEntries,scope:'Complete actual committed drawable payload vs frozen original bridge, leaf identity and frozen output. Index entry counts are work evidence, not CPU/RSS or end-to-end qualification.'},null,2));files.push(report,...readdirSync(f.root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)));return{report,comparisons,stableFrames,originalMapEntries,currentMapEntries,qualification:'NOT_RUN'};
 }},
 {id:'original-explicit-membership-order-errors-unknown-duplicates-freezing-empty-and-previous-frame-atomicity',run(){
  const payload:any={activeSceneId:'scene:test',cameras:[],lights:[],resources:[],drawables:[{id:'object:a',value:1},{id:'object:b',value:2}]};let comparisons=0;
  const make=(changed:any[],order?:string[])=>({activeSceneId:payload.activeSceneId,cameras:{changed:[]},lights:{changed:[]},resources:{changed:[]},drawables:{changed,...(order?{order}:{})}});
  for(const spec of [make([]),make([{id:'object:b',nested:{n:7}}]),make([{id:'object:b',value:3},{id:'object:b',value:4}]),make([{id:'object:unknown',nested:{n:8}}]),make([{id:'object:c',value:9}],['object:c','object:a']),make([],['object:b','object:a']),make([],[]),make([],['object:a','object:a']),make([{id:'object:b',value:7}],['object:missing'])]){
   const left=structuredClone(payload),right=structuredClone(payload),p=structuredClone(spec),q=structuredClone(spec),before=structuredClone(left);let a:any,e:any,ae:any,ee:any;try{a=applyNativeRenderPatch(left,p as any)}catch(x){ae=x}try{e=oracle.applyNativeRenderPatch(right,q)}catch(x){ee=x}assert.equal(ae?.message,ee?.message);if(!ae){assert.deepEqual(a,e);assert.equal(a.drawables===left.drawables,e.drawables===right.drawables);assert.equal(Object.isFrozen(a.drawables),Object.isFrozen(e.drawables));for(let i=0;i<p.drawables.changed.length;i++){assert.equal(Object.isFrozen(p.drawables.changed[i]),Object.isFrozen(q.drawables.changed[i]));assert.equal(Object.isFrozen(p.drawables.changed[i].nested),Object.isFrozen(q.drawables.changed[i].nested));}}
   assert.deepEqual(left,before);comparisons++;
  }return{comparisons,explicitOrderPathPreserved:true,unknownAndDuplicateSemanticsPreserved:true,noPersistentIndexOrOwnershipExposure:true};
 }}
],['scripts/engine/check-r15-stable-delta-apply.ts','docs/design/R15-STABLE-DELTA-APPLY-CONTRACT.json',baseline,oraclePath,...Object.keys(dependencies.metafile!.inputs),...nativeRuntimeEvidenceSources(),'target/release/game-runtime.exe'],()=>files);
