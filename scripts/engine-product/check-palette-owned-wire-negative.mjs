/** Tamper after packing: exercise the real receiver, not the producer's validation. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const receipt=resolve('artifacts/engine-functional/N08/palette-owned-admission/run-IdoxGq/result.json'),g=JSON.parse(readFileSync(receipt,'utf8'));
assert.equal(g.status,'PASS');assert.equal(g.cases[0].details.decision,'ELIGIBLE_FOR_ORDINARY_TRIAL');
const paths=['Baseline.js','Candidate.js'].map(name=>Object.keys(g.artifactHashes).find(p=>p.endsWith('/'+name)||p.endsWith('\\'+name)));
for(const p of paths)assert.equal(hashFile(p),g.artifactHashes[p]);
const jp=Object.keys(g.hashes).find(p=>p.endsWith('journey.json')),sp=Object.keys(g.hashes).find(p=>/[\\/]animations[\\/]source.animation.json$/u.test(p));
for(const p of[jp,sp])assert.equal(hashFile(p),g.hashes[p]);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/palette-owned-wire-negative-')),bundle=join(out,'api.mjs');
writeFileSync(bundle,paths.map(p=>readFileSync(p,'utf8')).join('\n')+'\nexport{Baseline,Candidate};\n');
const {Baseline,Candidate}=await import(pathToFileURL(bundle).href);
const j=JSON.parse(readFileSync(jp,'utf8')),model=JSON.parse(readFileSync(sp,'utf8')),s=j.samples[0];
const packet={version:'native-controller-render/1',catalog:j.catalog,observation:{version:'native-animation-pose-observation/1',session:'session:owned-negative',revision:'owned-negative',tick:s.tick,actors:s.actors}};
const original=Baseline.packNativeControllerRender(packet),pins={poseSourceHash:j.catalog.poseSourceHash,constraintHash:j.catalog.constraintHash,morphHash:j.catalog.morphHash,baseHash:j.catalog.baseHash,targetIds:['morph:lift','morph:spread']};
const apis=[Baseline,Candidate],plans=apis.map(api=>new api.NativeControllerPalettePlan(model.skins,s.actors.map(a=>a.instance),pins,4));
const outcome=fn=>{try{return{value:fn()};}catch(e){return{error:{name:e.name,message:e.message,code:e.code,issues:e.issues}};}};
await runEngineGate('N08','engine-product-development/1','palette-owned-wire-negative','POST_PACK_RECEIVER_ADMISSION_AND_INVERSE_ERRORS',[
 {id:'eight-tampered-wires-copy-and-transfer-full-errors-recovery-and-signed-zero',run(){
  let errors=0,recoveries=0,zeroFrames=0;
  for(const transfer of [false,true])for(let mode=0;mode<8;mode++){
   const results=apis.map((api,i)=>{
    const wire=structuredClone(original),view=new DataView(wire.values);
    if(mode===0)view.setFloat64(0,NaN,true);
    if(mode===1)view.setFloat64(0,Infinity,true);
    if(mode===2)view.setFloat64(3*8,1,true);
    if(mode===3)view.setFloat64(15*8,0,true);
    if(mode===4)for(const n of [0,1,2])view.setFloat64(n*8,0,true);
    if(mode===5){for(const n of [0,5,10])view.setFloat64(n*8,1e-100,true);view.setFloat64(12*8,1e300,true);}
    if(mode===6)wire.values=wire.values.slice(8);
    if(mode===7)wire.observation.actors[0].committedTick++;
    return outcome(()=>{const p=api[transfer?'ownTransferredPresentationNativeControllerRender':'ownPresentationNativeControllerRender'](wire);
     return plans[i].prepare(p.observation.actors,p.observation.tick).report();});
   });
   assert(results[0].error);assert.deepEqual(results[1],results[0]);errors++;
   const frames=apis.map((api,i)=>{const p=api.ownPresentationNativeControllerRender(original);return plans[i].prepare(p.observation.actors,p.observation.tick);});
   for(const actor of s.actors)for(const skin of model.skins)assert.deepEqual(frames[1].packedPalette(actor.instance,skin.id),frames[0].packedPalette(actor.instance,skin.id));
   recoveries++;
  }
  for(let lane=0;lane<16;lane++){
   const wire=structuredClone(original),v=new DataView(wire.values);if(v.getFloat64(lane*8,true)!==0)continue;v.setFloat64(lane*8,-0,true);
   const frames=apis.map((api,i)=>{const p=api.ownPresentationNativeControllerRender(wire);assert(Object.is(Object.values(p.observation.actors[0].boneWorlds)[0][lane],-0));return plans[i].prepare(p.observation.actors,p.observation.tick);});
   for(const skin of model.skins)assert.deepEqual(frames[1].packedPalette(s.actors[0].instance,skin.id),frames[0].packedPalette(s.actors[0].instance,skin.id));
   zeroFrames++;
  }
  assert(zeroFrames>0);return{errors,recoveries,zeroFrames,receiverFiniteAffineRetained:true,inverseErrorsRetained:true};
 }}
],[receipt,import.meta.filename,...paths,jp,sp],()=>[bundle]);
