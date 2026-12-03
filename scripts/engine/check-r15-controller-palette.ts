import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {controllerProjectEvidence} from './controller-project-evidence.ts';
import {animationSkinPalette} from '../../studio/animation/animation-skinning.ts';
import {NativeControllerPalettePlan} from '../../studio/animation/native-controller-palette.ts';
import {runEngineGate} from './evidence.ts';
const actual=controllerProjectEvidence('artifacts/engine-functional/R15/controller-project-admission/run-H94lNr/result.json');
const pins={poseSourceHash:actual.journey.catalog.poseSourceHash,constraintHash:actual.journey.catalog.constraintHash,
  morphHash:actual.journey.catalog.morphHash,baseHash:actual.journey.catalog.baseHash,targetIds:['morph:lift','morph:spread'] as [string,string]};
const actors=actual.controller.runtimeSource.bindings.map((b:any)=>b.id),skins=actual.source.skins;
const plan=()=>new NativeControllerPalettePlan(skins,actors,pins);
mkdirSync('artifacts/engine-functional/r15-controller-palette',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-functional/r15-controller-palette/run-')),files:string[]=[];
const rejects=(fn:()=>unknown)=>assert.throws(fn);
await runEngineGate('R15','r15-render-animation/1','controller-palette','ACTUAL_COMMITTED_POSE_PACKING_PARTIAL_NOT_ACCEPTED',[
  {id:'actual32actor600tick-complete-restore-pose-palettes-match-legacy-cpu-reference-and-share-four-parts',run(){
    const p=plan();assert.equal(p.report().compatibleGroups,1);let values=0,error=0;const work=[];
    for(const sample of actual.journey.samples){const frame=p.prepare(sample.actors,sample.tick);assert.equal(frame.report().palettes,32);assert.equal(frame.report().jointMatrices,512);
      for(const pose of sample.actors){let first:Uint8Array|undefined;
        for(const skin of skins){const bytes=frame.packedPalette(pose.instance,skin.id),got=new Float32Array(bytes.buffer),reference=animationSkinPalette(actual.source,skin.id,new Map(Object.entries(pose.poses)) as any);
          p.boneIds(skin.id).forEach((id,i)=>reference.get(id)!.forEach((v,j)=>{const difference=Math.abs(got[i*16+j]!-v);assert(difference<2e-6);error=Math.max(error,difference);values++;}));
          if(first)assert.deepEqual(bytes,first);else first=bytes;
        }assert.deepEqual(frame.morphWeights(pose.instance),pins.targetIds.map(id=>pose.deformation.morphWeights[id]));
      }work.push({tick:sample.tick,...frame.report()});
    }
    assert.equal(values,10*32*4*16*16);const raw=join(out,'palettes.json');writeFileSync(raw,JSON.stringify({values,maxError:error,work},null,2));files.push(raw);
    return{raw,actualActorSnapshots:320,comparedMatrixFields:values,maxError:error,compatibleParts:4,coldGroups:1,poseSamples:0,sourceReads:0,resourceParses:0,viewport:'UNAVAILABLE',player:'UNAVAILABLE'};
  }},
  {id:'cold-binding-modes-incompatible-groups-and-owned-data-do-not-reuse-foreign-or-mutable-palette',run(){
    const source=structuredClone(actual.source),p=new NativeControllerPalettePlan(source.skins,actors,pins),sample=actual.journey.samples[0];
    const before=p.prepare(sample.actors,0).packedPalette(actors[0],skins[0].id);source.skins[0].bindings[0].inverseBindMatrix[12]=99;
    assert.deepEqual(p.prepare(sample.actors,0).packedPalette(actors[0],skins[0].id),before);
    for(const mode of ['rest-pose','mesh-to-joint']){
      const altered=structuredClone(actual.source);altered.skins[0].bindingMode=mode;altered.skins[0].bindMatrix=[2,0,0,0,0,3,0,0,0,0,4,0,5,6,7,1];
      const r=new NativeControllerPalettePlan(altered.skins,actors,pins);assert.equal(r.report().compatibleGroups,2);
      const frame=r.prepare(sample.actors,0),got=new Float32Array(frame.packedPalette(actors[0],skins[0].id).buffer),expected=animationSkinPalette(altered,skins[0].id,new Map(Object.entries(sample.actors[0].poses)) as any);
      r.boneIds(skins[0].id).forEach((id,i)=>expected.get(id)!.forEach((v,j)=>assert(Math.abs(got[i*16+j]!-v)<2e-6)));
    }
    const frame=p.prepare(sample.actors,0),out=frame.packedPalette(actors[0],skins[0].id);out.fill(0);assert.deepEqual(frame.packedPalette(actors[0],skins[0].id),before);
    const weights=frame.morphWeights(actors[0]);weights[0]=99;assert.equal(frame.morphWeights(actors[0])[0],0);
    assert.deepEqual(p.prepare([],0).report(),{actors:0,palettes:0,jointMatrices:0,bytes:0,poseSamples:0,sourceReads:0,resourceParses:0});
    return{bindingModes:2,incompatibleGroups:2,callerColdMutationIsolated:true,packedOutputAndWeightsDetached:true,emptyVisibleFrame:true};
  }},
  {id:'late-tick-resource-matrix-f32-weight-actor-and-cold-binding-negatives-reject-whole-frame',run(){
    const p=plan(),sample=actual.journey.samples[0],held=p.prepare(sample.actors,0),before=held.packedPalette(actors[0],skins[0].id);let negatives=0;
    for(let mode=0;mode<13;mode++){
      const rows=structuredClone(sample.actors),last=rows[31];
      if(mode===0)last.committedTick++;if(mode===1)last.instance='animation-instance:foreign';if(mode===2)last.instance=rows[0].instance;
      if(mode===3)last.sourceHash='a'.repeat(64);if(mode===4)last.deformation.constraintHash='a'.repeat(64);if(mode===5)last.deformation.morphHash='a'.repeat(64);
      if(mode===6)last.deformation.morphBaseHash='a'.repeat(64);if(mode===7)last.deformation.morphWeights['morph:lift']=2;
      if(mode===8)last.boneWorlds['bone:joint0'][0]=NaN;if(mode===9)last.boneWorlds['bone:joint0'].fill(0,0,3);
      if(mode===10)last.boneWorlds['bone:joint0'][12]=1e39;if(mode===11)delete last.boneWorlds['bone:joint15'];if(mode===12)last.deformation.morphWeights['morph:extra']=0;
      rejects(()=>p.prepare(rows,0));assert.deepEqual(held.packedPalette(actors[0],skins[0].id),before);negatives++;
    }
    for(let mode=0;mode<6;mode++){
      const s=structuredClone(skins),ids=[...actors],pin=structuredClone(pins);
      if(mode===0)s.pop();if(mode===1)s[0].bindings.pop();if(mode===2)s[0].bindMatrix[0]=0;if(mode===3)s[1].id=s[0].id;
      if(mode===4)ids[31]=ids[0];if(mode===5)pin.poseSourceHash='invalid';rejects(()=>new NativeControllerPalettePlan(s,ids,pin));negatives++;
    }
    rejects(()=>p.prepare(sample.actors,-1));rejects(()=>held.packedPalette(actors[0],'skin:foreign'));rejects(()=>held.morphWeights('animation-instance:foreign'));negatives+=3;
    assert.equal(negatives,22);return{negativeCases:negatives,oldFramePreserved:true,parentP82_02:'NOT_RUN'};
  }}
],['scripts/engine/check-r15-controller-palette.ts','scripts/engine/controller-project-evidence.ts','scripts/engine/controller-project-resource-fixture.ts',
  'scripts/engine/evidence.ts','studio/animation/native-controller-palette.ts','studio/animation/animation-skinning.ts','studio/engine-math/animation-math.ts',
  'docs/design/R15-CONTROLLER-PALETTE-CONTRACT.json',...actual.files],()=>files);
