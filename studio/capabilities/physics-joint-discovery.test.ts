import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtempSync,mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {describeRuntimeSdk,validateRuntimeSdkDescription} from './game-sdk-description.ts';

await test('physics/3 discovery exposes new and retained operations only under explicit selection',()=>{
 const root=mkdtempSync('work/physics-discovery-');mkdirSync(join(root,'scripts'));
 for(const dimension of ['2d','3d'])for(const version of [1,2,3]){
  const manifest={version:'game-project/8',builtin_components:[],prefabs:[],scene:'scenes/main.game.json',registry:'capabilities/components.json',seed:7,modules:[],systems:[],input_actions:{},physics:{version:`native-scene-physics/${version}`,dimension,gravity:dimension==='2d'?[0,0]:[0,0,0],capacity:16,layers:[{name:'default',collidesWith:['default'],...(version>1?{restitution:0}:{})}],...(version===3?{compounds:[],joints:[]}:{})}};
  writeFileSync(join(root,'scripts/runtime.json'),JSON.stringify(manifest));
  const description=describeRuntimeSdk(root);validateRuntimeSdkDescription(description);assert.equal(description.state,'selection-checked');
  for(const name of ['ctx.commandPhysics','ctx.queryPhysicsSnapshot','ctx.destroyPhysicsObject','ctx.commandPhysicsJoints','ctx.isPhysicsJointConnected']){
   const op=description.operations.find(op=>op.name===name);assert(op);
   const joint=name.endsWith('Joints')||name.endsWith('Connected');
   assert.equal(op.state,joint&&version!==3?'requires-capability-selection':'available');
   assert.equal(op.requiredCapability,`native-scene-physics/${joint?3:version}`);
  }
  assert.equal(description.qualification,'NOT_EVALUATED');
 }
});
