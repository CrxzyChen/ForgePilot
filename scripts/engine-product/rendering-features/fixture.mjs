import {createHash} from 'node:crypto';
import {explicitMaterialPlane} from '../../engine/material-image-project-fixture.ts';
import {modelPng} from '../../fixtures/model-png.ts';
import {createAudio2PublicFixture} from '../../engine/audio2-public-fixture.ts';
import {nativeBuiltinComponents} from '../../../studio/compiler/native-project-contract.ts';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
export const featureRequest=tier=>({version:'rendering-features/1',tier,fallback:'reject',effects:{automaticExposure:'optional',spatialLighting:'optional'}});
export function renderingFixture(parent,tier='enhanced'){
 const f=createAudio2PublicFixture(parent,'ui'),{manifest,scene,root}=f;
 delete manifest.ui;delete manifest.audio;
 Object.assign(manifest,{modules:[],systems:[],rendering:{version:'native-scene-render/1',cameraExposure:'native-camera-exposure/1'},renderingFeatures:featureRequest(tier),capabilities:{version:'engine-capability-requirements/1',features:[{id:'server:rendering-features',contract:1,fallback:'reject'}]},builtin_components:['core:metadata','core:transform3d','render:camera3d','render:mesh3d','render:material','render:directional-light','render:camera-exposure','render:spatial-lighting']});
 const component=(type,id,patch={})=>({id,type,enabled:true,data:{...Object.fromEntries(nativeBuiltinComponents([type],'game-project/10')[0].fields.map(f=>[f.name,structuredClone(f.default)])),...patch}});
 const object=(id,components)=>({id,name:id,parentId:null,enabled:true,visible:true,locked:false,order:0,components});
 Object.assign(scene,{space:'3d',objects:[
 object('neutral:camera',[component('core:transform3d','neutral:camera-transform',{position:{x:0,y:2,z:7},rotation:{x:-15,y:0,z:0}}),component('render:camera3d','neutral:camera-view'),component('render:camera-exposure','neutral:exposure'),component('render:spatial-lighting','neutral:spatial')]),
 object('neutral:ground',[component('core:transform3d','neutral:ground-transform',{scale:{x:8,y:0.2,z:8},position:{x:0,y:-0.1,z:0}}),component('render:mesh3d','neutral:ground-mesh')]),
 object('neutral:cube',[component('core:transform3d','neutral:cube-transform',{position:{x:0,y:0.8,z:0}}),component('render:mesh3d','neutral:cube-mesh',{mesh:'mesh:feature-plane'}),component('render:material','neutral:cube-material',{color:'#10cc10',alpha:'mask',texture:'image:feature-mask',doubleSided:true})]),
 object('neutral:sun',[component('core:transform3d','neutral:sun-transform',{rotation:{x:-45,y:30,z:0}}),component('render:directional-light','neutral:sun-light')])
 ]});
 const put=(p,v)=>writeFileSync(join(root,p),JSON.stringify(v,null,2)+'\n');
 const positions=[-1,-1,0,1,-1,0,1,1,0,-1,-1,0,1,1,0,-1,1,0],bounds={min:[-1,-1,0],max:[1,1,0]};
 const geometry={modelId:'model:feature-plane',generatorVersion:'rendering-features/1',materials:[],triangleCount:2,bounds,meshes:[{partId:'part:plane',sourcePartId:'part:plane',materialId:'material:plane',positions,normals:Array.from({length:6},()=>[0,0,1]).flat(),tangents:Array.from({length:6},()=>[1,0,0,1]).flat(),uvs:[0,0,1,0,1,1,0,0,1,1,0,1],indices:[0,1,2,3,4,5],bounds}]};
 const resources=[['mesh:feature-plane','mesh','assets/feature-plane.glb',explicitMaterialPlane(geometry)],['image:feature-mask','image','assets/feature-mask.png',modelPng(16,255,16,[255,255,255],undefined,(x,y)=>(x<8)===(y<8)?0:255)]].map(([id,kind,projectPath,bytes])=>{writeFileSync(join(root,projectPath),bytes);return {id,kind,projectPath,sourceHash:createHash('sha256').update(bytes).digest('hex')};});
 put('assets/native-resources.json',{version:'native-resource-catalog/5',resources});put('scripts/runtime.json',manifest);put(manifest.scene,scene);
 return {...f,manifest,scene,put,resources};
}
