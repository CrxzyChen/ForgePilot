import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {animationResourceKey} from '../../studio/electron/renderer/animation-resource-loader.ts';
import {ownNativeControllerResourceCatalog,isOwnedNativeControllerResourceCatalog} from '../../studio/resource-validation/native-controller-render.ts';
import {createControllerPerformanceProjectFixture} from './controller-performance-project-fixture.ts';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';
import {hashFile,runEngineGate} from './evidence.ts';
const baseline='artifacts/engine-functional/R15/animation-key-catalog-before/run-28d6RF/result.json',frozen=JSON.parse(readFileSync(baseline,'utf8')),oraclePath=frozen.cases[0].details.oracle;
assert.equal(hashFile(oraclePath),frozen.cases[0].details.oracleSha256);
const oracle=await import(pathToFileURL(oraclePath).href);
mkdirSync('artifacts/engine-functional/r15-animation-key-catalog-cache',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-functional/r15-animation-key-catalog-cache/run-')),files:string[]=[oraclePath];
await runEngineGate('R15','r15-render-animation/1','animation-key-catalog-cache','CONSTRUCTION_CANONICAL_KEYS_OWNERSHIP_INVALIDATION_NOT_DEFAULT_PERFORMANCE',[
 {id:'actual128drawables-original-oracle-byte-equality-and-resource-catalog-owner-invalidation',async run(){
  const f=createControllerPerformanceProjectFixture(out),host=await NativeProjectSession.open(f.root,resolve('target/release/game-runtime.exe'),{render:true});let frame;
  try{await host.advance([[]]);frame=host.renderSnapshot(1,1)!;}finally{await host.close();}
  const catalog=frame.payload.controller!.catalog;assert(isOwnedNativeControllerResourceCatalog(catalog));
  const targets=frame.payload.drawables.filter(d=>d.animation).map(d=>({resourceId:d.asset!.id,expectedArtifactHash:d.asset!.derivedHash??d.asset!.sourceHash,binding:d.animation!,controller:catalog,morph:d.morph,constraints:d.constraints,animationLod:d.animationLod,boneLod:d.boneLod}));assert.equal(targets.length,128);
  for(const t of targets)for(let i=0;i<8;i++)assert.equal(animationResourceKey(t),oracle.animationResourceKey(t));
  const first=targets[0]!,old=animationResourceKey(first),newRaw=structuredClone(catalog);newRaw.controllerHash='a'.repeat(64);const newer=ownNativeControllerResourceCatalog(newRaw);
  assert.notEqual(newer,catalog);assert.notEqual(animationResourceKey({...first,controller:newer}),old);assert.equal(animationResourceKey({...first,controller:newer}),oracle.animationResourceKey({...first,controller:newer}));assert.equal(animationResourceKey(first),old);
  const unowned=structuredClone(catalog);assert(!isOwnedNativeControllerResourceCatalog(unowned));const mutable={...first,controller:unowned};assert.equal(animationResourceKey(mutable),old);unowned.parts[3]!.animationHash='b'.repeat(64);assert.notEqual(animationResourceKey(mutable),old);assert.equal(animationResourceKey(mutable),oracle.animationResourceKey(mutable));
  const forged=Object.freeze({...catalog,parts:structuredClone(catalog.parts)});assert(!isOwnedNativeControllerResourceCatalog(forged));const fake={...first,controller:forged};const before=animationResourceKey(fake);forged.parts[3]!.animationHash='c'.repeat(64);assert.notEqual(animationResourceKey(fake),before);assert.equal(animationResourceKey(fake),oracle.animationResourceKey(fake));
  files.push(...readdirSync(f.root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)));
  const raw=join(out,'keys.json');writeFileSync(raw,JSON.stringify(targets.map(animationResourceKey)));files.push(raw);
  return{raw,actualDrawables:128,repeatedExactOracleComparisons:1024,newRevisionInvalidated:true,oldRevisionUnchanged:true,mutableNestedMutationObserved:true,frozenForgedOwnerRejected:true,defaultPerformance:'NOT_RUN'};
 }},
 {id:'all-original-schema-key-branches-escaped-fields-changed-mutable-values-and-playback-independence',run(){
  // The key is a formatter, not a source schema admission port. These synthetic
  // targets exercise all original formatter branches against the frozen code.
  const catalog=ownNativeControllerResourceCatalog({version:'native-controller-resources/2',controllerPath:'animations/controller.json',controllerHash:'a'.repeat(64),basePath:'animations/base.json',baseHash:'b'.repeat(64),poseSourceHash:'c'.repeat(64),constraintHash:'d'.repeat(64),morphHash:'e'.repeat(64),parts:Array.from({length:4},(_,i)=>({resource:'model:part-'+i,sourceHash:'f'.repeat(64),skinId:'skin:part-'+i,animationPath:'animations/part-'+i+'.json',animationHash:'a'.repeat(64),firstCorner:i*384,cornerCount:384}))});
  let comparisons=0;
  for(let version=0;version<10;version++)for(const machine of [undefined,{path:'animations/machine.json',machineHash:'b'.repeat(64),sourceHash:'c'.repeat(64),checkpoint:{machineHash:'d'.repeat(64),sourceHash:'e'.repeat(64)}}])for(const owner of [undefined,catalog,structuredClone(catalog)]){
   const target:any={resourceId:'model:comma,quote"\\中文',expectedArtifactHash:'a'.repeat(64),controller:owner,binding:{schemaVersion:'1.'+version+'.0',sourcePath:'animations/a,"b.json',descriptorPath:'models/中文\\a.json',sourceHash:'b'.repeat(64),skinId:'skin:test',meshBindingId:'node-mesh:test',retarget:{path:'animations/map.json',hash:'c'.repeat(64)},layerStack:{path:'animations/layers.json',stackHash:'d'.repeat(64),sourceHash:'e'.repeat(64)},machine,state:{instanceId:'animation-instance:a',positionTick:1}},morph:{path:'animations/morph.json',hash:'f'.repeat(64)},constraints:{constraintPath:'animations/constraints.json',constraintHash:'a'.repeat(64),sourceHash:'b'.repeat(64)},animationLod:{distance:2},boneLod:{level:1}};
   const verify=()=>{assert.equal(animationResourceKey(target),oracle.animationResourceKey(target));comparisons++;};verify();
   const before=animationResourceKey(target);target.binding.state.positionTick=800;target.binding.state.instanceId='animation-instance:b';verify();assert.equal(animationResourceKey(target),before);
   target.expectedArtifactHash='f'.repeat(64);verify();assert.notEqual(animationResourceKey(target),before);
   target.morph.hash='e'.repeat(64);verify();target.constraints.constraintHash='d'.repeat(64);verify();target.animationLod.distance=7;verify();target.boneLod.level=3;verify();
  }
  return{schemaVersions:10,machineBranches:2,ownershipModes:3,comparisons,originalOracleHash:hashFile(oraclePath),escapedFieldByteIdentity:true,playbackExcludedExactlyAsOriginal:true,allEffectiveFieldsStillSerialized:true};
 }}
],['scripts/engine/check-r15-animation-key-catalog-cache.ts','docs/design/R15-ANIMATION-KEY-CATALOG-CACHE-CONTRACT.json',baseline,oraclePath,'studio/electron/renderer/animation-resource-loader.ts','studio/resource-validation/native-controller-render.ts','target/release/game-runtime.exe'],()=>files);
