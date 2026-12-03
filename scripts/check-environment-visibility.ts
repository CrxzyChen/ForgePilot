import assert from 'node:assert/strict';
import { selectedEnvironmentVisibility } from '../studio/resource-validation/native-environment-visibility.ts';
import { nativeBuiltinComponents } from '../studio/compiler/native-project-contract.ts';
import { native3dPart } from '../studio/presentation/native-render3d.ts';
import type { SceneObjectDocument } from '../studio/contracts/scene-documents.ts';
import { NATIVE_ENVIRONMENT_VISIBILITY_DESCRIPTOR } from '../studio/contracts/native-environment-visibility.ts';
const data = {version:'native-environment-visibility/1',centerX:0,centerY:0,centerZ:0,radius:32,resolution:512,strength:1};
const camera = {id:'neutral:camera',type:'render:camera3d',enabled:true,data:{fieldOfView:60,primary:true,near:0.1,far:100,clearColor:'#000000',projection:'perspective',orthographicHeight:30}};
const companion = {id:'neutral:spatial',type:'render:environment-visibility',enabled:true,data};
const object = {id:'neutral:object',name:'Camera',enabled:true,visible:true,locked:false,parentId:null,order:0,components:[camera,companion]} as SceneObjectDocument;
const cases:string[]=[];
const check=(name:string,fn:()=>void)=>{fn();cases.push(name);};
check('admitted settings',()=>assert.deepEqual(selectedEnvironmentVisibility(object),data));
for(const [name,patch] of Object.entries({version:{version:'/2'},nan:{radius:NaN},radius:{radius:129},strength:{strength:-1},resolution:{resolution:768},resolutionRange:{resolution:1025},center:{centerX:100001},extra:{extra:0}})) {
  check('reject '+name,()=>assert.throws(()=>selectedEnvironmentVisibility({...object,components:[camera,{...companion,data:{...data,...patch}}]})));
}
check('camera required',()=>assert.throws(()=>selectedEnvironmentVisibility({...object,components:[companion]})));
check('duplicate rejected',()=>assert.throws(()=>selectedEnvironmentVisibility({...object,components:[camera,companion,companion]})));
check('disabled camera rejected',()=>assert.throws(()=>selectedEnvironmentVisibility({...object,components:[{...camera,enabled:false},companion]})));
check('disabled feature omitted',()=>assert.equal(selectedEnvironmentVisibility({...object,components:[camera,{...companion,enabled:false}]}),undefined));
check('old content rejected',()=>assert.throws(()=>nativeBuiltinComponents(['render:environment-visibility'],'game-project/9')));
check('selected descriptor',()=>assert.deepEqual(nativeBuiltinComponents(['render:environment-visibility'],'game-project/10')[0],NATIVE_ENVIRONMENT_VISIBILITY_DESCRIPTOR));
check('ordinary projection',()=>assert.deepEqual(native3dPart(object,[1,0,0,0,1,0,0,0,1,0,0,0],()=> 'render:neutral',new Map(),true)?.cameras[0].environmentVisibility,data));
check('unselected projection rejects',()=>assert.throws(()=>native3dPart(object,[1,0,0,0,1,0,0,0,1,0,0,0],()=> 'render:neutral',new Map(),false)));
console.log(JSON.stringify({status:'PASS',cases}));
