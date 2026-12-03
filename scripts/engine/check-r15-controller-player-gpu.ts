import assert from 'node:assert/strict';import {createHash} from 'node:crypto';
import {mkdirSync,mkdtempSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';import {resolve,join} from 'node:path';import {spawnSync} from 'node:child_process';import {build} from 'esbuild';
import {createControllerProjectFixture} from './controller-project-fixture.ts';import {controllerPlayerFixture} from './controller-player-fixture.ts';
import {buildAnimationResourcePreview} from '../../studio/animation/animation-resource-preview.ts';
import {compileAnimationMorphGpuInput} from '../../studio/animation/animation-morph-gpu-input.ts';import {animationSkinPalette} from '../../studio/animation/animation-skinning.ts';
import {nativeAnimationDeliveryClosure} from '../../studio/compiler/native-animation-delivery.ts';import {nativeRuntimeEvidenceSources} from '../r10/native-runtime-sources.ts';import {rustInputs} from '../r10/architecture-rust-regression.ts';import {runEngineGate} from './evidence.ts';
import {prepareNativeProjectDefinition} from '../../studio/compiler/native-project-loader.ts';
mkdirSync('artifacts/engine-functional/r15-controller-player-gpu',{recursive:true});const out=mkdtempSync(resolve('artifacts/engine-functional/r15-controller-player-gpu/run-')),files:string[]=[];
const deps=await build({entryPoints:['scripts/engine/check-r15-controller-player-gpu.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
const player=resolve('target/debug/ai-game-player.exe');let f:ReturnType<typeof createControllerProjectFixture>,pkg:ReturnType<typeof controllerPlayerFixture>;
const unit=(v:number[])=>{const n=Math.hypot(...v);assert(n>1e-12);return v.map(v=>v/n);};
const dot=(a:number[],b:number[])=>a.reduce((v,x,i)=>v+x*b[i]!,0),cross=(a:number[],b:number[])=>[a[1]!*b[2]!-a[2]!*b[1]!,a[2]!*b[0]!-a[0]!*b[2]!,a[0]!*b[1]!-a[1]!*b[0]!];
function expected(input:Uint8Array,palette:number[][]){
 const view=new DataView(input.buffer,input.byteOffset,input.byteLength),output=new Float32Array(384*16);
 for(let corner=0;corner<384;corner++){
  const matrix=new Array<number>(16).fill(0);
  for(const base of[64,96])for(let influence=0;influence<4;influence++){const joint=view.getUint32(corner*128+base+influence*4,true),weight=view.getFloat32(corner*128+base+16+influence*4,true);palette[joint]!.forEach((n,i)=>matrix[i]+=n*weight);}
  const read=(offset:number)=>[0,1,2].map(i=>view.getFloat32(corner*128+offset+i*4,true));
  const a=matrix.slice(0,3),b=matrix.slice(4,7),c=matrix.slice(8,11),sign=Math.sign(dot(a,cross(b,c))),co=[cross(b,c),cross(c,a),cross(a,b)];assert.notEqual(sign,0);
  const direction=(v:number[])=>[0,1,2].map(i=>a[i]!*v[0]!+b[i]!*v[1]!+c[i]!*v[2]!);
  const normal=(v:number[])=>unit([0,1,2].map(i=>(co[0]![i]!*v[0]!+co[1]![i]!*v[1]!+co[2]![i]!*v[2]!)*sign));
  const p=direction(read(0)).map((n,i)=>n+matrix[12+i]!),n=normal(read(16)),raw=direction(read(32)),t=unit(raw.map((x,i)=>x-n[i]!*dot(n,raw))),o=normal(read(48));
  output.set([...p,1,...n,1,...t,view.getFloat32(corner*128+44,true)*sign,...o,0],corner*16);
 }return output;
}
function run(name:string,input:unknown,tick=0,gpu=true){
 const path=join(f.root,name+'.json'),request=join(out,'request-'+name+'.json'),output=join(out,name+'.json');writeFileSync(path,JSON.stringify(input));writeFileSync(request,JSON.stringify({ticks:tick}));files.push(path,request);
 const child=spawnSync(player,gpu?['--package',path,'--observe-controller-gpu',output,'--request',request]:['--package',path,'--smoke','1'],{encoding:'utf8',windowsHide:true,timeout:90000,maxBuffer:4*1024*1024});
 const raw=join(out,'process-'+name+'.json');writeFileSync(raw,JSON.stringify({exit:child.status,error:child.error?.message,stdout:child.stdout,stderr:child.stderr}));files.push(raw);assert(!child.error);return{child,raw,output,binary:output.replace(/\.json$/u,'.vertices.bin')};
}
function referenceInputs(){
 const catalog=pkg.runtime.native.controller.catalog!;
 const bytes=catalog.parts.map((p:any,i:number)=>{
  const state={schemaVersion:'1.0.0',instanceId:f.document.runtimeSource.bindings[0]!.id,animationId:f.source.animationId,clipId:'clip:idle',anchorTick:0,positionTick:0,simulationTicksPerSecond:60,speed:{numerator:1,denominator:1},playing:true,loop:true};
  const preview=buildAnimationResourcePreview({kind:'animation-resource-preview',requestId:'controller-gpu-extra-reference-'+i,projectRoot:f.root,inspectorExecutable:player,resourceId:p.resource,expectedArtifactHash:p.sourceHash,expectedSourceHash:p.animationHash, binding:{schemaVersion:'1.9.0',descriptorPath:null,sourcePath:p.animationPath,sourceHash:p.animationHash,skinId:p.skinId,state}} as any);
  assert.equal(preview.parts.length,1);assert.equal(preview.parts[0]!.vertexCount,384);return preview.parts[0]!.vertexBytes;
 });const base=new Uint8Array(1536*128);bytes.forEach((v,i)=>base.set(v,i*384*128));return base;
}
function admitVariant(transform:number[]|null,collapse=false){
 const fresh=createControllerProjectFixture(mkdtempSync(join(out,'variant-'))),document:any=structuredClone(fresh.document);
 document.runtimeSource.deformations.morph.partTransform=transform;
 if(collapse){
  const actor=fresh.scene.objects.find(o=>o.id===document.runtimeSource.bindings[0].key.object)!;
  actor.components.find(c=>c.type==='animation:deformation-parameters')!.data.morphA=1;
  f=fresh;pkg=controllerPlayerFixture(f);const packed=referenceInputs(),view=new DataView(packed.buffer,packed.byteOffset,packed.byteLength);
  // Use the actual packed corner normal, rather than assuming an asset axis.
  document.runtimeSource.deformations.morph.targets[0].deltas[0].normal=[0,1,2].map(i=>-view.getFloat32(16+i*4,true));
 }
 const text=JSON.stringify(document,null,2)+'\n',hash=createHash('sha256').update(text).digest('hex');
 fresh.put('animations/controllers.json',text);fresh.put(fresh.manifest.scene,fresh.scene);fresh.put('scripts/runtime.json',{...fresh.manifest,animation:{...fresh.manifest.animation,controllerHash:hash}});
 f={...fresh,document,definition:prepareNativeProjectDefinition(fresh.root)};pkg=controllerPlayerFixture(f);
}
await runEngineGate('R15','r15-render-animation/1','controller-player-gpu','ACTUAL_PRIVATE_PLAYER_GPU_COMPUTE_PARTIAL_NORMAL_RESIDENCY_WINDOW_NOT_INSTALLED',[
 {id:'actual-player13-verified-four-glb-and320core-pose-snapshots-to7864320gpu-fields-match-independent-morph-and-skin-reference',run(){
  f=createControllerProjectFixture(out);pkg=controllerPlayerFixture(f);const catalog=pkg.runtime.native.controller.catalog!,profile=f.document.runtimeSource.deformations.morph;
  const input=catalog.parts.map((p:any,i:number)=>{
   const state={schemaVersion:'1.0.0',instanceId:f.document.runtimeSource.bindings[0]!.id,animationId:f.source.animationId,clipId:'clip:idle',anchorTick:0,positionTick:0,simulationTicksPerSecond:60,speed:{numerator:1,denominator:1},playing:true,loop:true};
   const preview=buildAnimationResourcePreview({kind:'animation-resource-preview',requestId:'controller-gpu-reference-'+i,projectRoot:f.root,inspectorExecutable:player,resourceId:p.resource,expectedArtifactHash:p.sourceHash,expectedSourceHash:p.animationHash,
    binding:{schemaVersion:'1.9.0',descriptorPath:null,sourcePath:p.animationPath,sourceHash:p.animationHash,skinId:p.skinId,state}} as any);
   assert.equal(preview.parts.length,1);assert.equal(preview.parts[0]!.vertexCount,384);return preview.parts[0]!.vertexBytes;
  });
  const base=new Uint8Array(1536*128);input.forEach((v,i)=>base.set(v,i*384*128));
  const morph=compileAnimationMorphGpuInput({schemaVersion:'1.0.0',id:'morph-set:controller-cpu',animationId:f.source.animationId,meshResourceId:'mesh:controller-base',meshPartId:'part:controller-base',meshSourceHash:catalog.baseHash,tracks:[],targets:profile.targets} as any,profile.partTransform??undefined);
  let fields=0,maxError=0;const rows=[];
  for(const tick of[0,121,135,241,300,301,331,421,480,600]){
   const r=run('gpu-'+tick,pkg,tick);assert.equal(r.child.status,0,r.child.stdout+r.child.stderr);files.push(r.output,r.binary);
   const receipt=JSON.parse(readFileSync(r.output,'utf8')),bytes=readFileSync(r.binary),got=new Float32Array(bytes.buffer,bytes.byteOffset,bytes.byteLength/4);
   assert.equal(receipt.version,'native-controller-player-gpu/1');assert.equal(receipt.tick,tick);assert.equal(receipt.actors,32);assert.equal(receipt.parts,4);assert.equal(receipt.vertexFields,32*1536*16);
   assert.equal(receipt.vertexBytes,32*1536*64);assert.equal(receipt.vertexHash,createHash('sha256').update(bytes).digest('hex'));assert.notEqual(receipt.adapter.deviceType,'Cpu');
   assert.equal(receipt.coldVertexUploads,4);assert.equal(receipt.coldDeltaUploads,4);assert.equal(receipt.paletteUploads,32);assert.equal(receipt.weightUploads,32);assert.equal(receipt.hotVertexUploads,0);
   assert.equal(receipt.controllerResources.actualMeshReads,4);assert.equal(receipt.controllerResources.actualSourceReads,1);assert(receipt.gpuPayloadBytes<=256*1024*1024);assert(receipt.stagingBytes<=16*1024*1024);
   for(const [actor,pose]of receipt.renderSnapshot.payload.controller.observation.actors.entries()){
    const morphed=morph(base,profile.cornerIds,pose.deformation.morphWeights);
    for(const [part,skin]of f.source.skins.entries()){
     const palette=animationSkinPalette(f.source,skin.id,new Map(Object.entries(pose.poses)) as any),ordered=skin.bindings.map((b:any)=>b.boneId).sort().map((id:string)=>palette.get(id)!);
     const reference=expected(morphed.subarray(part*384*128,(part+1)*384*128),ordered);
     for(let i=0;i<reference.length;i++){const actual=got[(actor*4+part)*384*16+i]!,error=Math.abs(actual-reference[i]!);assert(Number.isFinite(actual)&&error<3e-5,'GPU field '+actor+'/'+part+'/'+i+': '+actual+' != '+reference[i]);fields++;maxError=Math.max(maxError,error);}
    }
   }rows.push({tick,raw:r.raw,output:r.output,binary:r.binary,adapter:receipt.adapter,coldVertexUploads:receipt.coldVertexUploads,coldDeltaUploads:receipt.coldDeltaUploads});
  }assert.equal(fields,7864320);files.push(...readdirSync(f.root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)));
  return{rows,actualActorSnapshots:320,vertexFieldsCompared:fields,maxError,scope:'Independent fresh GPU device/process at each sampledTick, actual cold bytes and numeric reference; no repeated-frame residency, ordinary window, performance or device loss qualification.',formalP82_02:'NOT_RUN'};
 }},
 {id:'ordinary-window-remains-unavailable-and-all-seven-file-drift-reject-before-private-device-work',run(){
  assert(f);const window=run('window',pkg,0,false);assert.notEqual(window.child.status,0);assert.match(window.child.stdout+window.child.stderr,/NATIVE_CONTROLLER_PLAYER_WINDOW_UNAVAILABLE/u);
  const closure=nativeAnimationDeliveryClosure(f.root,[f.definition]);assert.equal(closure.files.length,7);const rows=[];
  for(const [i,file]of closure.files.entries()){const path=join(f.root,file.path),bytes=readFileSync(path);try{writeFileSync(path,Buffer.concat([bytes,Buffer.from(' ')]));const r=run('drift-'+i,pkg);assert.notEqual(r.child.status,0);assert.match(r.child.stdout+r.child.stderr,/(?:NATIVE_CONTROLLER_PLAYER_RESOURCE_HASH_MISMATCH|NATIVE_ANIMATION_RESOURCE_HASH_MISMATCH)/u);rows.push({path:file.path,raw:r.raw});}finally{writeFileSync(path,bytes);}}
  return{ordinaryWindow:'UNAVAILABLE',actualResourceRejections:7,rows,formalP82_02:'NOT_RUN'};
 }},
 {id:'actual-nonuniform-reflected-morph-part-transform-matches-independent-reference-and-degenerate-gpu-candidate-is-never-published',run(){
  admitVariant([-2,0,0,0,0,3,0,0,0,0,4,0,5,6,7,1]);const base=referenceInputs(),profile:any=f.document.runtimeSource.deformations.morph,catalog=pkg.runtime.native.controller.catalog!;
  const morph=compileAnimationMorphGpuInput({schemaVersion:'1.0.0',id:'morph-set:controller-extra',animationId:f.source.animationId,meshResourceId:'mesh:controller-base',meshPartId:'part:controller-base',meshSourceHash:catalog.baseHash,tracks:[],targets:profile.targets} as any,profile.partTransform);
  const r=run('gpu-transform',pkg,121);assert.equal(r.child.status,0,r.child.stdout+r.child.stderr);files.push(r.output,r.binary);const receipt=JSON.parse(readFileSync(r.output,'utf8')),bytes=readFileSync(r.binary),got=new Float32Array(bytes.buffer,bytes.byteOffset,bytes.byteLength/4);let fields=0,maxError=0;
  for(const [actor,pose]of receipt.renderSnapshot.payload.controller.observation.actors.entries()){
   const morphed=morph(base,profile.cornerIds,pose.deformation.morphWeights);
   for(const [part,skin]of f.source.skins.entries()){
    const palette=animationSkinPalette(f.source,skin.id,new Map(Object.entries(pose.poses)) as any),ordered=skin.bindings.map((b:any)=>b.boneId).sort().map((id:string)=>palette.get(id)!);const ref=expected(morphed.subarray(part*384*128,(part+1)*384*128),ordered);
    for(let i=0;i<ref.length;i++){const value=got[(actor*4+part)*384*16+i]!,error=Math.abs(value-ref[i]!);assert(Number.isFinite(value)&&error<3e-5);fields++;maxError=Math.max(maxError,error);}
   }
  }assert.equal(fields,786432);files.push(...readdirSync(f.root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)));
  admitVariant(null,true);const invalid=run('gpu-degenerate',pkg,0);assert.notEqual(invalid.child.status,0);assert.match(invalid.child.stdout+invalid.child.stderr,/NATIVE_CONTROLLER_PLAYER_GPU_INVALID_OUTPUT/u);
  files.push(...readdirSync(f.root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)));
  return{raw:r.raw,transformedFields:fields,maxError,actualDegenerateRejection:invalid.raw,publishedDegenerateSuccess:false,normalResidency:'NOT_INSTALLED',formalP82_02:'NOT_RUN'};
 }}
],['scripts/engine/check-r15-controller-player-gpu.ts',...Object.keys(deps.metafile!.inputs),...nativeRuntimeEvidenceSources(),...rustInputs(),player,'target/debug/game-runtime.exe','docs/design/R15-CONTROLLER-PLAYER-GPU-CONTRACT.json'],()=>files);
