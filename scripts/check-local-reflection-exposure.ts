/// <reference types="node" />
import { NativeWorldProjection } from '../studio/presentation/native-world-projection.ts';
import { NativeRenderProjection } from '../studio/presentation/native-render-projection.ts';
import assert from 'node:assert/strict';
import { createHash, webcrypto } from 'node:crypto';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { Ajv2020 } from 'ajv/dist/2020.js';
import resourceSchema from '../schemas/native-reflection-probes-resource.schema.json' with { type: 'json' };
import snapshotSchema from '../schemas/runtime-projection.schema.json' with { type: 'json' };
import {
  REFLECTION_PROBES_LIMITS,
  type NativeReflectionProbeResource,
} from '../studio/contracts/native-reflection-probes.ts';
import type {
  SceneDocument,
  SceneObjectDocument,
} from '../studio/contracts/scene-documents.ts';
import type { RuntimeAssetReference } from '../studio/contracts/runtime-session-protocol.ts';
import {
  parseNativeReflectionProbeResource,
  readNativeReflectionProbeResource,
  selectedReflectionProbes,
  validateReflectionProbeSelection,
} from '../studio/resource-validation/native-reflection-probes.ts';
import {
  selectedCameraExposure,
  validateCameraExposureSelection,
} from '../studio/resource-validation/native-camera-exposure.ts';
import { parseNativeRenderSelection } from '../studio/resource-validation/native-render-policy.ts';
import {
  readNativeResourceCatalog,
  prepareNativeResources,
} from '../studio/compiler/native-resource-catalog.ts';
import { nativeBuiltinComponents } from '../studio/compiler/native-project-contract.ts';
import {
  validateNativeRenderSource,
  installNativeRenderSchema,
} from '../studio/compiler/native-render-source.ts';
import { prepareNativeProjectDefinition } from '../studio/compiler/native-project-loader.ts';
import { compileNativePlayerPackage } from '../studio/compiler/native-player-package.ts';
import { validatePlayerPresentation } from '../studio/presentation/player-preflight.ts';
import { projectSceneToRenderSnapshot } from '../studio/presentation/runtime-projection.ts';
import { sceneExposureZones } from '../studio/resource-validation/scene-exposure-zones.ts';
import {
  animationIdentity,
  animationPoseMatrix,
  invertAnimationMatrix,
  multiplyAnimationMatrices,
} from '../studio/engine-math/animation-math.ts';
import { quaternionFromEuler } from '../studio/engine-math/scene-transforms.ts';
import { SceneResourceContextReader } from '../studio/workspace/scene-resource-context.ts';
import { verifySceneResourceContext } from '../studio/electron/renderer/scene-resource-context.ts';
import { validateNativeAuthoringSource } from '../studio/workspace/native-authoring-source-validation.ts';
import { createAudio2PublicFixture } from './engine/audio2-public-fixture.ts';

const base=resolve(process.env.AIGAME_REFLECTION_TS_ARTIFACTS??'artifacts/c10-local-reflections-20261106/ts-checks');
mkdirSync(base,{recursive:true}); const output=mkdtempSync(join(base,'run-'));
const cases:Array<{name:string;status:'PASS'|'FAIL';error?:string}>=[];
const check=async(name:string,run:()=>void|Promise<void>)=>{try{await run();cases.push({name,status:'PASS'});}catch(error){cases.push({name,status:'FAIL',error:error instanceof Error?error.stack:String(error)});}};
const hash=(value:string)=>createHash('sha256').update(value).digest('hex');
const selection={version:'native-scene-render/1',localReflections:'native-reflection-probes/1',cameraExposure:'native-camera-exposure/1'} as const;
const resource:RuntimeAssetReference={id:'neutral:reflection',kind:'reflection-probes',projectPath:'assets/room.reflection-probes.json',sourceHash:'a'.repeat(64)};
const mesh:RuntimeAssetReference={id:'neutral:mesh',kind:'mesh',projectPath:'assets/room.glb',sourceHash:'b'.repeat(64)};
const data:NativeReflectionProbeResource={version:'native-reflection-probes-resource/1',bakerVersion:'reflection-capture-gpu/1',resolution:64,mipCount:7,layout:'mip-face-row-rgba16',source:{contributors:[],lightingHash:'c'.repeat(64),dependencies:[]},probes:[{id:'probe:room',capturePosition:[0,0,0],boxMin:[-5,-3,-5],boxMax:[5,3,5],blendDistance:1,intensity:1,rgba16:Array.from({length:REFLECTION_PROBES_LIMITS.halfWords},(_,i)=>i%4===3?0x3c00:0x3800)}]};
const component=(type:string,id:string,patch:Record<string,unknown>={})=>({id,type,enabled:true,data:{...Object.fromEntries(nativeBuiltinComponents([type],'game-project/10')[0]!.fields.map(f=>[f.name,structuredClone(f.default)])),...patch}});
const object=(id:string,components:SceneObjectDocument['components']):SceneObjectDocument=>({id,name:id,parentId:null,enabled:true,visible:true,locked:false,order:0,components});
const sun=object('neutral:sun',[component('core:transform3d','neutral:sun-transform'),component('render:directional-light','neutral:light'),component('render:reflection-probes','neutral:binding',{resource:resource.id})]);
const camera=object('neutral:camera',[component('core:transform3d','neutral:camera-transform'),component('render:camera3d','neutral:camera-component'),component('render:camera-exposure','neutral:exposure')]);
const zone=object('neutral:zone',[component('core:transform3d','neutral:zone-transform'),component('render:exposure-zone','neutral:zone-component')]);
const scene:SceneDocument={schemaVersion:'2.0.0-alpha.1',id:'scene:reflection',name:'Static reflection/exposure',space:'3d',objects:[sun,camera,zone]};

await check('explicit-version-selection-and-catalog5',()=>{
  assert.deepEqual(parseNativeRenderSelection(selection,'game-project/10'),selection);
  assert.throws(()=>parseNativeRenderSelection(selection,'game-project/9'));
  for(const key of ['localReflections','cameraExposure'])assert.throws(()=>parseNativeRenderSelection({...selection,[key]:'old'},'game-project/10'));
  for(const type of ['render:reflection-probes','render:camera-exposure','render:exposure-zone'])assert.throws(()=>nativeBuiltinComponents([type],'game-project/9'));
  const read=(version:string,project='game-project/10')=>readNativeResourceCatalog('catalog.json',project,()=>JSON.stringify({version,resources:[resource,mesh]}));
  assert.deepEqual(read('native-resource-catalog/5'),[resource,mesh]);
  for(const v of [1,2,3,4])assert.throws(()=>read(`native-resource-catalog/${v}`));
  assert.throws(()=>read('native-resource-catalog/5','game-project/9'));
  const limits:number[]=[];
  prepareNativeResources('catalog.json','game-project/10',()=>JSON.stringify({version:'native-resource-catalog/5',resources:[resource]}),(_p,limit)=>{limits.push(limit);return {hash:resource.sourceHash,bytes:1024};});
  assert.deepEqual(limits,[8*1024*1024]);
});
await check('hdr-layout-volume-half-values-and-dependency-closure',()=>{
  const ajv=new Ajv2020({strict:true,strictNumbers:true}); const validate=ajv.compile(resourceSchema);
  assert(validate(data)); assert.deepEqual(readNativeReflectionProbeResource(JSON.stringify(data)),data);
  for(const patch of [{version:'old'},{resolution:32},{mipCount:6},{layout:'rgba8'},{probes:[]},{extra:true}])assert.throws(()=>parseNativeReflectionProbeResource({...data,...patch}));
  for(const patch of [{capturePosition:[5,0,0]},{boxMin:[5,-3,-5]},{blendDistance:0},{blendDistance:4},{intensity:5},{rgba16:[0]}])assert.throws(()=>parseNativeReflectionProbeResource({...data,probes:[{...data.probes[0],...patch}]}));
  for(const [index,bits] of [[0,0x7c00],[0,0x7e00],[0,0xbc00],[3,0x4000],[0,65536]]){const bad=structuredClone(data);bad.probes[0]!.rgba16[index]=bits;assert.throws(()=>parseNativeReflectionProbeResource(bad));}
  const light:RuntimeAssetReference={id:'neutral:light',kind:'light-probes',sourceHash:'d'.repeat(64),projectPath:'assets/room.light-probes.json'};
  const withDependencies={...data,source:{...data.source,dependencies:[mesh,light]}};
  assert(parseNativeReflectionProbeResource(withDependencies,new Map([[mesh.id,mesh],[light.id,light]])));
  assert.throws(()=>parseNativeReflectionProbeResource(withDependencies,new Map([[mesh.id,mesh]])));
  assert.throws(()=>parseNativeReflectionProbeResource({...data,source:{...data.source,dependencies:[{...light,variant:''}]}}));
  assert.throws(()=>parseNativeReflectionProbeResource({...data,source:{...data.source,dependencies:[resource]}}));
  assert.throws(()=>readNativeReflectionProbeResource(' '.repeat(8*1024*1024+1)));
});
await check('disabled-owner-and-source-capability-validation',()=>{
  const catalog=new Map([[resource.id,resource]]);
  assert.equal(selectedReflectionProbes(sun,catalog)?.resource,resource);
  const bad=structuredClone(sun);bad.components[2]!.enabled=false;bad.components[2]!.data.resource='neutral:missing';assert.throws(()=>selectedReflectionProbes(bad,catalog));
  assert.throws(()=>validateReflectionProbeSelection(scene,[resource],{version:'native-scene-render/1'}));
  for(const type of ['render:day-night','render:night-light','render:weather'])assert.throws(()=>validateReflectionProbeSelection({...scene,objects:[...scene.objects,object('neutral:dynamic',[{id:'neutral:disabled',type,enabled:false,data:{}}])]},[resource],selection));
  const rows=nativeBuiltinComponents(['core:transform3d','render:camera3d','render:directional-light','render:reflection-probes','render:camera-exposure','render:exposure-zone'],'game-project/10');
  const components=scene.objects.flatMap(o=>o.components.map(c=>[{object:o.id,component:c.id},{component_type:c.type}] as [unknown,{component_type:string}]));
  installNativeRenderSchema({schemaVersion:'native-registry/2',components:rows},components,[resource]);
  assert.deepEqual((rows.find(r=>r.type==='render:reflection-probes')!.fields.find(f=>f.name==='resource')! as import('../studio/contracts/component-definitions.ts').ComponentField).constraints?.resourceCatalog,[resource.id]);
});
await check('exposure-bounds-conflict-and-affine-zone-admission',()=>{
  validateNativeRenderSource(scene,[resource],selection);assert.equal(selectedCameraExposure(camera)?.version,'native-camera-imaging/2');
  assert.throws(()=>validateCameraExposureSelection(scene,{version:'native-scene-render/1'}));
  for(const patch of [{minEV:5,maxEV:4},{lowPercentile:.5,highPercentile:.5},{keyValue:0},{darkenHalfLifeSeconds:0},{brightenHalfLifeSeconds:Infinity},{extra:true}]){const c=structuredClone(camera);c.components[2]!.enabled=false;Object.assign(c.components[2]!.data,patch);assert.throws(()=>selectedCameraExposure(c));}
  assert.throws(()=>selectedCameraExposure({...camera,components:[...camera.components,{...component('render:camera-imaging','neutral:manual'),enabled:false}]}));
  for(const patch of [{halfExtents:{x:0,y:1,z:1}},{blendDistance:4},{priority:.5},{minEV:2,maxEV:1}]){const z=structuredClone(zone);z.components[1]!.enabled=false;Object.assign(z.components[1]!.data,patch);assert.throws(()=>sceneExposureZones({objects:[z]}));}
  const minNormal=2**-126;
  const normal=structuredClone(zone);normal.components[1]!.data.halfExtents={x:minNormal,y:minNormal,z:minNormal};normal.components[1]!.data.blendDistance=minNormal;
  assert.deepEqual(sceneExposureZones({objects:[normal]})[0]!.halfExtents,[minNormal,minNormal,minNormal]);
  assert.equal(sceneExposureZones({objects:[normal]})[0]!.blendDistance,minNormal);
  for(const enabled of [true,false])for(const field of ['halfExtents','blendDistance']){
    const bad=structuredClone(normal);bad.components[1]!.enabled=enabled;
    bad.components[1]!.data[field]=field==='halfExtents'?{x:minNormal/2,y:minNormal,z:minNormal}:minNormal/2;
    assert.throws(()=>sceneExposureZones({objects:[bad]}),{code:'NATIVE_CAMERA_EXPOSURE_INVALID'});
  }
  const zoneFields=nativeBuiltinComponents(['render:exposure-zone'],'game-project/10')[0]!.fields;
  for(const name of ['halfExtents','blendDistance'])assert.equal((zoneFields.find(f=>f.name===name)! as import('../studio/contracts/component-definitions.ts').ComponentField).constraints?.minimum,minNormal);
  const parent=object('neutral:parent',[component('core:transform3d','neutral:parent-transform',{position:{x:2,y:0,z:1},rotation:{x:0,y:30,z:0},scale:{x:2,y:3,z:1}})]);
  const child=structuredClone(zone);child.parentId=parent.id;child.components[0]!.data.rotation={x:10,y:20,z:0};
  const expected=invertAnimationMatrix(multiplyAnimationMatrices(animationPoseMatrix({translation:[2,0,1],rotation:[...quaternionFromEuler({x:0,y:30,z:0})],scale:[2,3,1]}),animationPoseMatrix({translation:[0,0,0],rotation:[...quaternionFromEuler({x:10,y:20,z:0})],scale:[1,1,1]})));
  assert.deepEqual(sceneExposureZones({objects:[parent,child]})[0]!.worldToLocal,expected);
  child.components[0]!.data.scale={x:0,y:1,z:1};assert.throws(()=>sceneExposureZones({objects:[parent,child]}));
  assert.deepEqual(sceneExposureZones({objects:[zone]})[0]!.worldToLocal,invertAnimationMatrix(animationIdentity()));
  assert.throws(()=>validateCameraExposureSelection({...scene,objects:[camera,...Array.from({length:65},(_,i)=>({...zone,id:`neutral:zone-${i}`}))]},selection));
});
await check('incremental-zones-use-committed-affine-and-retire-without-stale-camera',()=>{
  const objects=[sun,camera,zone];
  const world=new NativeWorldProjection({tick:0,objects:objects.map(o=>o.id),components:objects.flatMap(o=>o.components.map(c=>[{object:o.id,component:c.id},{component_type:c.type,value:c.data,enabled:c.enabled}]))});
  const meta=Object.fromEntries(objects.map(o=>[o.id,{local:{name:o.name,parent:null,enabled:true,visible:true,order:0},effective:{enabled:true,visible:true},version:0}]));
  const affine=(x:number)=>[1,0,0,0,1,0,0,0,1,x,0,0];
  world.installObjectState(meta,Object.fromEntries(objects.map(o=>[o.id,[1,0,0,1,0,0]])),Object.fromEntries(objects.map(o=>[o.id,affine(0)])));
  const render=new NativeRenderProjection(scene,world,[resource],selection);
  assert.equal(render.error,undefined);
  const snapshot=()=>render.snapshot('session:exposure',0,world.tick,world.tick)!.payload;
  const before=snapshot();const imaging=before.cameras[0]!.imaging!;assert.equal(imaging.version,'native-camera-imaging/2');
  if(imaging.version!=='native-camera-imaging/2')throw Error('Wrong camera version');
  assert.equal(imaging.zones.length,1);
  const delta=(tick:number,transforms:unknown[]=[],components:unknown[]=[])=>({world:{tick,objects:[],components,types:[],object_metadata:[],transforms2d:[],transform_computations:0,transforms3d:transforms,transform3d_computations:transforms.length}});
  const changes=world.apply([delta(1,[[zone.id,affine(4)]])]);render.update(world,changes);assert.equal(render.error,undefined);
  const after=snapshot();assert.notEqual(after.cameras,before.cameras);assert.equal(after.lights,before.lights);assert.equal(imaging.zones[0]!.worldToLocal[12],-0);
  const current=after.cameras[0]!.imaging!;if(current.version!=='native-camera-imaging/2')throw Error('Wrong camera version');assert.equal(current.zones[0]!.worldToLocal[12],-4);
  render.update(world,{objects:[],components:[]});assert.equal(snapshot().cameras,after.cameras);
  const removal=delta(2,[],[[{object:zone.id,component:zone.components[1]!.id},null]]);
  Object.assign(removal.world,{types:[[{object:zone.id,component:zone.components[1]!.id},null]]});
  const removed=world.apply([removal]);render.update(world,removed);assert.equal(render.error,undefined);
  const final=snapshot().cameras[0]!.imaging!;if(final.version!=='native-camera-imaging/2')throw Error('Wrong camera version');assert.deepEqual(final.zones,[]);
});
await check('ordinary-compiler-detached-context-projection-and-independent-copy',async()=>{
  const fixture=createAudio2PublicFixture(output,'audio');
  const audioObjects=(fixture.scene.objects as SceneObjectDocument[]).filter(o=>o.components.some(c=>c.type.startsWith('audio:'))).map(o=>({...o,components:o.components.filter(c=>c.type.startsWith('audio:'))}));
  const authored={...scene,objects:[...scene.objects,...audioObjects]}, bytes=JSON.stringify(data), actual={...resource,sourceHash:hash(bytes)};
  const resources=[...(fixture.resources as RuntimeAssetReference[]),actual];
  const put=(path:string,v:unknown)=>writeFileSync(join(fixture.root,path),typeof v==='string'?v:JSON.stringify(v));
  Object.assign(fixture.manifest,{rendering:selection,modules:[],systems:[],builtin_components:['core:metadata','core:transform3d','render:camera3d','render:directional-light','render:reflection-probes','render:camera-exposure','render:exposure-zone']});
  put('scripts/runtime.json',fixture.manifest);put(fixture.manifest.scene,authored);put(actual.projectPath,bytes);put('assets/native-resources.json',{version:'native-resource-catalog/5',resources});
  validateNativeAuthoringSource(fixture.root,fixture.manifest.scene,JSON.stringify(authored));
  const definition=prepareNativeProjectDefinition(fixture.root);validatePlayerPresentation(definition);
  const packaged=compileNativePlayerPackage(fixture.root,{id:'fixture:reflection',name:'Reflection',version:'1'},fixture.manifest.scene,'test',validatePlayerPresentation);
  assert(packaged.reachability.assets.includes(actual.projectPath));assert.equal(packaged.payload.runtime.native.version,'native-player/15');
  const context=await new SceneResourceContextReader().read(fixture.root,fixture.manifest.scene,()=>true);
  assert.deepEqual(context.rendering,selection);
  if(!globalThis.crypto)Object.defineProperty(globalThis,'crypto',{value:webcrypto});
  assert(await verifySceneResourceContext(context,fixture.manifest.scene,JSON.stringify(authored),()=>true));
  const projection=projectSceneToRenderSnapshot({scene:authored,nativeResources:resources,nativeSelectedRender:true,nativeRenderSelection:selection});
  assert.deepEqual(projection.payload.lights.find(l=>l.kind==='directional')?.reflectionProbes,{version:'native-reflection-probes/1',resource:actual,intensity:1});
  assert.equal(projection.payload.cameras[0]!.imaging?.version,'native-camera-imaging/2');
  const validator=new Ajv2020({strict:false,strictNumbers:true}).compile(snapshotSchema);
  assert(validator(projection),JSON.stringify(validator.errors));
  const independent=join(output,'independent');cpSync(fixture.root,independent,{recursive:true,errorOnExist:true,force:false});
  // Destroy only the original test resource; compilation must use the selected copy.
  put(actual.projectPath,'corrupted original fixture');
  const standalone=compileNativePlayerPackage(independent,{id:'fixture:reflection',name:'Reflection',version:'1'},fixture.manifest.scene,'test',validatePlayerPresentation);
  assert.deepEqual(standalone.payload.runtime.native.rendering,selection);
  assert.equal(readFileSync(join(independent,actual.projectPath),'utf8'),bytes);
});
const result={status:cases.every(c=>c.status==='PASS')?'PASS':'FAIL',scope:'TS/schema/compiler, detached metadata and independent package. No native source-signature, GPU, window or performance qualification.',cases};
writeFileSync(join(output,'result.json'),JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify({...result,output}));if(result.status==='FAIL')process.exitCode=1;
