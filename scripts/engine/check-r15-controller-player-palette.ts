import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';import {spawnSync} from 'node:child_process';import {build} from 'esbuild';
import {createControllerProjectFixture} from './controller-project-fixture.ts';import {controllerPlayerFixture} from './controller-player-fixture.ts';
import {animationSkinPalette} from '../../studio/animation/animation-skinning.ts';
import {nativeRuntimeEvidenceSources} from '../r10/native-runtime-sources.ts';import {rustInputs} from '../r10/architecture-rust-regression.ts';import {runEngineGate} from './evidence.ts';
mkdirSync('artifacts/engine-functional/r15-controller-player-palette',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-functional/r15-controller-player-palette/run-')),files:string[]=[];
const deps=await build({entryPoints:['scripts/engine/check-r15-controller-player-palette.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
await runEngineGate('R15','r15-render-animation/1','controller-player-palette','ACTUAL_PLAYER_OWNED_NUMERIC_PALETTE_PARTIAL_GPU_WINDOW_NOT_INSTALLED',[
 {id:'actual-independent600tick320core-snapshots327680-matrix-fields-equal-semantic-ts-reference-and-four-parts-share-one-palette',run(){
  const f=createControllerProjectFixture(out),pkg=controllerPlayerFixture(f),path=join(f.root,'palette.json');writeFileSync(path,JSON.stringify(pkg));let values=0,maxError=0;const rows=[];
  for(const tick of[0,121,135,241,300,301,331,421,480,600]){
   const request=join(out,'request-'+tick+'.json'),output=join(out,'observed-'+tick+'.json');writeFileSync(request,JSON.stringify({ticks:tick}));
   const child=spawnSync(resolve('target/debug/ai-game-player.exe'),['--package',path,'--observe-runtime',output,'--request',request],{encoding:'utf8',windowsHide:true,timeout:60000,maxBuffer:4*1024*1024});
   const raw=join(out,'process-'+tick+'.json');writeFileSync(raw,JSON.stringify({exit:child.status,error:child.error?.message,stdout:child.stdout,stderr:child.stderr}));files.push(request,raw);assert(!child.error);assert.equal(child.status,0,child.stdout+child.stderr);files.push(output);
   const r=JSON.parse(readFileSync(output,'utf8')),palette=r.controller_palette,poses=r.renderSnapshot.payload.controller.observation.actors;
   assert.equal(r.tick,tick);assert.equal(palette.version,'native-controller-player-palette/1');assert.equal(palette.tick,tick);assert.deepEqual(palette.skinGroups,[0,0,0,0]);
   assert.equal(palette.actors.length,32);assert.deepEqual(palette.targetIds,['morph:lift','morph:spread']);
   assert.deepEqual(palette.work,{palettes:32,jointMatrices:512,bytes:32768,sourceReads:0,resourceParses:0,poseSamples:0});
   for(const [index,actor]of palette.actors.entries()){
    const pose=poses[index];assert.equal(actor.instance,pose.instance);assert.equal(actor.palettes.length,1);assert.equal(actor.palettes[0].length,16);
    for(const [part,skin]of f.source.skins.entries()){
     assert.equal(palette.skinIds[part],skin.id);const reference=animationSkinPalette(f.source,skin.id,new Map(Object.entries(pose.poses)) as any),ids=skin.bindings.map((b:any)=>b.boneId).sort();
     ids.forEach((id:string,bone:number)=>reference.get(id)!.forEach((expected,axis)=>{const difference=Math.abs(actor.palettes[palette.skinGroups[part]][bone][axis]-expected);assert(difference<2e-6);values++;maxError=Math.max(maxError,difference);}));
    }palette.targetIds.forEach((id:string,i:number)=>assert.equal(actor.weights[i],Math.fround(pose.deformation.morphWeights[id])));
   }assert.equal(r.controller_resources.actualSourceReads,1);assert.equal(r.controller_resources.actualMeshReads,4);
   rows.push({tick,output,raw,work:palette.work});
  }assert.equal(values,327680);files.push(...readdirSync(f.root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)));
  return{rows,actualActorSnapshots:320,comparedMatrixFields:values,maxError,compatibleGroups:1,partCount:4,gpu:'NOT_INSTALLED',window:'UNAVAILABLE',performance:'NOT_RUN',formalP82_02:'NOT_RUN'};
 }},
 {id:'exact-unignored-private-tests-cover-copied-cold-bindings-two-binding-modes-and-late-bad-pose-preserving-held-frame',run(){
  const args=['test','--locked','-p','ai-game-player','--bin','ai-game-player','native_controller_palette::tests::','--','--test-threads=1'];
  const child=spawnSync('cargo',args,{encoding:'utf8',windowsHide:true,timeout:180000,maxBuffer:4*1024*1024}),raw=join(out,'rust.json');writeFileSync(raw,JSON.stringify({command:['cargo',...args],exit:child.status,error:child.error?.message,stdout:child.stdout,stderr:child.stderr}));files.push(raw);assert(!child.error);assert.equal(child.status,0,child.stdout+child.stderr);
  const cases=[...child.stdout.matchAll(/^test (\S+) \.\.\. (\S+)$/gmu)].map(m=>({id:m[1],status:m[2]}));const expected=['compatible_parts_share_owned_palette_and_binding_modes_have_correct_order','late_bad_pose_rejects_without_modifying_previous_owned_frame','invalid_cold_count_duplicate_identity_and_singular_matrices_reject','identical_metadata_cannot_authorize_a_foreign_owned_frame'];
  assert.equal(cases.length,4);assert(cases.every(c=>c.status==='ok'));assert.deepEqual(cases.map(c=>c.id).sort(),expected.map(id=>'native_controller_palette::tests::'+id).sort());
  return{raw,cases,bindingModes:2,latePoseNegatives:16,coldNegatives:7,originalIgnoredAccepted:0,formalP82_02:'NOT_RUN'};
 }}
],['scripts/engine/check-r15-controller-player-palette.ts',...Object.keys(deps.metafile!.inputs),...nativeRuntimeEvidenceSources(),...rustInputs(),'target/debug/ai-game-player.exe','target/debug/game-runtime.exe','docs/design/R15-CONTROLLER-PLAYER-PALETTE-CONTRACT.json'],()=>files);
