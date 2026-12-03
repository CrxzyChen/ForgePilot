import assert from 'node:assert/strict';
import {controllerProjectEvidence} from '../engine/controller-project-evidence.ts';
import {NativeControllerPalettePlan,nativeControllerPaletteGroup} from '../../studio/animation/native-controller-palette.ts';
import {createControllerSkinPaletteBatch,admitSelectedSkinPalette} from '../../studio/electron/renderer/selected-skin-palette-admission.ts';
import {selectedPaletteByteKey} from '../../studio/electron/renderer/selected-palette-byte-key.ts';
import {runEngineGate} from '../engine/evidence.ts';
const prerequisite='artifacts/engine-functional/R15/controller-project-admission/run-O8E07l/result.json',actual=controllerProjectEvidence(prerequisite);
const pins={poseSourceHash:actual.journey.catalog.poseSourceHash,constraintHash:actual.journey.catalog.constraintHash,morphHash:actual.journey.catalog.morphHash,baseHash:actual.journey.catalog.baseHash,targetIds:['morph:lift','morph:spread']};
const actors=actual.controller.runtimeSource.bindings.map(b=>b.id),skins=actual.source.skins,sample=actual.journey.samples[0];
const plan=()=>new NativeControllerPalettePlan(skins,actors,pins);
const frame=plan().prepare(sample.actors,sample.tick);
const stats=values=>{const a=values.toSorted((x,y)=>x-y);return{count:a.length,p50:a[Math.ceil(a.length*.5)-1],p95:a[Math.ceil(a.length*.95)-1],max:a.at(-1)};};
await runEngineGate('N08','engine-product-development/1','palette-admission','OWNED_ACTOR_GROUP_PALETTE_ADMISSION_AND_MUTABLE_CALLER_EQUIVALENCE_NOT_QUALIFICATION',[
 {id:'actual32actors-fourparts-share32admissions-andkeys-with-detached-copies',run(){
   const batch=createControllerSkinPaletteBatch();let comparisons=0;
   for(const actor of actors){let first;
     for(const skin of skins){const token=batch.get(frame,actor,skin.id);if(first)assert.equal(token,first);else first=token;
       assert.equal(nativeControllerPaletteGroup(frame,skin.id),skins[0].id);
       const admission=admitSelectedSkinPalette(token,16),expected=frame.packedPalette(actor,skin.id);
       assert.deepEqual(admission.copy(),expected);assert.equal(admission.key(),selectedPaletteByteKey(expected));
       admission.copy().fill(255);expected.fill(0);assert.deepEqual(admission.copy(),frame.packedPalette(actor,skin.id));comparisons++;
     }
   }
   const before=batch.report();assert.deepEqual([before.copies,before.reused,before.validated,before.encoded],[32,96,32,32]);
   const retained=batch.get(frame,actors[0],skins[0].id);batch.clear();assert.equal(batch.report().frameRows,0);assert.throws(()=>batch.get(frame,actors[0],skins[0].id));
   assert.deepEqual(admitSelectedSkinPalette(retained,16).copy(),frame.packedPalette(actors[0],skins[0].id));
   return{comparisons,before,closed:batch.report(),privateBytesNeverReturned:true};
 }},
 {id:'frame-actor-incompatible-group-and-resource-plan-identities-never-alias',run(){
   const changed=structuredClone(skins);changed[0].bindMatrix=[2,0,0,0,0,3,0,0,0,0,4,0,5,6,7,1];
   const p=new NativeControllerPalettePlan(changed,actors,pins),f=p.prepare(sample.actors,sample.tick),batch=createControllerSkinPaletteBatch();assert.equal(p.report().compatibleGroups,2);
   assert.notEqual(batch.get(f,actors[0],skins[0].id),batch.get(f,actors[0],skins[1].id));
   assert.notEqual(batch.get(f,actors[0],skins[0].id),batch.get(f,actors[1],skins[0].id));
   assert.notEqual(batch.get(f,actors[0],skins[0].id),batch.get(frame,actors[0],skins[0].id));
   const next=plan().prepare(actual.journey.samples[1].actors,actual.journey.samples[1].tick);
   assert.notEqual(batch.get(frame,actors[0],skins[0].id),batch.get(next,actors[0],skins[0].id));
   for(const actor of actors)for(const skin of skins){const a=admitSelectedSkinPalette(batch.get(f,actor,skin.id),16);assert.deepEqual(a.copy(),f.packedPalette(actor,skin.id));}
   batch.clear();return{compatibleGroups:2,actorFrameResourceIsolation:true};
 }},
 {id:'generic-mutation-affine-finite-shape-and-opaque-forgery-reject-before-reuse',run(){
   let rejected=0;const reject=fn=>{assert.throws(fn);rejected++;};
   const raw=frame.packedPalette(actors[0],skins[0].id),initial=admitSelectedSkinPalette(raw,16).key();
   new DataView(raw.buffer).setFloat32(48,123,true);assert.notEqual(admitSelectedSkinPalette(raw,16).key(),initial);
   for(const[offset,value,message]of [[0,NaN,'Nonfinite animation palette'],[0,Infinity,'Nonfinite animation palette'],[12,1,'Animation palette must be affine'],[60,0,'Animation palette must be affine']]){
     const bad=frame.packedPalette(actors[0],skins[0].id);new DataView(bad.buffer).setFloat32(offset,value,true);assert.throws(()=>admitSelectedSkinPalette(bad,16),new RegExp(message));rejected++;
   }
   const batch=createControllerSkinPaletteBatch(),token=batch.get(frame,actors[0],skins[0].id);
   for(const count of [0,15,17,NaN])reject(()=>admitSelectedSkinPalette(token,count));
   reject(()=>admitSelectedSkinPalette(Object.freeze({}),16));reject(()=>batch.get({...frame},actors[0],skins[0].id));
   reject(()=>batch.get(frame,'animation-instance:foreign',skins[0].id));reject(()=>batch.get(frame,actors[0],'skin:foreign'));
   assert.deepEqual(admitSelectedSkinPalette(token,16).copy(),frame.packedPalette(actors[0],skins[0].id));batch.clear();return{rejected,mutableRevalidation:true,ownedCopyUnchanged:true};
 }},
 {id:'per-batch-row-and-byte-charge-bound-and-close-release-frame-index',run(){
   const batch=createControllerSkinPaletteBatch(),p=plan();
   for(let i=0;i<128;i++){const f=p.prepare(sample.actors,sample.tick);for(const actor of actors)batch.get(f,actor,skins[0].id);}
   assert.equal(batch.report().copies,4096);assert(batch.report().chargedBytes<=16*1024*1024);
   assert.throws(()=>batch.get(p.prepare(sample.actors,sample.tick),actors[0],skins[0].id),/SELECTED_SKIN_PALETTE_BATCH_BUDGET/);
   const before=batch.report();batch.clear();assert.equal(batch.report().frameRows,0);return{before,closed:batch.report()};
 }},
 {id:'isolated-paired128part-admission-work-including-owned-copy-and-key',run(){
   const original=()=>{let sum=0;for(const actor of actors)for(const skin of skins){const b=frame.packedPalette(actor,skin.id),view=new DataView(b.buffer,b.byteOffset,b.byteLength);
     for(let i=0;i<b.byteLength;i+=4){const v=view.getFloat32(i,true),s=i/4%16;if(!Number.isFinite(v))throw Error('Nonfinite animation palette');if((s===3||s===7||s===11)&&v!==0||s===15&&Math.abs(v-1)>1e-5)throw Error('Animation palette must be affine');}
     sum+=selectedPaletteByteKey(b).length;
   }return sum;};
   const current=()=>{const batch=createControllerSkinPaletteBatch();let sum=0;for(const actor of actors)for(const skin of skins)sum+=admitSelectedSkinPalette(batch.get(frame,actor,skin.id),16).key().length;batch.clear();return sum;};
   for(let i=0;i<50;i++)assert.equal(current(),original());const samples=[];
   for(let i=0;i<30;i++){const row={};for(const[name,fn]of i%2?[['current',current],['original',original]]:[['original',original],['current',current]]){const at=performance.now();let sum=0;for(let n=0;n<8;n++)sum+=fn();row[name]={ms:(performance.now()-at)/8,sum};}assert.equal(row.current.sum,row.original.sum);samples.push(row);}
   return{parts:128,actors:32,samples,original:stats(samples.map(r=>r.original.ms)),current:stats(samples.map(r=>r.current.ms)),qualification:'NOT_RUN'};
 }},
],[import.meta.filename,prerequisite,...actual.files,'docs/development/contracts/N08-PALETTE-ADMISSION.json','studio/animation/native-controller-palette.ts','studio/electron/renderer/selected-skin-palette-admission.ts','studio/electron/renderer/selected-skin-model-resource.ts','studio/electron/renderer/selected-skin-output-pool.ts','studio/electron/renderer/selected-palette-byte-key.ts']);
