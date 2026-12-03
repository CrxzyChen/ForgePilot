import assert from 'node:assert/strict';
import { selectedSpatialLighting } from '../studio/resource-validation/native-spatial-lighting.ts';
import { nativeBuiltinComponents } from '../studio/compiler/native-project-contract.ts';
import { native3dPart } from '../studio/presentation/native-render3d.ts';
import type { SceneObjectDocument } from '../studio/contracts/scene-documents.ts';
import { NATIVE_SPATIAL_LIGHTING_DESCRIPTOR } from '../studio/contracts/native-spatial-lighting.ts';
const data = {version:'native-spatial-lighting/1',radius:2,occlusionStrength:0.8,indirectStrength:0.4};
const camera = {id:'neutral:camera',type:'render:camera3d',enabled:true,data:{fieldOfView:60,primary:true,near:0.1,far:100,clearColor:'#000000',projection:'perspective',orthographicHeight:30}};
const companion = {id:'neutral:spatial',type:'render:spatial-lighting',enabled:true,data};
const object = {id:'neutral:object',name:'Camera',enabled:true,visible:true,locked:false,parentId:null,order:0,components:[camera,companion]} as SceneObjectDocument;
const cases:string[]=[];
const check=(name:string,fn:()=>void)=>{fn();cases.push(name);};
check('admitted settings',()=>assert.deepEqual(selectedSpatialLighting(object),data));
for(const [name,patch] of Object.entries({version:{version:'/2'},nan:{radius:NaN},radius:{radius:9},strength:{occlusionStrength:-1},bounce:{indirectStrength:2},extra:{extra:0}})) {
  check('reject '+name,()=>assert.throws(()=>selectedSpatialLighting({...object,components:[camera,{...companion,data:{...data,...patch}}]})));
}
check('camera required',()=>assert.throws(()=>selectedSpatialLighting({...object,components:[companion]})));
check('duplicate rejected',()=>assert.throws(()=>selectedSpatialLighting({...object,components:[camera,companion,companion]})));
check('disabled camera rejected',()=>assert.throws(()=>selectedSpatialLighting({...object,components:[{...camera,enabled:false},companion]})));
check('disabled feature omitted',()=>assert.equal(selectedSpatialLighting({...object,components:[camera,{...companion,enabled:false}]}),undefined));
check('old content rejected',()=>assert.throws(()=>nativeBuiltinComponents(['render:spatial-lighting'],'game-project/9')));
check('selected descriptor',()=>assert.deepEqual(nativeBuiltinComponents(['render:spatial-lighting'],'game-project/10')[0],NATIVE_SPATIAL_LIGHTING_DESCRIPTOR));
check('ordinary projection',()=>assert.deepEqual(native3dPart(object,[1,0,0,0,1,0,0,0,1,0,0,0],()=> 'render:neutral',new Map(),true)?.cameras[0].spatialLighting,data));
check('unselected projection rejects',()=>assert.throws(()=>native3dPart(object,[1,0,0,0,1,0,0,0,1,0,0,0],()=> 'render:neutral',new Map(),false)));
console.log(JSON.stringify({status:'PASS',cases}));
