import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {build} from 'esbuild';
import {pathToFileURL} from 'node:url';
import {composeNativeControllerRender,ownNativeControllerResourceCatalog,isOwnedNativeControllerRender} from '../../studio/resource-validation/native-controller-render.ts';
import {ownNativeAnimationPoseObservation} from '../../studio/resource-validation/native-animation-pose.ts';
import {packNativeControllerRender,unpackNativeControllerRender} from '../../studio/presentation/native-controller-wire.ts';
import {runEngineGate,hashFile} from './evidence.ts';
const baselinePath='artifacts/engine-functional/R15/studio-controller-number-wire-before/run-Wr43Yi/result.json',baseline=JSON.parse(readFileSync(baselinePath,'utf8')),details=baseline.cases[0].details;
const validators=Object.keys(details.validators),frozen=validators.map(p=>join(dirname(baselinePath),baseline.sourceSnapshots[details.validators[p]]));
for(let i=0;i<validators.length;i++)assert.equal(hashFile(frozen[i]!),baseline.hashes[details.validators[validators[i]!]]);
const frames:string[]=details.frames,packets=frames.map(path=>{assert.equal(hashFile(path),baseline.hashes[path]);return JSON.parse(readFileSync(path,'utf8')).payload.controller;});
mkdirSync('artifacts/engine-functional/r15-controller-producer-ownership',{recursive:true});const output=mkdtempSync(resolve('artifacts/engine-functional/r15-controller-producer-ownership/run-')),oracle=join(output,'original.mjs');
await build({stdin:{contents:readFileSync(frozen[0]!,'utf8'),loader:'ts',sourcefile:'native-controller-render.ts',resolveDir:resolve(dirname(validators[0]!))},bundle:true,platform:'node',format:'esm',packages:'external',outfile:oracle,logLevel:'silent',plugins:[{name:'original-pose',setup(api){api.onLoad({filter:/native-animation-pose\.ts$/},args=>args.path===resolve(validators[1]! )?{contents:readFileSync(frozen[1]!,'utf8'),loader:'ts',resolveDir:resolve(dirname(validators[1]!))}:undefined);}}]});
const old=await import(pathToFileURL(oracle).href);
function observe(packet:any){const o=packet.observation;return ownNativeAnimationPoseObservation(o,o.actors.map((p:any)=>({instance:p.instance,sourceHash:p.sourceHash,actorWorld:[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]})),{session:o.session,revision:o.revision,tick:o.tick});}
await runEngineGate('R15','r15-render-animation/1','studio-controller-producer-ownership','CONSTRUCTION',[
 {id:'original-complete32actor-fields-and-private-owned-leaf-reuse-raw-and-transferred-fallback',run(){let admissions=0;
  for(const packet of packets){const expected=old.copyNativeControllerRender(packet),catalog=ownNativeControllerResourceCatalog(packet.catalog),observation=observe(packet),composed=composeNativeControllerRender(catalog,observation);
   assert.equal(composed.catalog,catalog);assert.equal(composed.observation,observation);assert(isOwnedNativeControllerRender(composed));assert(Object.isFrozen(composed));assert.deepEqual(composed,expected);
   for(let i=0;i<1000;i++){const repeated=composeNativeControllerRender(catalog,observation);assert.equal(repeated.observation,observation);assert.equal(repeated.catalog,catalog);admissions++;}
   const clone=structuredClone(composed),fallback=composeNativeControllerRender(clone.catalog,clone.observation);assert.notEqual(fallback.observation,clone.observation);assert.notEqual(fallback.catalog,clone.catalog);assert.deepEqual(fallback,expected);
   clone.observation.actors[31].boneWorlds['bone:joint15'][0]=NaN;assert.deepEqual(fallback,expected);assert.throws(()=>composeNativeControllerRender(clone.catalog,clone.observation));
   assert.deepEqual(unpackNativeControllerRender(packNativeControllerRender(composed)),expected);
   const publicCopy=old.copyNativeControllerRender(composed);assert(!Object.isFrozen(publicCopy));publicCopy.observation.actors[31].socketWorld[12]=123;assert.deepEqual(composed,expected);
  }
  const signed=structuredClone(packets[0]);signed.observation.actors[31].poses['bone:joint15'].translation[0]=-0;const result=composeNativeControllerRender(ownNativeControllerResourceCatalog(signed.catalog),observe(signed));assert.deepEqual(result,old.copyNativeControllerRender(signed));assert(Object.is(result.observation.actors[31]!.poses['bone:joint15']!.translation[0],-0));
  return{frames:packets.length,actorsPerFrame:32,markedLeafAdmissions:admissions,noNumericRecloningOnPrivateLeaves:true,rawIpcFallbackDetached:true,publicCopyMutable:true,signedZeroPreserved:true};
 }},
 {id:'individually-owned-pose-still-requires-all-original-controller-identity-uniqueness-and-pin-rules',run(){let rejected=0;const mutations:Array<(p:any)=>void>=[
  p=>p.observation.session='wrong',p=>p.observation.revision='',p=>p.observation.revision='x'.repeat(257),p=>p.observation.revision=5,p=>p.observation.tick=-1,
  p=>p.observation.actors[31].instance='wrong',p=>p.observation.actors[31].instance=p.observation.actors[0].instance,p=>p.observation.actors[31].sourceHash='a'.repeat(64),
  p=>p.observation.actors[31].deformation.constraintHash='a'.repeat(64),p=>p.observation.actors[31].deformation.morphHash='a'.repeat(64),p=>p.observation.actors[31].deformation.morphBaseHash='a'.repeat(64),
  p=>{p.observation.actors[31].version='native-animation-pose-snapshot/1';delete p.observation.actors[31].deformation;}
 ];
 for(const [index,mutate]of mutations.entries()){const bad=structuredClone(packets[0]);mutate(bad);if(index===4)for(const actor of bad.observation.actors)actor.committedTick=bad.observation.tick;
  const ownedObservation=observe(bad),ownedCatalog=ownNativeControllerResourceCatalog(bad.catalog);assert.throws(()=>old.copyNativeControllerRender(bad));assert.throws(()=>composeNativeControllerRender(ownedCatalog,ownedObservation),'mutation '+index);rejected++;
 }
 const invalidCatalog=structuredClone(packets[0].catalog);invalidCatalog.parts.at(-1).sourceHash='wrong';Object.freeze(invalidCatalog);assert.throws(()=>ownNativeControllerResourceCatalog(invalidCatalog));rejected++;
 const fake=structuredClone(packets[0]);Object.freeze(fake.catalog);Object.freeze(fake.observation);fake.observation.actors[31].poses['bone:joint15'].rotation=[0,0,0,0];assert.throws(()=>composeNativeControllerRender(fake.catalog,fake.observation));rejected++;
 return{rejected,privatePoseOwnershipNotSufficientForControllerHeader:true,frozenNeverProofOfAdmission:true};
 }}
],['scripts/engine/check-r15-studio-controller-producer-ownership.ts',...validators,'studio/presentation/native-controller-render-projection.ts','studio/presentation/native-controller-wire.ts','docs/design/R15-STUDIO-CONTROLLER-PRODUCER-OWNERSHIP-CONTRACT.json','artifacts/engine-functional/R15/studio-controller-producer-ownership-before/run-WKtpD5/result.json',baselinePath,...frozen,...frames],()=>[oracle]);
