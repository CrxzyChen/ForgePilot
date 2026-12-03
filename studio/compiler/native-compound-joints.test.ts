import assert from 'node:assert/strict';
import {test} from 'node:test';
import {Ajv2020} from 'ajv/dist/2020.js';
import schema from '../../schemas/native-scene-physics-v3.schema.json' with {type:'json'};
import {nativeScenePhysics,compileNativeScenePhysics} from './native-scene-physics.ts';
import {nativePhysicsPrefabSelection} from './native-physics-prefabs.ts';
import type {SceneDocument} from '../contracts/scene-documents.ts';

function fixture(n:number){
 const dimension=n===2?'2d':'3d';const zero=Array(n).fill(0),rotation=n===2?[0]:[0,0,0,1];
 const axes=n===2?['x','y']:['x','y','z'];const vec=(v:number)=>Object.fromEntries(axes.map(a=>[a,v]));
 const config={version:'native-scene-physics/3',dimension,gravity:zero,capacity:8,layers:[{name:'default',collidesWith:['default'],restitution:0}],compounds:[{body:'body:leaf',parts:[{id:'shape:left',position:zero,orientation:n===2?{kind:'angle',radians:0}:{kind:'quaternion',xyzw:rotation},shape:{kind:'ball',radius:.25}}]}],joints:[{id:'joint:hinge',body1:'body:anchor',body2:'body:leaf',frame1:{position:zero,rotation},frame2:{position:zero,rotation},kind:{type:'hinge',limits:[-.5,.5]},contacts_enabled:false}]};
 const objects=['anchor','leaf'].map((name,i)=>({id:'body:'+name,name,enabled:true,visible:true,parentId:null,order:i,components:[
  {id:'component:transform',type:'core:transform'+dimension,enabled:true,data:{position:vec(0),rotation:n===2?0:vec(0),scale:vec(1)}},
  {id:'component:collider',type:'physics:collider'+dimension,enabled:true,data:{shape:i?'compound':'box',size:vec(1),offset:vec(0),isTrigger:false,layer:'default'}},
  ...(i?[{id:'component:rigid',type:'physics:rigidbody'+dimension,enabled:true,data:{bodyType:'dynamic',velocity:vec(0),gravityScale:1,mass:1,linearDamping:0}}]:[]),
 ]}));return {config,scene:{objects} as Pick<SceneDocument,'objects'>};
}
await test('compound and joint schemas, semantic compiler and explicit selection agree in both dimensions',()=>{
 const validate=new Ajv2020({strict:true,allErrors:true}).compile(schema);
 for(const n of [2,3]){
  const {config,scene}=fixture(n);assert(validate(config),JSON.stringify(validate.errors));
  const selected=nativeScenePhysics(config,'game-project/10')!;const compiled=compileNativeScenePhysics(scene,selected)!;
  assert.equal(compiled.physics.version,'native-physics/5');assert.equal(compiled.physics.world.bodies[1]!.shape.kind,'compound');assert.equal(compiled.physics.joints!.length,1);
  assert.deepEqual(compileNativeScenePhysics({objects:[...scene.objects].reverse()},selected),compiled);
  assert.throws(()=>nativePhysicsPrefabSelection('native-physics-prefabs/1',selected));
  const old={...config,version:'native-scene-physics/2'};assert.throws(()=>nativeScenePhysics(old,'game-project/10'));
  for(const mutate of [
   (v:ReturnType<typeof fixture>['config'])=>v.compounds[0].parts.push({...v.compounds[0].parts[0]}),
   (v:ReturnType<typeof fixture>['config'])=>Reflect.set(v.compounds[0].parts[0],'shape',{kind:'compound',parts:[]}),
   (v:ReturnType<typeof fixture>['config'])=>v.compounds[0].parts[0].orientation={kind:'angle',radians:NaN},
   (v:ReturnType<typeof fixture>['config'])=>Reflect.set(v.joints[0],'kind',{type:'spring'}),
   (v:ReturnType<typeof fixture>['config'])=>v.joints[0].kind={type:'hinge',limits:[1,-1]},
   (v:ReturnType<typeof fixture>['config'])=>v.joints[0].body2='foreign:body',
   (v:ReturnType<typeof fixture>['config'])=>v.compounds[0].body='foreign:body',
   (v:ReturnType<typeof fixture>['config'])=>Reflect.set(v.joints[0],'world','foreign:world'),
  ]){const bad=structuredClone(config);mutate(bad);assert.throws(()=>compileNativeScenePhysics(scene,nativeScenePhysics(bad,'game-project/10')));}
  const unlimited=structuredClone(config);Reflect.set(unlimited.joints[0].kind,'limits',null);assert(validate(unlimited));assert.equal(nativeScenePhysics(unlimited,'game-project/10')!.joints![0]!.kind.type,'hinge');
  const unknown=structuredClone(config);Reflect.set(unknown.joints[0],'kind',{type:'slider'});assert(!validate(unknown));
 }
});
