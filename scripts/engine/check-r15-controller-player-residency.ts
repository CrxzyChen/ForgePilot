import assert from 'node:assert/strict';import {createHash} from 'node:crypto';
import {mkdirSync,mkdtempSync,writeFileSync,readFileSync,readdirSync} from 'node:fs';import {resolve,join} from 'node:path';import {spawnSync} from 'node:child_process';import {build} from 'esbuild';
import {createControllerProjectFixture} from './controller-project-fixture.ts';import {controllerPlayerFixture} from './controller-player-fixture.ts';
import {buildAnimationResourcePreview} from '../../studio/animation/animation-resource-preview.ts';import {compileAnimationMorphGpuInput} from '../../studio/animation/animation-morph-gpu-input.ts';import {animationSkinPalette} from '../../studio/animation/animation-skinning.ts';
import {buildModelResourcePreview} from '../../studio/model/model-resource-preview.ts';
import {controllerGpuNumericReference} from './controller-gpu-numeric-reference.ts';import {nativeRuntimeEvidenceSources} from '../r10/native-runtime-sources.ts';import {rustInputs} from '../r10/architecture-rust-regression.ts';import {runEngineGate} from './evidence.ts';
mkdirSync('artifacts/engine-functional/r15-controller-player-residency',{recursive:true});const out=mkdtempSync(resolve('artifacts/engine-functional/r15-controller-player-residency/run-')),files:string[]=[];
const deps=await build({entryPoints:['scripts/engine/check-r15-controller-player-residency.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
const player=resolve('target/debug/ai-game-player.exe');
await runEngineGate('R15','r15-render-animation/1','controller-player-residency','ACTUAL_SINGLE_DEVICE_RUNTIME_RESIDENT_GPU_AND_NATIVE_PACKING_PARTIAL_WINDOW_CADENCE_NOT_INSTALLED',[
 {id:'actual-single600tick-runtime-device-version-reuses-cold-inputs-and-shared-palettes-ten-epochs-holds-with-7864320-gpu-fields-7372800-native-fields-and-exact-bounds',run(){
  const f=createControllerProjectFixture(out),pkg=controllerPlayerFixture(f),catalog=pkg.runtime.native.controller.catalog!,profile=f.document.runtimeSource.deformations.morph;
  const path=join(f.root,'resident.json'),request=join(out,'request.json'),output=join(out,'resident.json');writeFileSync(path,JSON.stringify(pkg));writeFileSync(request,JSON.stringify({ticks:600}));
  const child=spawnSync(player,['--package',path,'--observe-controller-residency',output,'--request',request],{encoding:'utf8',windowsHide:true,timeout:90000,maxBuffer:4*1024*1024}),raw=join(out,'process.json');
  writeFileSync(raw,JSON.stringify({exit:child.status,error:child.error?.message,stdout:child.stdout,stderr:child.stderr}));files.push(request,raw);assert(!child.error);assert.equal(child.status,0,child.stdout+child.stderr);files.push(output);
  const receipt=JSON.parse(readFileSync(output,'utf8'));assert.equal(receipt.version,'native-controller-player-residency/1');assert.equal(receipt.ticks,600);assert.equal(receipt.rows.length,10);assert.equal(receipt.actors,32);assert.equal(receipt.parts,4);assert.notEqual(receipt.adapter.deviceType,'Cpu');
  assert.equal(receipt.controllerResources.actualSourceReads,1);assert.equal(receipt.controllerResources.actualMeshReads,4);assert.equal(receipt.runtimeWork.moduleCompilations,1);
  assert.equal(receipt.work.coldVertexUploads,4);assert.equal(receipt.work.coldDeltaUploads,4);assert.equal(receipt.work.coldAttributeUploads,4);assert.equal(receipt.work.hotVertexUploads,0);assert.equal(receipt.work.publications,37);assert.equal(receipt.work.holds,10);
  assert.equal(receipt.cadenceRows.length,27);assert.equal(receipt.cadenceWork.presentedFrames,27);
  const cadenceRefreshes=receipt.cadenceRows.reduce((n:number,r:any)=>n+r.selected.filter(Boolean).length,0);
  assert.equal(receipt.cadenceWork.actorRefreshes,cadenceRefreshes);
  assert.equal(receipt.work.paletteUpdates,320+cadenceRefreshes);assert.equal(receipt.work.weightUpdates,320+cadenceRefreshes);assert.equal(receipt.work.partDeformations,(320+cadenceRefreshes)*4);assert.equal(receipt.work.nativePacks,(320+cadenceRefreshes)*4);assert.equal(receipt.work.compactReadbackBytes,4112);assert(receipt.work.gpuPayloadBytes<=256*1024*1024);
  assert.deepEqual(receipt.negativeCases.map((c:any)=>c.id),['cold-budget-before-allocation','one-pending-candidate-no-extra-writes','same-metadata-foreign-owner-rejects-before-writes','older-owned-tick-rejects-before-writes','actual-degenerate-late-gpu-candidate-keeps-prior-bytes-and-fails-continuation']);assert.equal(receipt.negativeCases[2].actualPriorGpuBytesUnchanged,true);assert.equal(receipt.negativeCases[4].actualPriorGpuBytesUnchanged,true);
  assert.equal(receipt.diagnosticFinalWork.partDeformations,receipt.work.partDeformations+4);assert.equal(receipt.diagnosticFinalWork.nativePacks,receipt.work.nativePacks+4);assert.equal(receipt.diagnosticFinalWork.paletteUpdates,receipt.work.paletteUpdates+1);assert.equal(receipt.diagnosticFinalWork.weightUpdates,receipt.work.weightUpdates+1);assert.equal(receipt.diagnosticFinalWork.publications,receipt.work.publications);
  const input=catalog.parts.map((p:any,i:number)=>{
   const state={schemaVersion:'1.0.0',instanceId:f.document.runtimeSource.bindings[0]!.id,animationId:f.source.animationId,clipId:'clip:idle',anchorTick:0,positionTick:0,simulationTicksPerSecond:60,speed:{numerator:1,denominator:1},playing:true,loop:true};
   const preview=buildAnimationResourcePreview({kind:'animation-resource-preview',requestId:'resident-reference-'+i,projectRoot:f.root,inspectorExecutable:player,resourceId:p.resource,expectedArtifactHash:p.sourceHash,expectedSourceHash:p.animationHash,binding:{schemaVersion:'1.9.0',descriptorPath:null,sourcePath:p.animationPath,sourceHash:p.animationHash,skinId:p.skinId,state}} as any);
   assert.equal(preview.parts.length,1);assert.equal(preview.parts[0]!.vertexCount,384);
   const model=buildModelResourcePreview({kind:'resource-preview',requestId:'resident-uv-reference-'+i,projectRoot:f.root,inspectorExecutable:player,resourceId:p.resource,expectedArtifactHash:p.sourceHash});
   assert.equal(model.preview.draw.geometry.meshes.length,1);const mesh=model.preview.draw.geometry.meshes[0]!;assert.equal(mesh.indices.length,384);
   return{vertices:preview.parts[0]!.vertexBytes,uvs:mesh.indices.flatMap(index=>[mesh.uvs[index*2]!,mesh.uvs[index*2+1]!])};
  });const base=new Uint8Array(1536*128);input.forEach((v,i)=>base.set(v.vertices,i*384*128));
  const morph=compileAnimationMorphGpuInput({schemaVersion:'1.0.0',id:'morph-set:resident-reference',animationId:f.source.animationId,meshResourceId:'mesh:controller-base',meshPartId:'part:controller-base',meshSourceHash:catalog.baseHash,tracks:[],targets:profile.targets} as any,profile.partTransform??undefined);
  let fields=0,nativeFields=0,conservativePositionFields=0,maxError=0;const sessions=new Set();
  const clocks=new Map<number,{frame:number;tick:number}>();let previousCadence:{row:any;bytes:Buffer}|undefined;
  for(const row of [...receipt.rows,...receipt.cadenceRows]){
   assert.equal(row.snapshot.tick,row.tick);sessions.add(row.snapshot.sessionId);const bytes=readFileSync(join(out,row.binary));files.push(join(out,row.binary));assert.equal(bytes.length,row.binaryBytes);assert.equal(createHash('sha256').update(bytes).digest('hex'),row.binaryHash);
   assert.equal(row.deformedBytes,32*1536*64);assert.equal(row.nativeBytes,32*1536*60);const actual=new Float32Array(bytes.buffer,bytes.byteOffset,row.deformedBytes/4),native=new Float32Array(bytes.buffer,bytes.byteOffset+row.deformedBytes,row.nativeBytes/4);
   if(row.presentedActors){
    for(let actor=0;actor<32;actor++){
     const culled=actor===31&&row.tick>=155&&row.tick<=161,frame=row.tick-150,cadence=[1,2,4][actor%3]!,old=clocks.get(actor);
     if(culled){assert.equal(row.selected[actor],false);assert.equal(row.decisions[actor],null);clocks.delete(actor);}
     else {const refresh=!old||frame-old.frame>=cadence;assert.equal(row.selected[actor],refresh);assert.equal(row.decisions[actor].cadence,cadence);assert.equal(row.decisions[actor].sampledTick,refresh?row.tick:old!.tick);if(refresh)clocks.set(actor,{frame,tick:row.tick});}
     if(previousCadence&&!row.selected[actor]){
      for(const [start,size]of[[actor*1536*64,1536*64],[row.deformedBytes+actor*1536*60,1536*60]])assert.deepEqual(bytes.subarray(start!,start!+size!),previousCadence.bytes.subarray(start!,start!+size!));
      assert.deepEqual(row.bounds.slice(actor*4,actor*4+4),previousCadence.row.bounds.slice(actor*4,actor*4+4));
     }
    }
    const refreshes=row.selected.filter(Boolean).length;assert.equal(row.work.paletteUpdates-row.beforeWork.paletteUpdates,refreshes);assert.equal(row.work.weightUpdates-row.beforeWork.weightUpdates,refreshes);assert.equal(row.work.partDeformations-row.beforeWork.partDeformations,refreshes*4);
    previousCadence={row,bytes};
   }
   if(row.conservativeBounds){
    assert.equal(row.conservativeBounds.length,32*4);
    for(let corner=0;corner<32*1536;corner++)for(let axis=0;axis<3;axis++){
     const bound=row.conservativeBounds[Math.floor(corner/384)],position=actual[corner*16+axis]!;
     assert(Number.isFinite(bound[0][axis])&&Number.isFinite(bound[1][axis])&&position>=bound[0][axis]&&position<=bound[1][axis],'Actual GPU position excluded by cold conservative bound');conservativePositionFields++;
    }
   }
   for(const [actor,pose]of (row.presentedActors??row.snapshot.payload.controller.observation.actors).entries()){
    const morphed=morph(base,profile.cornerIds,pose.deformation.morphWeights);
    for(const [part,skin]of f.source.skins.entries()){
     const palette=animationSkinPalette(f.source,skin.id,new Map(Object.entries(pose.poses)) as any),ordered=skin.bindings.map((b:any)=>b.boneId).sort().map((id:string)=>palette.get(id)!);const expected=controllerGpuNumericReference(morphed.subarray(part*384*128,(part+1)*384*128),ordered);
     const bounds=[Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity];
     for(let corner=0;corner<384;corner++){
      const offset=(actor*4+part)*384*16+corner*16;
      for(let i=0;i<16;i++){const got=actual[offset+i]!,error=Math.abs(got-expected[corner*16+i]!);assert(Number.isFinite(got)&&error<3e-5);fields++;maxError=Math.max(maxError,error);}
      const reference=[...expected.slice(corner*16,corner*16+3),...expected.slice(corner*16+4,corner*16+7),input[part]!.uvs[corner*2]!,input[part]!.uvs[corner*2+1]!,...expected.slice(corner*16+12,corner*16+15),...expected.slice(corner*16+8,corner*16+12)];
      for(let i=0;i<15;i++){const got=native[(actor*4+part)*384*15+corner*15+i]!,error=Math.abs(got-reference[i]!);assert(Number.isFinite(got)&&error<3e-5);nativeFields++;maxError=Math.max(maxError,error);}
      for(let i=0;i<3;i++){bounds[i]=Math.min(bounds[i]!,actual[offset+i]!);bounds[3+i]=Math.max(bounds[3+i]!,actual[offset+i]!);}
     }assert.deepEqual(row.bounds[actor*4+part],bounds);
    }
   }
  }assert.equal(sessions.size,1);assert.equal(fields,37*32*1536*16);assert.equal(nativeFields,37*32*1536*15);assert.equal(conservativePositionFields,10*32*1536*3);assert.equal(receipt.conservativePositionFields,conservativePositionFields);assert.equal(receipt.ownerReleased,true);
  files.push(...readdirSync(f.root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)));
  return{raw,output,actualCommittedTicks:600,coldVersions:1,actualDevices:1,runtimeSessions:sessions.size,actualEpochs:37,actualHolds:10,privateCadenceFrames:27,cadenceRefreshes,cadenceWork:receipt.cadenceWork,gpuFields:fields,nativeFields,conservativePositionFields,maxError,work:receipt.work,diagnosticFinalWork:receipt.diagnosticFinalWork,adapter:receipt.adapter,negativeCases:receipt.negativeCases,scope:'Single cold/version/device600Tick actual Core journey with27 private1/2/4 and7framecull subset presentations; held actual GPU bytes/bounds unchanged, reference fields cover mixed actor epochs. Four pre-write negatives plus real late GPU collapse preserve prior bytes and enforce failed continuation; normal host cadence/window/device loss/driver release/performance remain unqualified.',formalP82_02:'NOT_RUN'};
 }}
],['scripts/engine/check-r15-controller-player-residency.ts',...Object.keys(deps.metafile!.inputs),...nativeRuntimeEvidenceSources(),...rustInputs(),player,'target/debug/game-runtime.exe','docs/design/R15-CONTROLLER-PLAYER-RESIDENCY-CONTRACT.json'],()=>files);
