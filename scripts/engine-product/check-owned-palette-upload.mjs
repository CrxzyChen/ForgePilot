import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {controllerProjectEvidence} from '../engine/controller-project-evidence.ts';
import {NativeControllerPalettePlan} from '../../studio/animation/native-controller-palette.ts';
import {createControllerSkinPaletteBatch,admitSelectedSkinPalette,ownedSelectedSkinPaletteUpload} from '../../studio/electron/renderer/selected-skin-palette-admission.ts';
import {runEngineGate} from '../engine/evidence.ts';
const prerequisite='artifacts/engine-functional/R15/controller-project-admission/run-hdmoEm/result.json',actual=controllerProjectEvidence(prerequisite);
const pins={poseSourceHash:actual.journey.catalog.poseSourceHash,constraintHash:actual.journey.catalog.constraintHash,morphHash:actual.journey.catalog.morphHash,baseHash:actual.journey.catalog.baseHash,targetIds:['morph:lift','morph:spread']};
const actors=actual.controller.runtimeSource.bindings.map(b=>b.id),skins=actual.source.skins;
const plan=()=>new NativeControllerPalettePlan(skins,actors,pins);
const source=resolve('scripts/engine-product/check-palette-admission.mjs');
let code=readFileSync(source,'utf8');assert.equal(code.split('run-O8E07l').length,2);code=code.replace('run-O8E07l','run-hdmoEm');
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/owned-palette-admission-adapter-')),generated=join(out,'check.mjs');writeFileSync(generated,code);await import(pathToFileURL(generated).href);
await runEngineGate('N08','engine-product-development/1','owned-palette-upload','PRIVATE_DESTINATION_COPY_WITHOUT_EXPOSING_VALIDATED_BYTES',[
 {id:'actual-ten-poses-32actors-fourparts-exact-floats-and-independent-destinations',run(){let comparisons=0;const p=plan();for(const sample of actual.journey.samples){const frame=p.prepare(sample.actors,sample.tick),batch=createControllerSkinPaletteBatch();
   for(const actor of actors)for(const skin of skins){const token=batch.get(frame,actor,skin.id),upload=ownedSelectedSkinPaletteUpload(token,16);assert(upload);assert(Object.isFrozen(upload));const expected=frame.packedPalette(actor,skin.id),target=new Float32Array(264);target.fill(123);upload.copyInto(target,4);assert.deepEqual(new Uint8Array(target.buffer,16,1024),expected);assert.deepEqual([...target.slice(0,4),...target.slice(260)],Array(8).fill(123));target.fill(NaN);upload.copyInto(target,4);assert.deepEqual(new Uint8Array(target.buffer,16,1024),expected);comparisons++;}
   assert.equal(batch.report().validated,32);assert.equal(batch.report().copies,32);assert.equal(batch.report().chargedBytes,32*(3072+512));batch.clear();assert.equal(batch.report().frameRows,0);
 }return{comparisons,privateBytesReturned:false,tokenCharge:3584};}},
 {id:'forgery-shape-destination-range-and-overridden-set-isolation',run(){const sample=actual.journey.samples[0],frame=plan().prepare(sample.actors,sample.tick),batch=createControllerSkinPaletteBatch(),token=batch.get(frame,actors[0],skins[0].id),upload=ownedSelectedSkinPaletteUpload(token,16);
   assert.equal(ownedSelectedSkinPaletteUpload(Object.freeze({}),16),undefined);assert.equal(ownedSelectedSkinPaletteUpload(frame.packedPalette(actors[0],skins[0].id),16),undefined);
   for(const bones of [0,15,17,NaN])assert.throws(()=>ownedSelectedSkinPaletteUpload(token,bones));
   let rejected=0;for(const [destination,offset]of [[[],0],[new Float64Array(256),0],[new Float32Array(255),0],[new Float32Array(256),1],[new Float32Array(256),-1],[new Float32Array(256),.5],[new Float32Array(256),NaN],[new Proxy(new Float32Array(256),{}),0]]){assert.throws(()=>upload.copyInto(destination,offset));rejected++;}
   const destination=new Float32Array(256);destination.set=()=>assert.fail('Caller set saw private floats');upload.copyInto(destination,0);const expected=admitSelectedSkinPalette(token,16).copy();assert.deepEqual(new Uint8Array(destination.buffer),expected);destination.fill(99);assert.deepEqual(admitSelectedSkinPalette(token,16).copy(),expected);batch.clear();upload.copyInto(destination,0);assert.deepEqual(new Uint8Array(destination.buffer),expected);assert.throws(()=>batch.get(frame,actors[0],skins[0].id));return{rejected,overriddenSetNotCalled:true,destinationMutationCannotPoison:true,retainedTokenAfterClear:true};}},
],[import.meta.filename,source,generated,prerequisite,...actual.files,'docs/development/contracts/N08-OWNED-PALETTE-UPLOAD.json','studio/electron/renderer/selected-skin-palette-admission.ts','studio/animation/native-controller-palette.ts']);
