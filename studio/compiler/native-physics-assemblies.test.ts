import assert from 'node:assert/strict';
import {test} from 'node:test';
import {Ajv2020} from 'ajv/dist/2020.js';
import schema from '../../schemas/native-scene-physics-v4.schema.json' with {type:'json'};
import oldSchema from '../../schemas/native-scene-physics-v3.schema.json' with {type:'json'};
import {nativeScenePhysics,compileNativeScenePhysics} from './native-scene-physics.ts';
import {nativePhysicsPrefabSelection} from './native-physics-prefabs.ts';
import type {SceneDocument} from '../contracts/scene-documents.ts';

function fixture(soft=false){
 const count=soft?4:3,vec=(n:number)=>({x:n,y:n,z:n});
 const objects=Array.from({length:count},(_,i)=>({id:`body:${i}`,name:'node',enabled:true,visible:true,parentId:null,order:i,components:[
  {id:'part:t',type:'core:transform3d',enabled:true,data:{position:{x:i,y:2,z:0},rotation:vec(0),scale:vec(1)}},
  {id:'part:c',type:'physics:collider3d',enabled:true,data:{shape:'sphere',size:vec(.4),offset:vec(0),isTrigger:false,layer:'default'}},
  ...(!soft||i?[{id:'part:r',type:'physics:rigidbody3d',enabled:true,data:{bodyType:'dynamic',velocity:vec(0),gravityScale:1,mass:1,linearDamping:0}}]:[]),
 ]}));
 const frame={position:[0,0,0],rotation:[0,0,0,1]};
 const joints=objects.slice(1).map((o,i)=>({id:`joint:${i}`,body1:objects[i]!.id,body2:o.id,frame1:frame,frame2:frame,kind:soft?{type:'spring',length:1,stiffness:100,damping:10}:{type:'spherical'},contacts_enabled:false}));
 return {scene:{objects}as Pick<SceneDocument,'objects'>,config:{version:'native-scene-physics/4',dimension:'3d',gravity:[0,-9.81,0],capacity:8,layers:[{name:'default',collidesWith:['default'],restitution:0}],compounds:[],joints,assemblies:[{id:'assembly:main',kind:soft?'soft_lattice':'ragdoll',initial_mode:soft?'simulated':'driven',bodies:objects.map(x=>x.id),joints:joints.map(x=>x.id)}]}};
}
await test('assembly schema and compiler explicitly select /4 and normalize cold semantic order',()=>{
 const validate=new Ajv2020({strict:true,allErrors:true}).compile(schema),legacy=new Ajv2020({strict:true}).compile(oldSchema);
 for(const soft of [false,true]){
  const {config,scene}=fixture(soft);assert(validate(config),JSON.stringify(validate.errors));
  const compiled=compileNativeScenePhysics(scene,nativeScenePhysics(config,'game-project/9'))!;assert.equal(compiled.physics.version,'native-physics/6');assert.equal(compiled.physics.assemblies!.length,1);
  const reverse=structuredClone(config);reverse.assemblies[0]!.bodies.reverse();reverse.assemblies[0]!.joints.reverse();reverse.joints.reverse();
  assert.deepEqual(compileNativeScenePhysics({objects:[...scene.objects].reverse()},nativeScenePhysics(reverse,'game-project/9')),compiled);
  assert.throws(()=>nativePhysicsPrefabSelection('native-physics-prefabs/1',nativeScenePhysics(config,'game-project/9')));
  const old:Record<string,unknown>={...config,version:'native-scene-physics/3'};delete old.assemblies;assert(!legacy(old));assert.throws(()=>nativeScenePhysics(old,'game-project/9'));
  for(const mutate of [
   (c:ReturnType<typeof fixture>['config'])=>c.dimension='2d', (c:ReturnType<typeof fixture>['config'])=>Reflect.deleteProperty(c,'assemblies'),
   (c:ReturnType<typeof fixture>['config'])=>c.assemblies[0].bodies.push(c.assemblies[0].bodies[0]),
   (c:ReturnType<typeof fixture>['config'])=>c.assemblies[0].joints.pop(),
   (c:ReturnType<typeof fixture>['config'])=>c.assemblies.push({...c.assemblies[0],id:'assembly:duplicate'}),
   (c:ReturnType<typeof fixture>['config'])=>c.assemblies[0].bodies[0]='foreign:node',
   (c:ReturnType<typeof fixture>['config'])=>c.joints.push({...c.joints[0],id:'joint:outside'}),
   (c:ReturnType<typeof fixture>['config'])=>c.assemblies[0].initial_mode='blend',
  ]){const bad=structuredClone(config);mutate(bad);assert.throws(()=>compileNativeScenePhysics(scene,nativeScenePhysics(bad,'game-project/9')));}
 }
});
await test('soft lattice cold admission rejects non-node shapes, sensors, noncenter anchors and invalid spring material',()=>{
 const {config,scene}=fixture(true);
 for(const mutate of [
  (c:ReturnType<typeof fixture>['config'])=>c.joints[0].kind.stiffness=0,(c:ReturnType<typeof fixture>['config'])=>c.joints[0].kind.damping=Infinity,
  (c:ReturnType<typeof fixture>['config'])=>c.joints[0].frame1.position[0]=.1,(c:ReturnType<typeof fixture>['config'])=>c.joints[0].contacts_enabled=true,
  (c:ReturnType<typeof fixture>['config'])=>c.assemblies[0].initial_mode='driven',
 ]){const bad=structuredClone(config);mutate(bad);assert.throws(()=>compileNativeScenePhysics(scene,nativeScenePhysics(bad,'game-project/9')));}
 for(const change of [{shape:'box'},{isTrigger:true}]){const bad=structuredClone(scene);Object.assign(bad.objects[0]!.components[1]!.data,change);assert.throws(()=>compileNativeScenePhysics(bad,nativeScenePhysics(config,'game-project/9')));}
});
