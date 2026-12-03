import { ProjectManager } from '../studio/project/project-manager.ts';
import { rebaseAnimationMachineRootMotion } from '../studio/animation/animation-root-motion.ts';
import { projectSceneToRenderSnapshot } from '../studio/presentation/runtime-projection.ts';
import { contrastCentroid } from './fixtures/contrast-centroid.ts';
import { controlAnimationInstance, parseAnimationInstance, animationInstancePosition } from '../studio/animation/animation-instance.ts';
import { readRgbaCapture } from './fixtures/read-rgba-capture.ts';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';
import { buildAnimationResourcePreview } from '../studio/animation/animation-resource-preview.ts';
import { buildModelResourcePreview } from '../studio/model/model-resource-preview.ts';
import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import electron from 'electron';
import { animationChainGlb } from './fixtures/animation-chain-glb.ts';
const project = resolve(process.argv[2]);
const root = mkdtempSync(resolve('artifacts/p48-viewport-animation-'));
const manifest = JSON.parse(
  readFileSync(join(project, 'assets/asset-manifest.json'), 'utf8'),
);
const asset = manifest.assets.find((a: { kind: string }) => a.kind === 'mesh');
const sourcePath =
  'animations/' +
  readdirSync(join(project, 'animations')).find((p) =>
    p.endsWith('.animation.json'),
  );
const descriptorPath = String(
  readdirSync(join(project, 'models/imports'), { recursive: true }).find((p) =>
    String(p).endsWith('animation.import.json'),
  ),
).replaceAll('\\', '/');
if (process.argv.includes('--normal')) {
  const descriptor = JSON.parse(
    readFileSync(join(project, 'models/imports', descriptorPath), 'utf8'),
  );
  assert.deepEqual(
    readFileSync(join(project, descriptor.source.path)),
    animationChainGlb(),
    '--normal requires the documented analytic two-bone strip; its pixel probes are fixture-specific.',
  );
}
const bytes = readFileSync(join(project, sourcePath)),
  source = JSON.parse(bytes.toString('utf8'));
const binding = {
  schemaVersion: '1.0.0',
  sourcePath,
  descriptorPath: 'models/imports/' + descriptorPath,
  skinId: source.skins[0].id,
  state: {
    schemaVersion: '1.0.0',
    instanceId: 'animation-instance:test',
    animationId: source.animationId,
    clipId: source.clips[0].id,
    simulationTicksPerSecond: 60,
    anchorTick: 0,
    positionTick: 0,
    speed: { numerator: 1, denominator: 1 },
    playing: true,
    loop: false,
  },
};
const instanceCases: {
  tick: number;
  states: ReturnType<typeof parseAnimationInstance>[];
  expected: number[];
}[] = [];
if (process.argv.includes('--instances')) {
  assert.equal(source.ticksPerSecond, 60);
  assert.equal(source.clips[0].durationTicks, 60);
  let a = parseAnimationInstance(
    JSON.stringify({
      ...binding.state,
      loop: true,
      instanceId: 'animation-instance:a',
    }),
    source,
  );
  let b = parseAnimationInstance(
    JSON.stringify({
      ...binding.state,
      loop: true,
      instanceId: 'animation-instance:b',
      playing: false,
      positionTick: 30,
    }),
    source,
  );
  const capture = (tick: number, expected: number[]) => {
    assert.deepEqual(
      [a, b].map((s) => animationInstancePosition(source, s, tick) % 60),
      expected,
    );
    const states = JSON.parse(JSON.stringify([a, b]));
    instanceCases.push({ tick, states, expected });
  };
  capture(0, [0, 30]);
  capture(15, [15, 30]);
  a = controlAnimationInstance(source, a, 15, { kind: 'pause' });
  b = controlAnimationInstance(source, b, 15, {
    kind: 'seek',
    positionTick: 10,
  });
  b = controlAnimationInstance(source, b, 15, { kind: 'play' });
  capture(30, [15, 25]);
  a = controlAnimationInstance(source, a, 30, { kind: 'play' });
  a = controlAnimationInstance(source, a, 30, {
    kind: 'speed',
    numerator: 1,
    denominator: 2,
  });
  b = controlAnimationInstance(source, b, 30, {
    kind: 'speed',
    numerator: 2,
    denominator: 1,
  });
  capture(60, [30, 25]);
  capture(90, [45, 25]);
  b = controlAnimationInstance(source, b, 90, { kind: 'pause' });
  a = controlAnimationInstance(source, a, 90, {
    kind: 'seek',
    positionTick: 57.5,
  });
  capture(105, [5, 25]);
}
const savedScenePath = process.argv.includes('--saved-scene')
  ? 'scenes/animation-binding.scene.json'
  : undefined;
let savedDrawables:
  | ReturnType<typeof projectSceneToRenderSnapshot>['payload']['drawables']
  | undefined;
if (savedScenePath) {
  const manager = new ProjectManager({
    templateRoot: resolve('templates'),
    storageDirectory: join(root, 'project-manager'),
    engineVersion: '0.4.0-preview.1',
  });
  manager.openProject(project);
  const before = readFileSync(join(project, savedScenePath), 'utf8');
  manager.closeProject();
  manager.openProject(project);
  const reopened = readFileSync(join(project, savedScenePath), 'utf8');
  assert.equal(reopened, before);
  savedDrawables = projectSceneToRenderSnapshot({
    scene: JSON.parse(reopened),
    assets: manifest.assets,
  }).payload.drawables;
  assert.equal(savedDrawables.length, 2);
  const states = savedDrawables.map((d) => {
    assert(d.animation);
    assert(d.animation.schemaVersion !== '1.2.0');
    assert(d.animation.schemaVersion !== '1.6.0');
    assert(d.animation.schemaVersion !== '1.7.0');
    return parseAnimationInstance(JSON.stringify(d.animation.state), source);
  });
  assert.notEqual(states[0].instanceId, states[1].instanceId);
  for (const tick of [0, 30, 60])
    instanceCases.push({
      tick,
      states,
      expected: states.map(
        (s) => animationInstancePosition(source, s, tick) % 60,
      ),
    });
  writeFileSync(join(root, 'reopened-scene.json'), reopened);
  manager.closeProject();
}
const input = {
  projectRoot: project,
  resourceId: asset.id,
  expectedArtifactHash: asset.sha256,
  requestId: 'viewport_test',
  inspectorExecutable: resolve('target/debug/ai-game-player.exe'),
};
const model = buildModelResourcePreview({ ...input, kind: 'resource-preview' });
const animation = buildAnimationResourcePreview({
  ...input,
  kind: 'animation-resource-preview',
  expectedSourceHash: createHash('sha256').update(bytes).digest('hex'),
  binding,
});
const runtimeSnapshotPath = process.argv.includes('--runtime-snapshot')
  ? process.argv[process.argv.indexOf('--runtime-snapshot') + 1]
  : undefined;
const fixture = {
  machineRootSnapshot: process.argv.includes('--machine-root-snapshot')
    ? JSON.parse(
        readFileSync(
          process.argv[process.argv.indexOf('--machine-root-snapshot') + 1],
          'utf8',
        ),
      )
    : undefined,
  runtimeSnapshot: runtimeSnapshotPath
    ? JSON.parse(readFileSync(runtimeSnapshotPath, 'utf8')).full.renderSnapshot
    : undefined,
  model: {
    ...model,
    preview: {
      ...model.preview,
      images: model.preview.images.map((image) => ({
        ...image,
        bytes: [...image.bytes],
      })),
    },
  },
  animation: {
    ...animation,
    parts: animation.parts.map((p) => ({
      ...p,
      vertexBytes: [...p.vertexBytes],
    })),
  },
  binding,
  instanceCases,
  savedDrawables,
  asset,
};
const machineRootAnimation = fixture.machineRootSnapshot
  ? buildAnimationResourcePreview({
      ...input,
      kind: 'animation-resource-preview',
      expectedSourceHash: animation.sourceHash,
      binding: fixture.machineRootSnapshot.payload.drawables[0].animation,
    })
  : undefined;
const machineRootData = machineRootAnimation
  ? {
      ...machineRootAnimation,
      parts: machineRootAnimation.parts.map((p) => ({
        ...p,
        vertexBytes: [...p.vertexBytes],
      })),
    }
  : undefined;
const machineRootDraw = fixture.machineRootSnapshot?.payload.drawables[0];
const machineRootRawActor = machineRootDraw
  ? rebaseAnimationMachineRootMotion(
      source,
      machineRootDraw.animation.machine.checkpoint.state,
      machineRootDraw.rootMotion.target,
      {
        translation: machineRootDraw.transform3d.position,
        rotation: machineRootDraw.transform3d.rotation,
      },
      false,
    )
  : undefined;
writeFileSync(
  join(root, 'index.html'),
  `<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; img-src 'self' data:"><canvas></canvas><script type="module" src="./renderer.js"></script>`,
);
writeFileSync(
  join(root, 'renderer.ts'),
  `
import {drawWebGl3D,disposeWebGl3D} from ${JSON.stringify(resolve('studio/electron/renderer/webgl3d-renderer.ts').replaceAll('\\', '/'))};
import {loadImportedModelTextures} from ${JSON.stringify(resolve('studio/electron/renderer/model-import-texture-loader.ts').replaceAll('\\', '/'))};
import {consumeAnimationRootMotion} from ${JSON.stringify(resolve('studio/animation/animation-root-motion.ts').replaceAll('\\', '/'))};
import {animationChainPoint} from ${JSON.stringify(resolve('scripts/fixtures/animation-chain-glb.ts').replaceAll('\\', '/'))};
import {animationResourceKey} from ${JSON.stringify(resolve('studio/electron/renderer/animation-resource-loader.ts').replaceAll('\\', '/'))};
const f=${JSON.stringify(fixture)},machineRootData=${JSON.stringify(machineRootData) || 'undefined'},machineRootRawActor=${JSON.stringify(machineRootRawActor) || 'undefined'},canvas=document.querySelector('canvas');
const check=(c,m)=>{if(!c)throw Error(m);};
const resource={resourceId:f.asset.id,expectedArtifactHash:f.asset.sha256,key:f.asset.id+'@'+f.asset.sha256,status:'ready',data:f.model,textures:{bindings:new Map(),close(){}}};
f.model.preview.images.forEach(image=>image.bytes=new Uint8Array(image.bytes));
resource.textures=await loadImportedModelTextures({images:f.model.preview.images,textures:f.model.preview.draw.textures},new AbortController().signal);
f.animation.parts.forEach(p=>p.vertexBytes=new Uint8Array(p.vertexBytes));
const ar={...resource,binding:f.binding,data:f.animation};ar.key=animationResourceKey(ar);
const drawable={id:'component:test',objectId:'object:test',space:'3d',primitive:'mesh3d',visible:true,layer:0,transform3d:{position:[0,0,0],rotation:[0,0,0,1],scale:[1,1,1]},tint:[1,1,1,1],asset:{id:f.asset.id,kind:'mesh',sourceHash:f.asset.sha256,derivedHash:f.asset.sha256,projectPath:f.asset.path},animation:f.binding};
const snapshot={protocolVersion:'3.0.0-preview.1',kind:'render.snapshot',sessionId:'session:test',generation:1,sequence:0,tick:0,payload:{activeSceneId:'scene:test',resources:[],lights:[],cameras:[{id:'camera:test',space:'3d',primary:true,transform3d:{position:[1,1,5],rotation:[0,0,0,1],scale:[1,1,1]},verticalFovRadians:Math.PI/3,near:0.1,far:100,clearColor:[0.03,0.05,0.075,1]}],drawables:[drawable]}};
${process.argv.includes('--lit') ? `snapshot.payload.lights=[{id:'light:material',objectId:'object:light',kind:'directional',direction:[-1,0,-1],color:[1,1,1,1],intensity:1}];` : ''}
const frames=[];let lastPixels;const modelResources=[resource];let shadowEvidence,normalEvidence,outlineEvidence,boundsEvidence,recoveryEvidence;
const debugGl=canvas.getContext('webgl2',{antialias:true,alpha:false});
for(const name of ['drawArrays','beginTransformFeedback','bindBufferBase','bindTransformFeedback','getBufferSubData','bindBuffer','vertexAttribPointer']){const original=debugGl[name].bind(debugGl);debugGl[name]=(...args)=>{const result=original(...args),error=debugGl.getError();if(error)throw Error(name+' GL '+error+' '+args);return result;};}
function render(tick,shadow=false,minimumPixels=50){snapshot.tick=tick;const regions=drawWebGl3D({canvas,snapshot,width:320,height:240,pixelRatio:1,modelResources,animationResources:[ar],...(shadow?{shadow:{center:[1,1,0],radius:4,resolution:256,bias:0.003}}:{})});const gl=canvas.getContext('webgl2'),pixels=new Uint8Array(320*240*4);gl.readPixels(0,0,320,240,gl.RGBA,gl.UNSIGNED_BYTE,pixels);check(gl.getError()===gl.NO_ERROR,'WebGL error');lastPixels=pixels;let count=0,xsum=0;for(let i=0;i<pixels.length;i+=4)if(pixels[i+1]>pixels[i]+30&&pixels[i+2]>pixels[i]+30){count++;xsum+=(i/4)%320;}check(count>=minimumPixels,'Missing mesh pixels');return {tick,count,x:xsum/count,regions,snapshot:structuredClone(snapshot),png:canvas.toDataURL()};}
try{
 const a=render(0),b=render(30),c=render(60);frames.push(a,b,c);check(c.x>a.x+20&&b.x>a.x+10,'Geometry did not move');check(c.regions[0].left>a.regions[0].left+20,'Selection bounds did not move');
 ${
   process.argv.includes('--root-motion')
     ? `
 const rootBone=f.animation.source.skeletons.flatMap(s=>s.bones).find(b=>b.parentId===null);
 const target={kind:'bone',id:rootBone.id};
 const consumed=consumeAnimationRootMotion(f.animation.source,f.binding.state,target,{translation:[0,0,0],rotation:[0,0,0,1]},0,30);
 drawable.rootMotion={schemaVersion:'1.0.0',sourceHash:f.animation.sourceHash,target};
 drawable.transform3d.position=consumed.actor.translation;drawable.transform3d.rotation=consumed.actor.rotation;
 const extracted=render(30);frames.push(extracted);
 check(Math.abs(extracted.x-b.x)<.25,'Extracted root changed world mesh centroid');
 check(Math.abs(extracted.regions[0].left-b.regions[0].left)<.25,'Extracted root changed world bounds');
 const beforeRootHash=drawable.rootMotion.sourceHash;drawable.rootMotion.sourceHash='0'.repeat(64);
 let rejected=false;try{render(30)}catch{rejected=true;}check(rejected,'Stale root source accepted');
 drawable.rootMotion.sourceHash=beforeRootHash;
 delete drawable.rootMotion;drawable.transform3d.position=[0,0,0];drawable.transform3d.rotation=[0,0,0,1];
 `
     : ''
 }
 if(f.runtimeSnapshot){
   const initialSnapshot=structuredClone(snapshot);
   Object.assign(snapshot,structuredClone(f.runtimeSnapshot));
   const runtimeFrame=render(snapshot.tick);frames.push(runtimeFrame);
   check(snapshot.payload.drawables.some(d=>d.rootMotion),'Runtime root binding missing');
   Object.assign(snapshot,initialSnapshot);
 }
 if(f.machineRootSnapshot){
   const initialSnapshot=structuredClone(snapshot),savedData=ar.data,savedBinding=ar.binding,savedKey=ar.key;
   machineRootData.parts.forEach(p=>p.vertexBytes=new Uint8Array(p.vertexBytes));
   ar.data=machineRootData;ar.binding=f.machineRootSnapshot.payload.drawables[0].animation;ar.key=animationResourceKey(ar);
   Object.assign(snapshot,structuredClone(f.machineRootSnapshot));
   const extracted=render(snapshot.tick),extractedPixels=lastPixels;frames.push(extracted);
   const d=snapshot.payload.drawables[0];delete d.rootMotion;d.transform3d.position=machineRootRawActor.translation;d.transform3d.rotation=machineRootRawActor.rotation;
   render(snapshot.tick);const rawPixels=lastPixels;
   let differences=0;for(let i=0;i<rawPixels.length;i+=4)if(rawPixels.slice(i,i+4).some((v,j)=>v!==extractedPixels[i+j]))differences++;
   check(differences<20,'Machine root extraction changed world pixels '+differences);
   Object.assign(snapshot,initialSnapshot);ar.data=savedData;ar.binding=savedBinding;ar.key=savedKey;
 }
 const paused=structuredClone(drawable);paused.id='component:paused';paused.objectId='object:paused';paused.animation.state.instanceId='animation-instance:paused';paused.animation.state.playing=false;paused.transform3d.position=[-1,0,0];snapshot.payload.drawables.push(paused);
 const both=render(60);check(both.regions.length===2,'Independent instances missing');const active=both.regions.find(r=>r.objectId==='object:test'),still=both.regions.find(r=>r.objectId==='object:paused');check(active.left>still.left+40,'Instance buffers aliased');
 render(60,true);snapshot.payload.drawables=[drawable];render(0);disposeWebGl3D(canvas);render(60);disposeWebGl3D(canvas);
 ${
   process.argv.includes('--shadow')
     ? `
 const receiverHash='b'.repeat(64),receiverId='mesh:receiver';
 const receiverData=structuredClone(f.model);receiverData.resourceId=receiverId;receiverData.artifactHash=receiverHash;
 receiverData.preview.draw.geometry={modelId:'model:receiver',generatorVersion:'analytic-shadow-receiver',triangleCount:2,bounds:{min:[-3,-2,-1],max:[5,5,-1]},meshes:[{partId:'part:receiver',sourcePartId:'part:receiver',materialId:'material:receiver',positions:[-3,-2,-1,5,-2,-1,5,5,-1,-3,5,-1],normals:[0,0,1,0,0,1,0,0,1,0,0,1],uvs:[0,0,1,0,1,1,0,1],indices:[0,1,2,0,2,3],bounds:{min:[-3,-2,-1],max:[5,5,-1]}}],materials:[{id:'material:receiver',name:'Receiver',baseColor:[.8,.8,.8,1],doubleSided:true}]};
 receiverData.preview.draw.textures=[];receiverData.preview.draw.materialSettings=[{id:'material:receiver',doubleSided:true}];receiverData.preview.draw.mirroredParts=[];receiverData.preview.images=[];
 const receiver={...resource,key:receiverId+'@'+receiverHash,resourceId:receiverId,expectedArtifactHash:receiverHash,data:receiverData};modelResources.push(receiver);
 const receiverDrawable={...drawable,id:'component:receiver',objectId:'object:receiver',animation:undefined,asset:{id:receiverId,kind:'mesh',sourceHash:receiverHash,derivedHash:receiverHash,projectPath:'receiver.glb'}};
 snapshot.payload.drawables=[drawable,receiverDrawable];snapshot.payload.lights=[{id:'light:shadow',objectId:'object:light',kind:'directional',direction:[.7,0,-1],color:[1,1,1,1],intensity:1}];
 const shadows=[];
 for(const tick of [0,30,60]){
   const off=render(tick),offPixels=lastPixels;off.tick='shadow-off-'+tick;
   const on=render(tick,true),onPixels=lastPixels;on.tick='shadow-on-'+tick;frames.push(off,on);
   let count=0,x=0,y=0;
   for(let i=0;i<offPixels.length;i+=4){if(Math.max(offPixels[i],offPixels[i+1],offPixels[i+2])-Math.min(offPixels[i],offPixels[i+1],offPixels[i+2])<3&&offPixels[i]>80&&offPixels[i]-onPixels[i]>12){count++;x+=(i/4)%320;y+=Math.floor(i/4/320);}}
   check(count>40,'Missing animated cast shadow at '+tick);shadows.push({tick,count,x:x/count,y:y/count});
 }
 check(shadows[2].x>shadows[0].x+15,'Cast shadow stayed at bind pose '+JSON.stringify(shadows));
 shadowEvidence={receiverPlaneZ:-1,lightDirection:[.7,0,-1],samples:shadows,method:'Grey receiver pixels darkened by more than 12/255 versus shadow-disabled image at same tick; centroid must move at least 15 pixels by tick 60.'};
 disposeWebGl3D(canvas);
 `
     : ''
 }
 ${
   process.argv.includes('--normal')
     ? `
 snapshot.payload.drawables=[drawable];modelResources.splice(1);snapshot.payload.lights=[{id:'light:normal',objectId:'object:light',kind:'directional',direction:[-1,0,-1],color:[1,1,1,1],intensity:1}];
 const image=new ImageData(new Uint8ClampedArray([218,128,218,255]),1,1);
 const bitmap=await createImageBitmap(image,{premultiplyAlpha:'none',colorSpaceConversion:'none'});
 resource.textures.bindings.set('image:normal-test',bitmap);
 const normalCanvas=new OffscreenCanvas(1,1);normalCanvas.getContext('2d').putImageData(image,0,0);const normalPng=new Uint8Array(await (await normalCanvas.convertToBlob({type:'image/png'})).arrayBuffer());
 const normalHash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',normalPng)),v=>v.toString(16).padStart(2,'0')).join('');
 resource.data.preview.images=[{sha256:normalHash,mimeType:'image/png',width:1,height:1,decodedBytes:4,hasTransparency:false,bytes:normalPng}];
 // Analytic strip UVs run along +X/+Y, so the rest tangent is exactly +X.
 for(const mesh of resource.data.preview.draw.geometry.meshes)mesh.tangents=Array.from({length:mesh.positions.length/3},()=>[1,0,0,1]).flat();
 resource.data.preview.draw.textures=[{resourceId:'image:normal-test',imageHash:normalHash,texCoord:0,sampler:{wrapS:10497,wrapT:10497,minFilter:null,magFilter:null}}];
 const normalSamples=[];
 function greenAt(y,tick){const p=animationChainPoint(0,y,tick),scale=240/(2*Math.tan(Math.PI/6)*5),x=Math.round(160+(p[0]-1)*scale),row=Math.round(120+(p[1]-1)*scale);let sum=0;for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++)sum+=lastPixels[((row+dy)*320+x+dx)*4+1];return sum/9;}
 for(const normalScale of [0,1]){
   disposeWebGl3D(canvas);
   for(const material of resource.data.preview.draw.geometry.materials){material.normalTexture={resourceId:'image:normal-test',scale:normalScale};delete material.pbr;}
   for(const tick of [0,30,60]){const frame=render(tick);normalSamples.push({normalScale,tick,lower:greenAt(.3,tick),upper:greenAt(1.7,tick)});frame.tick='normal-'+normalScale+'-'+tick;frames.push(frame);}
 }
 const sample=(scale,tick)=>normalSamples.find(s=>s.normalScale===scale&&s.tick===tick);
 check(Math.abs(sample(1,0).lower-sample(1,60).lower)<3,'Root light changed during translation '+JSON.stringify(normalSamples));
 check(sample(1,0).upper>sample(1,60).upper+8,'Bent tangent did not rotate normal-map lighting '+JSON.stringify(normalSamples));
 check(Math.abs(sample(0,0).upper-sample(0,60).upper)<3,'Flat normal changed under in-plane rotation '+JSON.stringify(normalSamples));
 check(sample(1,0).upper>sample(0,0).upper+8,'Normal map had no visible effect '+JSON.stringify(normalSamples));
 normalEvidence={normalPixel:[218,128,218,255],samples:normalSamples,method:'Analytic chain interior 3x3 pixel probes; normal-map lighting changes on rotating upper bone, remains stable on translating root; scale=0 control remains stable.'};
 disposeWebGl3D(canvas);bitmap.close();
 `
     : ''
 }
 ${
   process.argv.includes('--outline')
     ? `
 snapshot.payload.drawables=[drawable];modelResources.splice(1);snapshot.payload.lights=[];
 const outlineSamples=[];
 for(const width of [0,.06]){
   disposeWebGl3D(canvas);
   for(const material of resource.data.preview.draw.geometry.materials)material.outline={width,color:[1,0,0]};
   for(const tick of [0,30,60]){
     const frame=render(tick);frame.tick='outline-'+width+'-'+tick;frames.push(frame);
     let count=0,x=0;for(let i=0;i<lastPixels.length;i+=4)if(lastPixels[i]>lastPixels[i+1]+40&&lastPixels[i]>lastPixels[i+2]+40){count++;x+=(i/4)%320;}
     if(width===0)check(count===0,'Outline visible when disabled');else check(count>50,'Missing animated outline '+tick);
     outlineSamples.push({width,tick,count,x:count?x/count:null,bodyX:frame.x});
   }
 }
 const on=outlineSamples.filter(s=>s.width>0);check(on[2].x>on[0].x+20,'Outline did not follow animation');
 for(const s of on)check(Math.abs(s.x-s.bodyX)<12,'Outline detached from deformed silhouette '+JSON.stringify(s));
 outlineEvidence={samples:outlineSamples,method:'Red inverted-hull outline pixels absent at width=0, present at width=.06, centroid follows body at fixed ticks.'};disposeWebGl3D(canvas);
 `
     : ''
 }
 ${
   process.argv.includes('--bounds')
     ? `
 snapshot.payload.drawables=[drawable];modelResources.splice(1);drawable.transform3d.position=[-3.4,0,0];
 const hidden=render(0,false,0);hidden.tick='bounds-outside';frames.push(hidden);
 check(hidden.count===0,'Fixture must begin outside viewport');check(hidden.regions.length===0,'Offscreen object returned a selectable region '+JSON.stringify(hidden.regions));
 const entered=render(60);entered.tick='bounds-entered';frames.push(entered);check(entered.regions.length===1,'Animated object failed to enter selection bounds');
 let outside=0;const r=entered.regions[0];
 for(let i=0;i<lastPixels.length;i+=4)if(lastPixels[i+1]>lastPixels[i]+30&&lastPixels[i+2]>lastPixels[i]+30){const x=(i/4)%320,y=239-Math.floor(i/4/320);if(x<r.left-1||x>r.right+1||y<r.top-1||y>r.bottom+1)outside++;}
 check(outside===0,'Rendered animation escapes selection bounds');
 const staticDrawable={...drawable,animation:undefined,transform3d:structuredClone(drawable.transform3d)};snapshot.payload.drawables=[staticDrawable];
 for(const position of [[-10,0,0],[10,0,0],[0,-10,0],[0,10,0]]){staticDrawable.transform3d.position=position;const off=render(0,false,0);check(off.count===0&&off.regions.length===0,'Static offscreen selection region '+JSON.stringify(position));}
 staticDrawable.transform3d.position=[1,0,-110];const far=render(0,false,0);check(far.count===0&&far.regions.length===0,'Far-clipped model remained selectable');
 staticDrawable.transform3d.position=[1,0,4.95];staticDrawable.transform3d.scale=[1,1,.1];const near=render(0,false,0);check(near.count===0&&near.regions.length===0,'Near-clipped model remained selectable');
 staticDrawable.transform3d.position=[1,0,4.9];const crossing=render(0);crossing.tick='bounds-near-crossing';frames.push(crossing);check(crossing.regions.length===1,'Near-plane crossing lost bounds');
 const nr=crossing.regions[0];let escaped=0;for(let i=0;i<lastPixels.length;i+=4)if(lastPixels[i+1]>lastPixels[i]+30&&lastPixels[i+2]>lastPixels[i]+30){const x=(i/4)%320,y=239-Math.floor(i/4/320);if(x<nr.left-1||x>nr.right+1||y<nr.top-1||y>nr.bottom+1)escaped++;}check(escaped===0,'Near-plane crossing underbounded visible pixels');
 boundsEvidence={clipPlanes:true,nearCrossingPixels:crossing.count,initialPixels:hidden.count,enteredPixels:entered.count,outside,region:r,staticScreenEdges:4};disposeWebGl3D(canvas);
 `
     : ''
 }
 ${
   process.argv.includes('--recovery')
     ? `
 snapshot.payload.drawables=[drawable];modelResources.splice(1);drawable.transform3d.position=[0,0,0];
 const cases=[];
 function rejected(name,mutate,restore){render(60);mutate();let message='';try{render(60);}catch(e){message=String(e);}check(message.length>0,'Invalid resource was not rejected: '+name);const gl=canvas.getContext('webgl2'),pixels=new Uint8Array(320*240*4);gl.readPixels(0,0,320,240,gl.RGBA,gl.UNSIGNED_BYTE,pixels);for(let i=4;i<pixels.length;i+=4)for(let c=0;c<3;c++)check(pixels[i+c]===pixels[c],'Old or partial frame remains after '+name);restore();const recovered=render(60);recovered.tick='recovered-'+name;frames.push(recovered);cases.push({name,message,recoveredPixels:recovered.count});}
 rejected('loading',()=>ar.status='loading',()=>ar.status='ready');
 rejected('failed',()=>ar.status='error',()=>ar.status='ready');
 const clip=drawable.animation.state.clipId;rejected('clip',()=>drawable.animation.state.clipId='clip:missing',()=>drawable.animation.state.clipId=clip);
 const revision=ar.data.revision,bone=ar.data.parts[0].boneIds[0];rejected('mapping',()=>{ar.data.revision='changed';ar.data.parts[0].boneIds[0]='bone:missing';},()=>{ar.data.revision=revision;ar.data.parts[0].boneIds[0]=bone;});
 recoveryEvidence={cases,oldFrameCleared:true};disposeWebGl3D(canvas);
 `
     : ''
 }
 ${
   process.argv.includes('--instances') || savedScenePath
     ? `
 snapshot.payload.drawables=f.savedDrawables??[structuredClone(drawable),structuredClone(drawable)];
 if(!f.savedDrawables)for(let i=0;i<2;i++){const d=snapshot.payload.drawables[i];d.id='component:instance-'+i;d.objectId='object:instance-'+i;d.transform3d.position=[i===0?-1:1.3,0,0];}
 for(const c of f.instanceCases){
   c.states.forEach((state,i)=>snapshot.payload.drawables[i].animation.state=state);
   const frame=render(c.tick);check(frame.regions.length===2,'Two independent render instances missing');frame.tick='instances-'+c.tick;frames.push(frame);
   snapshot.payload.drawables=JSON.parse(JSON.stringify(snapshot.payload.drawables));disposeWebGl3D(canvas);const reopened=render(c.tick);check(reopened.png===frame.png,'Reopened instance states changed pixels');
 }
 disposeWebGl3D(canvas);
 `
     : ''
 }
 window.result={status:'PASS',instanceCases:f.instanceCases,frames,shadowEvidence,normalEvidence,outlineEvidence,boundsEvidence,recoveryEvidence,independentInstances:true,shadowPass:true,bounds:true,disposeRecreate:true};
}catch(e){window.result={status:'FAIL',frames,message:String(e),stack:e.stack};}
`,
);
await build({
  entryPoints: [join(root, 'renderer.ts')],
  bundle: true,
  platform: 'browser',
  format: 'esm',
  outfile: join(root, 'renderer.js'),
  logLevel: 'error',
});
writeFileSync(
  join(root, 'main.cjs'),
  `const {app,BrowserWindow}=require('electron'),fs=require('fs');app.setPath('userData',${JSON.stringify(join(root, 'user-data'))});app.whenReady().then(async()=>{const w=new BrowserWindow({show:false,webPreferences:{contextIsolation:true,sandbox:true}});try{await w.loadFile(${JSON.stringify(join(root, 'index.html'))});let result;for(let n=0;n<500;n++){result=await w.webContents.executeJavaScript('window.result');if(result)break;await new Promise(r=>setTimeout(r,10));}if(!result)throw Error('Renderer result timeout');for(const frame of result.frames??[]){fs.writeFileSync(${JSON.stringify(root)}+'/tick-'+frame.tick+'.png',Buffer.from(frame.png.split(',')[1],'base64'));delete frame.png;fs.writeFileSync(${JSON.stringify(root)}+'/snapshot-'+frame.tick+'.json',JSON.stringify(frame.snapshot));delete frame.snapshot;}fs.writeFileSync(${JSON.stringify(join(root, 'result.json'))},JSON.stringify(result,null,2));console.log(JSON.stringify(result));w.destroy();app.exit(result.status==='PASS'?0:1);}catch(e){console.error(e);app.exit(1);}});`,
);
const run = spawnSync(electron as unknown as string, [join(root, 'main.cjs')], {
  encoding: 'utf8',
  windowsHide: true,
  timeout: 30000,
});
writeFileSync(join(root, 'electron.log'), run.stdout + run.stderr);
assert.equal(run.status, 0, run.stdout + run.stderr);
console.log(run.stdout, root);

if (process.argv.includes('--native')) {
  const comparisons = [];
  for (const tick of [
    0,
    30,
    60,
    ...instanceCases.map((c) => `instances-${c.tick}`),
  ]) {
    const output = join(root, `native-${tick}.png`);
    const run = spawnSync(
      resolve('target/debug/ai-game-player.exe'),
      [
        '--render-snapshot',
        join(root, `snapshot-${tick}.json`),
        '--asset-root',
        project,
        '--output',
        output,
        '--width',
        '320',
        '--height',
        '240',
      ],
      { encoding: 'utf8', windowsHide: true, timeout: 30000 },
    );
    assert.equal(run.status, 0, run.stdout + run.stderr);
    const studio = readRgbaCapture(join(root, `tick-${tick}.png`)),
      native = readRgbaCapture(output);
    assert.equal(studio.width, native.width);
    assert.equal(studio.height, native.height);
    const shape = (pixels: Buffer) => {
      const ids = new Set<number>();
      let x = 0,
        y = 0;
      for (let i = 0; i < pixels.length; i += 4)
        if (pixels[i + 1] > pixels[i] + 30 && pixels[i + 2] > pixels[i] + 30) {
          ids.add(i / 4);
          x += (i / 4) % 320;
          y += Math.floor(i / 4 / 320);
        }
      assert(ids.size > 50);
      return { ids, x: x / ids.size, y: y / ids.size };
    };
    let outlineParity:
      | {
          studioPixels: number;
          nativePixels: number;
          centroid: number;
          iou: number;
        }
      | undefined;
    if (process.argv.includes('--outline-parity')) {
      const red = (pixels: Buffer) => {
        const ids = new Set<number>();
        let x = 0,
          y = 0;
        for (let i = 0; i < pixels.length; i += 4)
          if (
            pixels[i] > pixels[i + 1] + 40 &&
            pixels[i] > pixels[i + 2] + 40
          ) {
            ids.add(i / 4);
            x += (i / 4) % 320;
            y += Math.floor(i / 4 / 320);
          }
        assert(ids.size > 50, 'Persisted red outline missing');
        return { ids, x: x / ids.size, y: y / ids.size };
      };
      const left = red(studio.pixels),
        right = red(native.pixels),
        intersection = [...left.ids].filter((id) => right.ids.has(id)).length;
      outlineParity = {
        studioPixels: left.ids.size,
        nativePixels: right.ids.size,
        centroid: Math.hypot(left.x - right.x, left.y - right.y),
        iou: intersection / (left.ids.size + right.ids.size - intersection),
      };
      assert(
        outlineParity.centroid < 2 && outlineParity.iou > 0.8,
        JSON.stringify(outlineParity),
      );
    }
    const a = shape(studio.pixels),
      b = shape(native.pixels);
    const intersection = [...a.ids].filter((id) => b.ids.has(id)).length;
    const iou = intersection / (a.ids.size + b.ids.size - intersection);
    const centroid = Math.hypot(a.x - b.x, a.y - b.y);
    const interior = [...a.ids].filter((id) =>
      [id, id - 1, id + 1, id - 320, id + 320].every(
        (p) => a.ids.has(p) && b.ids.has(p),
      ),
    );
    assert(interior.length > 20);
    const meanColorDifference =
      interior.reduce(
        (sum, id) =>
          sum +
          [0, 1, 2].reduce(
            (n, c) =>
              n +
              Math.abs(studio.pixels[id * 4 + c] - native.pixels[id * 4 + c]),
            0,
          ),
        0,
      ) /
      (interior.length * 3);
    // WebGL MSAA and native capture rasterize edge coverage differently. Require
    // every silhouette pixel to have a counterpart within one pixel in both axes.
    const outsideEdge = (from: Set<number>, to: Set<number>) =>
      [...from].filter((id) => {
        const x = id % 320,
          y = Math.floor(id / 320);
        return ![-1, 0, 1].some((dy) =>
          [-1, 0, 1].some(
            (dx) =>
              x + dx >= 0 &&
              x + dx < 320 &&
              y + dy >= 0 &&
              y + dy < 240 &&
              to.has((y + dy) * 320 + x + dx),
          ),
        );
      }).length;
    const outsideOnePixel =
      outsideEdge(a.ids, b.ids) + outsideEdge(b.ids, a.ids);
    const backgroundDifference = [0, 1, 2].map((channel) =>
      Math.abs(studio.pixels[channel] - native.pixels[channel]),
    );
    assert(
      Math.max(...backgroundDifference) <= 1,
      JSON.stringify({ tick, backgroundDifference }),
    );
    const instanceCentroids =
      typeof tick === 'string'
        ? [0, 1].map((side) => {
            const centroidOf = (ids: Set<number>) => {
              const points = [...ids].filter(
                (id) => (id % 320 < 160 ? 0 : 1) === side,
              );
              assert(points.length > 50);
              return [
                points.reduce((n, id) => n + (id % 320), 0) / points.length,
                points.reduce((n, id) => n + Math.floor(id / 320), 0) /
                  points.length,
              ];
            };
            const p = centroidOf(a.ids),
              q = centroidOf(b.ids);
            return Math.hypot(p[0] - q[0], p[1] - q[1]);
          })
        : undefined;
    const contrastDeltas = (
      typeof tick === 'string' ? [0, 1] : [undefined]
    ).map((side) => {
      const p = contrastCentroid(studio.pixels, 320, side),
        q = contrastCentroid(native.pixels, 320, side);
      return Math.hypot(p.x - q.x, p.y - q.y);
    });
    const result = {
      contrastDeltas,
      instanceCentroids,
      tick,
      outlineParity,
      studioPixels: a.ids.size,
      nativePixels: b.ids.size,
      iou,
      centroid,
      meanColorDifference,
      outsideOnePixel,
      backgroundDifference,
    };
    comparisons.push(result);
    assert.equal(outsideOnePixel, 0, JSON.stringify(result));
    assert(
      contrastDeltas.every((delta) => delta < 1),
      JSON.stringify(result),
    );
    assert(meanColorDifference < 4, JSON.stringify(result));
  }
  writeFileSync(
    join(root, 'native-parity.json'),
    JSON.stringify(
      {
        status: 'PASS',
        artifactHash: asset.sha256,
        animationSourceHash: animation.sourceHash,
        playerHash: createHash('sha256')
          .update(readFileSync(resolve('target/debug/ai-game-player.exe')))
          .digest('hex'),
        tolerances: {
          contrastWeightedCentroidPixels: 1,
          silhouetteEdgePixels: 1,
          interiorMeanChannelDifference: 4,
        },
        scope:
          'Same snapshot, artifact, fixed ticks, viewport and camera; silhouette and interior color',
        comparisons,
      },
      null,
      2,
    ),
  );
  console.log('PASS Studio/native animation frame parity', comparisons);
}
