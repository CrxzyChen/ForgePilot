import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {createControllerProjectFixture} from './controller-project-fixture.ts';
import {controllerPlayerFixture} from './controller-player-fixture.ts';
import {controllerSha} from './controller-project-resource-fixture.ts';
import {nativeAnimationDeliveryClosure} from '../../studio/compiler/native-animation-delivery.ts';
import {nativeRuntimeEvidenceSources} from '../r10/native-runtime-sources.ts';
import {runEngineGate} from './evidence.ts';
mkdirSync('artifacts/engine-functional/r15-controller-player-cold',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-functional/r15-controller-player-cold/run-')),files:string[]=[];
let f:ReturnType<typeof createControllerProjectFixture>,pkg:ReturnType<typeof controllerPlayerFixture>;
function run(name:string,input:unknown,ticks=0,verify=false){
  const path=join(f.root,'cold-'+name+'.json'),request=join(out,'request-'+name+'.json'),output=join(out,'observed-'+name+'.json');
  writeFileSync(path,JSON.stringify(input));writeFileSync(request,JSON.stringify({ticks}));files.push(path,request);
  const child=spawnSync(resolve('target/debug/ai-game-player.exe'),verify?['--package',path,'--verify']:['--package',path,'--observe-runtime',output,'--request',request],
    {encoding:'utf8',windowsHide:true,timeout:60000,maxBuffer:4*1024*1024});
  const raw=join(out,'process-'+name+'.json');writeFileSync(raw,JSON.stringify({exit:child.status,error:child.error?.message,stdout:child.stdout,stderr:child.stderr}));files.push(raw);assert(!child.error);
  if(!verify&&child.status===0)files.push(output);return{child,raw,output};
}
await runEngineGate('R15','r15-render-animation/1','controller-player-cold','ACTUAL_PLAYER_COLD_FILE_SEMANTIC_ADMISSION_PARTIAL_GPU_WINDOW_NOT_INSTALLED',[
  {id:'actual-independent-full-player13-cold-seven-file-closure-semantic-vertices-and-resident600tick-pose-consumption',run(){
    f=createControllerProjectFixture(out);pkg=controllerPlayerFixture(f);
    const {child,raw,output}=run('valid600',pkg,600);assert.equal(child.status,0,child.stdout+child.stderr);
    const r=JSON.parse(readFileSync(output,'utf8')),cold=r.controller_resources;
    assert.equal(r.tick,600);assert.equal(r.renderSnapshot.payload.controller.observation.actors.length,32);assert(cold);
    assert.equal(cold.version,'native-controller-player-resources/1');assert.equal(cold.actualSourceReads,1);assert.equal(cold.actualMeshReads,4);assert.equal(cold.actualDocumentReads,2);
    assert.equal(cold.actualSourceParses,1);assert.equal(cold.actualMeshDecodes,4);assert.deepEqual(cold.paletteGroups,[1]);assert.equal(cold.cornersPerScene,1536);
    const verified=run('valid-verify',pkg,0,true);assert.equal(verified.child.status,0,verified.child.stdout+verified.child.stderr);
    const verification=JSON.parse(verified.child.stdout);assert.equal(verification.renderer,'controller-cpu-admission-window-unavailable');assert.equal(verification.validatedMeshCount,4);
    files.push(...readdirSync(f.root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)));
    return{raw,output,cold,verificationRaw:verified.raw,verification,actualCommittedTicks:600,actors:32,scope:'Actual cold byte closure, semantic weights and shared metadata grouping retained during internal Runtime pose journey; no GPU/palette numeric output or normal window qualification.'};
  }},
  {id:'each-post-compile-resource-drift-rejects-in-both-observation-and-package-verification',run(){
    assert(f);const closure=nativeAnimationDeliveryClosure(f.root,[f.definition]);assert.equal(closure.files.length,7);const rows=[];
    for(const [i,file]of closure.files.entries()){
      const path=join(f.root,file.path),before=readFileSync(path);
      try{writeFileSync(path,Buffer.concat([before,Buffer.from(' ')]));
        for(const verify of [false,true]){const {child,raw}=run('drift-'+i+'-'+verify,pkg,0,verify);assert.notEqual(child.status,0);
          assert.match(child.stdout+child.stderr,/(?:NATIVE_CONTROLLER_PLAYER_RESOURCE_HASH_MISMATCH|NATIVE_ANIMATION_RESOURCE_HASH_MISMATCH)/u);rows.push({path:file.path,verify,raw});}
      }finally{writeFileSync(path,before);}
    }return{rows,actualRejectedProcesses:14,resourceFiles:7,committedTicksBeforeRejection:0};
  }},
  {id:'valid-new-physical-animation-hash-cannot-hide-foreign-skeleton-singular-bind-or-invalid-influences',run(){
    assert(f);const path=join(f.root,pkg.runtime.native.controller.catalog!.parts[0]!.animationPath),before=readFileSync(path),rows=[];
    try{for(let mode=0;mode<3;mode++){
      const source=JSON.parse(before.toString()),input:any=structuredClone(pkg);
      if(mode===0)source.skeletons[0].bones[0].pose.translation[0]=.125;
      if(mode===1)source.skins[3].bindings[15].inverseBindMatrix=new Array(16).fill(0);
      if(mode===2)source.skins[3].vertices[383].influences[0].weight=.5;
      const bytes=Buffer.from(JSON.stringify(source));writeFileSync(path,bytes);const hash=controllerSha(bytes);
      input.runtime.native.controller.catalog.parts.forEach((p:any)=>p.animationHash=hash);
      input.runtime.native.program.animation.skins.forEach((s:any)=>s.value.sourceHash=hash);
      const {child,raw}=run('semantic-'+mode,input);assert.notEqual(child.status,0);
      const expected=[/NATIVE_CONTROLLER_PLAYER_RESOURCE_SKELETON_CONFLICT/u,/Invalid animation affine matrix/u,/Unnormalized skin weights/u];
      assert.match(child.stdout+child.stderr,expected[mode]!);rows.push({mode,raw,actualPhysicalHash:hash});
    }}finally{writeFileSync(path,before);}
    return{rows,actualSemanticRejections:3,scope:'Physical bytes and declared animation hashes agree; semantic skeleton/matrix/influence violations still reject before simulation.'};
  }}
],['scripts/engine/check-r15-controller-player-cold.ts','scripts/engine/controller-project-fixture.ts','scripts/engine/controller-project-resource-fixture.ts',
  'scripts/engine/controller-player-fixture.ts',...nativeRuntimeEvidenceSources(),'target/debug/ai-game-player.exe','target/debug/game-runtime.exe',
  'docs/design/R15-CONTROLLER-PLAYER-COLD-CONTRACT.json'],()=>files);
